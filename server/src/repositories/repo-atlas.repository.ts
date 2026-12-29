import { prisma } from "../db/prisma.js";
import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/client.js";
import type { ArchitectureGraph } from "../lib/repo-atlas/types.js";
import { repoAtlasRetryDelayMs } from "../lib/repo-atlas/retry-policy.js";

export type DurableRepoAtlasJob = {
  id: string;
  repository_id: string | null;
  workspace_id: string | null;
  requested_by: string | null;
  owner_login: string;
  repository_name: string;
  branch_name: string | null;
  commit_sha: string | null;
  stage: string;
  status: string;
  processing_mode: string;
  gemini_consent: boolean;
  checkpoint: unknown;
  attempt_count: number;
  retry_limit: number;
  lease_token: string;
};

export async function findAccessibleRepository(workspaceId: string, userId: string, repositoryId: string) {
  return prisma.github_repositories.findFirst({
    where: { id: repositoryId, workspace_id: workspaceId, members: { some: { user_id: userId } } },
    select: { id: true, workspace_id: true, owner_login: true, name: true, full_name: true, visibility: true, default_branch: true, members: { where: { user_id: userId }, select: { role: true, can_manage_settings: true } } },
  });
}

export async function latestConnectedSnapshot(repositoryId: string) {
  return prisma.repo_atlas_snapshots.findFirst({ where: { repository_id: repositoryId }, orderBy: { created_at: "desc" } });
}

export async function latestPublicSnapshot(owner: string, name: string, branch?: string | null) {
  return prisma.repo_atlas_snapshots.findFirst({ where: { repository_id: null, owner_login: { equals: owner, mode: "insensitive" }, repository_name: { equals: name, mode: "insensitive" }, ...(branch ? { branch_name: branch } : {}) }, orderBy: { created_at: "desc" } });
}

export async function snapshotForCommit(input: { repositoryId: string | null; owner: string; name: string; commitSha: string }) {
  return prisma.repo_atlas_snapshots.findFirst({ where: { repository_id: input.repositoryId, owner_login: { equals: input.owner, mode: "insensitive" }, repository_name: { equals: input.name, mode: "insensitive" }, commit_sha: input.commitSha }, orderBy: { created_at: "desc" } });
}

export async function latestConnectedJob(repositoryId: string) {
  return prisma.repo_atlas_jobs.findFirst({ where: { repository_id: repositoryId }, orderBy: { created_at: "desc" } });
}

const DEFAULT_STALE_QUEUED_JOB_MS = 5 * 60 * 1000;
const STALE_QUEUED_MESSAGE = "Architecture map worker did not pick up this job in time. Ensure Redis and the RepoAtlas worker are running, then retry.";

export function getStaleQueuedJobMs() {
  const raw = Number(process.env.REPO_ATLAS_STALE_QUEUED_MS);
  return Number.isFinite(raw) && raw >= 60_000 ? raw : DEFAULT_STALE_QUEUED_JOB_MS;
}

function staleQueuedCutoff() {
  return new Date(Date.now() - getStaleQueuedJobMs());
}

export async function expireStaleConnectedJobs(repositoryId: string) {
  await prisma.repo_atlas_jobs.updateMany({
    where: { repository_id: repositoryId, processing_mode: "LEGACY_REDIS", status: "QUEUED", created_at: { lt: staleQueuedCutoff() } },
    data: { status: "FAILED", stage: "WORKER_UNAVAILABLE", active_key: null, error_message: STALE_QUEUED_MESSAGE, finished_at: new Date() },
  });
}

export async function expireStalePublicJobs(owner: string, name: string, branch?: string | null) {
  const where = branch
    ? { active_key: publicActiveKey(owner, name, branch), processing_mode: "LEGACY_REDIS", status: "QUEUED", created_at: { lt: staleQueuedCutoff() } }
    : { repository_id: null, owner_login: { equals: owner, mode: "insensitive" as const }, repository_name: { equals: name, mode: "insensitive" as const }, processing_mode: "LEGACY_REDIS", status: "QUEUED", created_at: { lt: staleQueuedCutoff() } };
  await prisma.repo_atlas_jobs.updateMany({
    where,
    data: { status: "FAILED", stage: "WORKER_UNAVAILABLE", active_key: null, error_message: STALE_QUEUED_MESSAGE, finished_at: new Date() },
  });
}

export async function activeConnectedJob(repositoryId: string) {
  await expireStaleConnectedJobs(repositoryId);
  return prisma.repo_atlas_jobs.findFirst({ where: { repository_id: repositoryId, status: { in: ["QUEUED", "RUNNING"] } }, orderBy: { created_at: "desc" } });
}

export async function latestPublicJob(owner: string, name: string) {
  return prisma.repo_atlas_jobs.findFirst({ where: { repository_id: null, owner_login: { equals: owner, mode: "insensitive" }, repository_name: { equals: name, mode: "insensitive" } }, orderBy: { created_at: "desc" } });
}

function publicActiveKey(owner: string, name: string, branch?: string | null) {
  const b = branch ? branch.trim() : "default";
  return `public:${owner.toLowerCase()}/${name.toLowerCase()}:${b}`.slice(0, 512);
}

export async function activePublicJob(owner: string, name: string, branch?: string | null) {
  await expireStalePublicJobs(owner, name, branch);
  return prisma.repo_atlas_jobs.findFirst({
    where: {
      active_key: publicActiveKey(owner, name, branch),
      status: { in: ["QUEUED", "RUNNING"] },
    },
    orderBy: { created_at: "desc" },
  });
}

export async function createConnectedJob(input: { repositoryId: string; workspaceId: string; userId: string; owner: string; name: string; branch?: string | null; geminiConsent: boolean; idempotencyKey?: string | null }) {
  return prisma.repo_atlas_jobs.create({ data: { active_key: `connected:${input.repositoryId}`, processing_mode: "POSTGRES", repository_id: input.repositoryId, workspace_id: input.workspaceId, requested_by: input.userId, owner_login: input.owner, repository_name: input.name, branch_name: input.branch ?? null, gemini_consent: input.geminiConsent, idempotency_key: input.idempotencyKey ?? null, retry_limit: 4 } });
}

export async function createPublicJobUnderLimit(input: { userId: string | null; rateLimitKey: string; owner: string; name: string; branch?: string | null; idempotencyKey?: string | null; geminiConsent: boolean; since: Date; limit: number }) {
  const activeKey = publicActiveKey(input.owner, input.name, input.branch);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_advisory_xact_lock(hashtextextended(${input.rateLimitKey}, 0)) IS NULL AS locked`;
    if (!input.userId) {
      await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_advisory_xact_lock(hashtextextended('public-repo-atlas:global', 0)) IS NULL AS locked`;
    }
    await tx.repo_atlas_jobs.updateMany({
      where: { active_key: activeKey, processing_mode: "LEGACY_REDIS", status: "QUEUED", created_at: { lt: staleQueuedCutoff() } },
      data: { status: "FAILED", stage: "WORKER_UNAVAILABLE", active_key: null, error_message: STALE_QUEUED_MESSAGE, finished_at: new Date() },
    });
    const activeJob = await tx.repo_atlas_jobs.findFirst({
      where: { active_key: activeKey, status: { in: ["QUEUED", "RUNNING"] } },
      orderBy: { created_at: "desc" },
    });
    if (activeJob) return { job: activeJob, reused: true, rateLimited: false };
    if (input.idempotencyKey) {
      const prior = await tx.repo_atlas_jobs.findUnique({ where: { idempotency_key: input.idempotencyKey } });
      if (prior) return { job: prior, reused: true, rateLimited: false };
    }
    if (input.userId) {
      const recentCount = await tx.repo_atlas_jobs.count({ where: { requested_by: input.userId, repository_id: null, created_at: { gte: input.since } } });
      if (recentCount >= input.limit) return { job: null, reused: false, rateLimited: true };
    } else {
      const globalRecentCount = await tx.repo_atlas_jobs.count({ where: { repository_id: null, requested_by: null, created_at: { gte: input.since } } });
      if (globalRecentCount >= input.limit * 6) return { job: null, reused: false, rateLimited: true };
    }
    const job = await tx.repo_atlas_jobs.create({ data: { active_key: activeKey, processing_mode: "POSTGRES", branch_name: input.branch ?? null, idempotency_key: input.idempotencyKey ?? null, gemini_consent: input.geminiConsent, requested_by: input.userId, owner_login: input.owner, repository_name: input.name, retry_limit: 4 } });
    return { job, reused: false, rateLimited: false };
  });
}

export async function claimRepoAtlasStep(jobId: string, owner: string): Promise<DurableRepoAtlasJob | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{
      id: string; repository_id: string | null; workspace_id: string | null; requested_by: string | null;
      owner_login: string; repository_name: string; branch_name: string | null; commit_sha: string | null; processing_mode: string;
      stage: string; status: string; gemini_consent: boolean; checkpoint: unknown; attempt_count: number;
      retry_limit: number; next_retry_at: Date | null;
    }>>`SELECT "id", "repository_id", "workspace_id", "requested_by", "owner_login", "repository_name",
      "branch_name", "commit_sha", "processing_mode", "stage", "status", "gemini_consent", "checkpoint", "attempt_count",
      "retry_limit", "next_retry_at" FROM "repo_atlas_jobs"
      WHERE "id" = ${jobId}::uuid
        AND (
          ("processing_mode" = 'POSTGRES' AND ("status" = 'QUEUED' OR ("status" = 'RUNNING' AND "lease_expires_at" <= now())))
          OR ("processing_mode" = 'LEGACY_REDIS' AND "status" = 'QUEUED')
          OR ("processing_mode" = 'LEGACY_REDIS' AND "status" = 'RUNNING' AND (
            ("lease_owner" = 'repo-atlas-redis-worker' AND "lease_expires_at" <= now())
            OR ("lease_owner" IS NULL AND "lease_expires_at" IS NULL AND "updated_at" <= now() - interval '5 minutes')
          ))
        )
        AND ("next_retry_at" IS NULL OR "next_retry_at" <= now())
      FOR UPDATE SKIP LOCKED`;
    const job = rows[0];
    if (!job) return null;
    if (job.attempt_count >= job.retry_limit && !["ENHANCING_AI", "AI_RETRYING"].includes(job.stage)) {
      await tx.repo_atlas_jobs.updateMany({ where: { id: job.id, status: job.status }, data: { status: "FAILED", stage: "FAILED", error_message: "Processing lease expired after the retry limit.", active_key: null, finished_at: new Date(), lease_owner: null, lease_token: null, lease_expires_at: null } });
      return null;
    }

    if (job.stage === "ENHANCING_AI" || job.stage === "AI_RETRYING") {
      await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_advisory_xact_lock(hashtextextended('repo-atlas-ai-concurrency', 0)) IS NULL AS locked`;
      const active = await tx.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int AS count FROM "repo_atlas_jobs"
        WHERE "processing_mode" = 'POSTGRES' AND "status" = 'RUNNING' AND "stage" IN ('ENHANCING_AI', 'AI_RETRYING')
          AND "lease_expires_at" > now() AND "id" <> ${job.id}::uuid`;
      if ((active[0]?.count ?? 0) >= 1) return null;
    }

    const token = randomUUID();
    const claimed = await tx.$queryRaw<Array<DurableRepoAtlasJob>>`UPDATE "repo_atlas_jobs"
      SET "processing_mode" = 'POSTGRES', "status" = 'RUNNING', "stage" = CASE WHEN "stage" = 'AI_RETRYING' THEN 'ENHANCING_AI' WHEN "stage" IN ('QUEUED', 'FETCHING_REPOSITORY') THEN 'FETCHING_REPOSITORY' ELSE "stage" END,
          "lease_owner" = ${owner}, "lease_token" = ${token}::uuid,
          "lease_expires_at" = now() + interval '60 seconds',
          "attempt_count" = CASE WHEN "attempt_count" >= "retry_limit" THEN "attempt_count" ELSE "attempt_count" + 1 END,
          "updated_at" = now()
      WHERE "id" = ${job.id}::uuid
      RETURNING "id", "repository_id", "workspace_id", "requested_by", "owner_login", "repository_name",
        "branch_name", "commit_sha", "processing_mode", "stage", "status", "gemini_consent", "checkpoint", "attempt_count",
        "retry_limit", "lease_token"`;
    return claimed[0] ?? null;
  });
}

export async function claimLegacyRepoAtlasJobForWorker(jobId: string) {
  const claimed = await prisma.$executeRaw`UPDATE "repo_atlas_jobs"
    SET "status" = 'RUNNING', "stage" = 'FETCHING_REPOSITORY', "lease_owner" = 'repo-atlas-redis-worker',
        "lease_expires_at" = now() + interval '2 minutes', "updated_at" = now()
    WHERE "id" = ${jobId}::uuid AND "processing_mode" = 'LEGACY_REDIS' AND "status" = 'QUEUED'`;
  return Number(claimed) === 1;
}

export async function recoverExpiredRepoAtlasLease(jobId: string) {
  const now = new Date();
  const stale = await prisma.repo_atlas_jobs.findFirst({ where: { id: jobId, processing_mode: "POSTGRES", status: "RUNNING", lease_expires_at: { lte: now } }, select: { stage: true, attempt_count: true, retry_limit: true } });
  if (!stale) return;
  const exhaustedNonAi = stale.attempt_count >= stale.retry_limit && stale.stage !== "ENHANCING_AI";
  await prisma.repo_atlas_jobs.updateMany({
    where: { id: jobId, processing_mode: "POSTGRES", status: "RUNNING", lease_expires_at: { lte: now } },
    data: { status: exhaustedNonAi ? "FAILED" : "QUEUED", stage: exhaustedNonAi ? "FAILED" : (stale.stage === "ENHANCING_AI" ? "AI_RETRYING" : "RETRYING"), error_message: exhaustedNonAi ? "Processing was interrupted after the retry limit." : null, ...(exhaustedNonAi ? { active_key: null, checkpoint: Prisma.DbNull } : {}), finished_at: exhaustedNonAi ? now : null, next_retry_at: exhaustedNonAi ? null : now, lease_owner: null, lease_token: null, lease_expires_at: null },
  });
}

export async function saveRepoAtlasStep(job: DurableRepoAtlasJob, data: { stage: string; checkpoint: unknown; commitSha?: string | null; branchName?: string | null; fallbackSnapshot?: ArchitectureGraph }) {
  await prisma.$transaction(async (tx) => {
    let snapshotId: string | undefined;
    if (data.fallbackSnapshot && data.commitSha) {
      if (!job.repository_id) await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_advisory_xact_lock(hashtextextended(${`repo-atlas-snapshot:${job.owner_login.toLowerCase()}/${job.repository_name.toLowerCase()}:${data.commitSha}`}, 0)) IS NULL AS locked`;
      const existing = job.repository_id
        ? await tx.repo_atlas_snapshots.findUnique({ where: { repository_id_commit_sha: { repository_id: job.repository_id, commit_sha: data.commitSha } } })
        : await tx.repo_atlas_snapshots.findFirst({ where: { repository_id: null, owner_login: { equals: job.owner_login, mode: "insensitive" }, repository_name: { equals: job.repository_name, mode: "insensitive" }, branch_name: data.branchName ?? null, commit_sha: data.commitSha } });
      const snapshot = existing?.analysis_mode === "AI_ENHANCED"
        ? existing
        : existing
          ? await tx.repo_atlas_snapshots.update({ where: { id: existing.id }, data: { branch_name: data.branchName ?? null, graph: data.fallbackSnapshot as never, warnings: data.fallbackSnapshot.warnings, analysis_mode: "STATIC", created_at: new Date() } })
          : await tx.repo_atlas_snapshots.create({ data: { repository_id: job.repository_id, workspace_id: job.workspace_id, owner_login: job.owner_login, repository_name: job.repository_name, branch_name: data.branchName ?? null, commit_sha: data.commitSha, graph: data.fallbackSnapshot as never, warnings: data.fallbackSnapshot.warnings, analysis_mode: "STATIC" } });
      snapshotId = snapshot.id;
    }
    const updated = await tx.repo_atlas_jobs.updateMany({
      where: { id: job.id, lease_token: job.lease_token, status: "RUNNING", lease_expires_at: { gt: new Date() } },
      data: { status: "QUEUED", stage: data.stage, checkpoint: data.checkpoint as never, ...(data.commitSha ? { commit_sha: data.commitSha } : {}), ...(data.branchName ? { branch_name: data.branchName } : {}), ...(snapshotId ? { snapshot_id: snapshotId } : {}), attempt_count: 0, next_retry_at: null, lease_owner: null, lease_token: null, lease_expires_at: null },
    });
    if (updated.count !== 1) throw new Error("ARCHITECTURE_LEASE_LOST");
  });
}

export async function failRepoAtlasStep(job: DurableRepoAtlasJob, error: unknown, retryable: boolean, retryAfterMs = 0) {
  const message = error instanceof Error ? error.message.slice(0, 500) : "ARCHITECTURE_STEP_FAILED";
  const aiEnhancement = job.stage === "ENHANCING_AI" || job.stage === "AI_RETRYING";
  const exhausted = !retryable || job.attempt_count >= job.retry_limit;
  const backoff = repoAtlasRetryDelayMs(job.stage, job.attempt_count, retryAfterMs);
  const updated = await prisma.repo_atlas_jobs.updateMany({
    where: { id: job.id, lease_token: job.lease_token, status: "RUNNING", lease_expires_at: { gt: new Date() } },
    data: { status: exhausted ? "FAILED" : "QUEUED", stage: exhausted ? (aiEnhancement ? "AI_FAILED" : "FAILED") : (aiEnhancement ? "AI_RETRYING" : "RETRYING"), error_message: exhausted ? message : null, ...(exhausted ? { active_key: null, checkpoint: Prisma.DbNull } : {}), finished_at: exhausted ? new Date() : null, next_retry_at: exhausted ? null : new Date(Date.now() + backoff), lease_owner: null, lease_token: null, lease_expires_at: null },
  });
  return updated.count === 1;
}

export async function completeDurableRepoAtlasStep(job: DurableRepoAtlasJob, input: { graph: ArchitectureGraph; analysisMode: string; stage: string; commitSha?: string; failed?: boolean; errorMessage?: string | null }) {
  const result = await prisma.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "repo_atlas_jobs"
      WHERE "id" = ${job.id}::uuid AND "lease_token" = ${job.lease_token}::uuid
        AND "status" = 'RUNNING' AND "lease_expires_at" > now() FOR UPDATE`;
    if (!owned.length) throw new Error("ARCHITECTURE_LEASE_LOST");
    const commitSha = input.commitSha ?? job.commit_sha;
    if (!commitSha) throw new Error("ARCHITECTURE_CHECKPOINT_MISSING_COMMIT");
    if (!job.repository_id) await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_advisory_xact_lock(hashtextextended(${`repo-atlas-snapshot:${job.owner_login.toLowerCase()}/${job.repository_name.toLowerCase()}:${commitSha}`}, 0)) IS NULL AS locked`;
    const existing = job.repository_id
      ? await tx.repo_atlas_snapshots.findUnique({ where: { repository_id_commit_sha: { repository_id: job.repository_id, commit_sha: commitSha } } })
      : await tx.repo_atlas_snapshots.findFirst({ where: { repository_id: null, owner_login: { equals: job.owner_login, mode: "insensitive" }, repository_name: { equals: job.repository_name, mode: "insensitive" }, branch_name: job.branch_name, commit_sha: commitSha } });
    const snapshot = existing
      ? await tx.repo_atlas_snapshots.update({ where: { id: existing.id }, data: { branch_name: job.branch_name, graph: input.graph as never, warnings: input.graph.warnings, analysis_mode: input.analysisMode, created_at: new Date() } })
      : await tx.repo_atlas_snapshots.create({ data: { repository_id: job.repository_id, workspace_id: job.workspace_id, owner_login: job.owner_login, repository_name: job.repository_name, branch_name: job.branch_name, commit_sha: commitSha, graph: input.graph as never, warnings: input.graph.warnings, analysis_mode: input.analysisMode } });
    const updated = await tx.repo_atlas_jobs.updateMany({ where: { id: job.id, lease_token: job.lease_token, status: "RUNNING", lease_expires_at: { gt: new Date() } }, data: { status: input.failed ? "FAILED" : "COMPLETED", stage: input.stage, commit_sha: commitSha, snapshot_id: snapshot.id, error_message: input.errorMessage ?? null, active_key: null, finished_at: new Date(), checkpoint: Prisma.DbNull, lease_owner: null, lease_token: null, lease_expires_at: null, next_retry_at: null } });
    if (updated.count !== 1) throw new Error("ARCHITECTURE_LEASE_LOST");
    return snapshot;
  });
  return result;
}

export async function updateJob(jobId: string, data: { status?: string; stage?: string; active_key?: string | null; commit_sha?: string | null; error_message?: string | null; snapshot_id?: string | null; finished_at?: Date | null }) {
  return prisma.$transaction(async (tx) => {
    const terminalOrQueued = data.status === "QUEUED" || data.status === "FAILED";
    const updated = await tx.repo_atlas_jobs.update({ where: { id: jobId }, data: { ...data, ...(terminalOrQueued ? { lease_owner: null, lease_token: null, lease_expires_at: null } : {}) } });
    if (!terminalOrQueued && (data.status === "RUNNING" || data.stage)) {
      await tx.$executeRaw`UPDATE "repo_atlas_jobs" SET "lease_expires_at" = now() + interval '2 minutes', "updated_at" = now()
        WHERE "id" = ${jobId}::uuid AND "processing_mode" = 'LEGACY_REDIS' AND "status" = 'RUNNING'`;
    }
    return updated;
  });
}

export async function completeJob(jobId: string, data: { stage: string; commit_sha?: string; snapshot_id: string }) {
  const job = await prisma.repo_atlas_jobs.update({ where: { id: jobId }, data: { ...data, status: "COMPLETED", active_key: null, error_message: null, finished_at: new Date() } });
  return job.rerun_requested;
}

export async function createSnapshot(input: { repositoryId: string | null; workspaceId: string | null; owner: string; name: string; commitSha: string; branchName?: string | null; graph: ArchitectureGraph; analysisMode?: string }) {
  if (input.repositoryId) {
    return prisma.repo_atlas_snapshots.upsert({
      where: { repository_id_commit_sha: { repository_id: input.repositoryId, commit_sha: input.commitSha } },
      create: { repository_id: input.repositoryId, workspace_id: input.workspaceId, owner_login: input.owner, repository_name: input.name, branch_name: input.branchName ?? null, commit_sha: input.commitSha, graph: input.graph, warnings: input.graph.warnings, analysis_mode: input.analysisMode ?? "STATIC" },
      update: { branch_name: input.branchName ?? null, graph: input.graph, warnings: input.graph.warnings, analysis_mode: input.analysisMode ?? "STATIC", created_at: new Date() },
    });
  }
  return prisma.repo_atlas_snapshots.create({ data: { owner_login: input.owner, repository_name: input.name, branch_name: input.branchName ?? null, commit_sha: input.commitSha, graph: input.graph, warnings: input.graph.warnings, analysis_mode: input.analysisMode ?? "STATIC" } });
}

export async function latestSnapshotForIssue(repositoryId: string) {
  return latestConnectedSnapshot(repositoryId);
}
