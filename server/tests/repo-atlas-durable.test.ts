import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { prisma } from "./setup.js";
import { claimLegacyRepoAtlasJobForWorker, claimRepoAtlasStep, completeDurableRepoAtlasStep, createPublicJobUnderLimit, failRepoAtlasStep, saveRepoAtlasStep } from "../src/repositories/repo-atlas.repository.js";
import { advanceRepoAtlasJob } from "../src/services/repo-atlas-durable.service.js";

const graph = {
  schemaVersion: 6 as const,
  overview: "Static integration test graph",
  nodes: [],
  edges: [],
  externalDependencies: [],
  warnings: [],
  stats: { filesAnalyzed: 0, filesSkipped: 0, importCount: 0, truncated: false },
};

async function durableJob(overrides: Record<string, unknown> = {}) {
  return prisma.repo_atlas_jobs.create({ data: {
    processing_mode: "POSTGRES",
    owner_login: "durable-test-owner",
    repository_name: `repo-${randomUUID().slice(0, 8)}`,
    ...overrides,
  } as never });
}

describe("PostgreSQL-backed Architecture jobs", () => {
  it("atomically permits only one concurrent claim", async () => {
    const job = await durableJob();
    const claims = await Promise.all([claimRepoAtlasStep(job.id, "runner-a"), claimRepoAtlasStep(job.id, "runner-b")]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await claimRepoAtlasStep(job.id, "runner-c")).toBeNull();
  });

  it("keeps a retried Gemini step on the AI stage", async () => {
    const job = await durableJob({
      status: "QUEUED",
      stage: "AI_RETRYING",
      commit_sha: "a".repeat(40),
      checkpoint: { phase: "ENHANCE", commitSha: "a".repeat(40), graph, evidence: { manifests: [] } },
      attempt_count: 1,
      retry_limit: 4,
    });
    const claim = await claimRepoAtlasStep(job.id, "api-runner");
    expect(claim?.stage).toBe("ENHANCING_AI");
    expect(claim?.attempt_count).toBe(2);
  });

  it("honors a Gemini 503 Retry-After while keeping the AI checkpoint queued", async () => {
    const job = await durableJob({ status: "QUEUED", stage: "ENHANCING_AI", commit_sha: "b".repeat(40), checkpoint: { phase: "ENHANCE", commitSha: "b".repeat(40), graph, evidence: { manifests: [] } }, retry_limit: 4 });
    const claim = await claimRepoAtlasStep(job.id, "api-runner");
    expect(claim).not.toBeNull();
    const before = Date.now();
    expect(await failRepoAtlasStep(claim!, new Error("Gemini request failed (HTTP 503)."), true, 45_000)).toBe(true);
    const stored = await prisma.repo_atlas_jobs.findUniqueOrThrow({ where: { id: job.id } });
    expect(stored.status).toBe("QUEUED");
    expect(stored.stage).toBe("AI_RETRYING");
    expect(stored.next_retry_at?.getTime()).toBeGreaterThanOrEqual(before + 45_000);
    expect(stored.checkpoint).toMatchObject({ phase: "ENHANCE", commitSha: "b".repeat(40) });
  });

  it("adopts a queued legacy job in place and prevents the Redis worker from claiming it afterward", async () => {
    const job = await durableJob({ processing_mode: "LEGACY_REDIS", stage: "QUEUED" });
    const claim = await claimRepoAtlasStep(job.id, "api-runner");
    expect(claim?.id).toBe(job.id);
    expect(claim?.processing_mode).toBe("POSTGRES");
    expect(claim?.status).toBe("RUNNING");
    expect(await claimLegacyRepoAtlasJobForWorker(job.id)).toBe(false);
  });

  it("lets an already claimed Redis worker keep ownership while it is active", async () => {
    const job = await durableJob({ processing_mode: "LEGACY_REDIS", stage: "QUEUED" });
    expect(await claimLegacyRepoAtlasJobForWorker(job.id)).toBe(true);
    const stored = await prisma.repo_atlas_jobs.findUniqueOrThrow({ where: { id: job.id } });
    expect(stored.processing_mode).toBe("LEGACY_REDIS");
    expect(stored.lease_expires_at?.getTime()).toBeGreaterThan(Date.now());
    const state = await prisma.$queryRaw<Array<{ db_now: Date; lease_expires_at: Date | null; expired: boolean; mode: string; status: string }>>`SELECT now() AS db_now, "lease_expires_at", "lease_expires_at" <= now() AS expired, "processing_mode" AS mode, "status" FROM "repo_atlas_jobs" WHERE "id" = ${job.id}::uuid`;
    expect(state[0]?.expired).toBe(false);
    expect(await claimRepoAtlasStep(job.id, "api-runner")).toBeNull();
    expect(stored.status).toBe("RUNNING");
  });

  it("recovers an abandoned legacy running job after its lease expires", async () => {
    const job = await durableJob({ processing_mode: "LEGACY_REDIS", status: "RUNNING", stage: "ANALYZING_FILES", lease_owner: "repo-atlas-redis-worker", lease_expires_at: new Date(Date.now() - 1000) });
    const claim = await claimRepoAtlasStep(job.id, "api-runner");
    expect(claim?.id).toBe(job.id);
    expect(claim?.processing_mode).toBe("POSTGRES");
    expect(claim?.lease_token).toBeTruthy();
  });

  it("preserves a checkpoint across steps and rejects a stale owner token", async () => {
    const job = await durableJob();
    const first = await claimRepoAtlasStep(job.id, "runner-a");
    expect(first).not.toBeNull();
    await saveRepoAtlasStep(first!, { stage: "ANALYZING_FILES", checkpoint: { phase: "ANALYZE", commitSha: "a".repeat(40) }, commitSha: "a".repeat(40), branchName: "main" });
    const second = await claimRepoAtlasStep(job.id, "runner-b");
    expect(second?.lease_token).not.toBe(first?.lease_token);
    expect(second?.checkpoint).toMatchObject({ phase: "ANALYZE", commitSha: "a".repeat(40) });
    await expect(saveRepoAtlasStep(first!, { stage: "ENHANCING_AI", checkpoint: { phase: "ENHANCE" } })).rejects.toThrow("ARCHITECTURE_LEASE_LOST");
  });

  it("shows a persisted static map while the requested AI enhancement is still pending", async () => {
    const commitSha = "d".repeat(40);
    const job = await durableJob({ gemini_consent: true });
    const claim = await claimRepoAtlasStep(job.id, "runner-a");
    expect(claim).not.toBeNull();
    await saveRepoAtlasStep(claim!, {
      stage: "ENHANCING_AI",
      checkpoint: { phase: "ENHANCE", commitSha, graph, evidence: { manifests: [] } },
      commitSha,
      branchName: "main",
      fallbackSnapshot: graph,
    });
    const storedJob = await prisma.repo_atlas_jobs.findUniqueOrThrow({ where: { id: job.id } });
    const snapshot = storedJob.snapshot_id ? await prisma.repo_atlas_snapshots.findUniqueOrThrow({ where: { id: storedJob.snapshot_id } }) : null;
    expect(storedJob.status).toBe("QUEUED");
    expect(storedJob.stage).toBe("ENHANCING_AI");
    expect(snapshot).toMatchObject({ analysis_mode: "STATIC", branch_name: "main", commit_sha: commitSha });
  });

  it("reclaims a running job only after its lease expires", async () => {
    const job = await durableJob();
    const first = await claimRepoAtlasStep(job.id, "runner-a");
    expect(first).not.toBeNull();
    expect(await claimRepoAtlasStep(job.id, "runner-b")).toBeNull();
    await prisma.repo_atlas_jobs.update({ where: { id: job.id }, data: { lease_expires_at: new Date(Date.now() - 1000) } });
    const recovered = await claimRepoAtlasStep(job.id, "runner-b");
    expect(recovered?.lease_token).not.toBe(first?.lease_token);
    expect(recovered?.attempt_count).toBe(2);
  });

  it("reuses the same idempotency key after the original job completes", async () => {
    const requestKey = `test-${randomUUID()}`;
    const input = { userId: null, rateLimitKey: `ip:${randomUUID()}`, owner: "durable-test-owner", name: `repo-${randomUUID().slice(0, 8)}`, branch: "main", geminiConsent: false, idempotencyKey: requestKey, since: new Date(Date.now() - 60_000), limit: 5 };
    const first = await createPublicJobUnderLimit(input);
    expect(first.job).not.toBeNull();
    expect(first.job?.retry_limit).toBe(4);
    expect(first.job?.gemini_consent).toBe(false);
    await prisma.repo_atlas_jobs.update({ where: { id: first.job!.id }, data: { status: "COMPLETED", active_key: null, finished_at: new Date() } });
    const duplicate = await createPublicJobUnderLimit(input);
    expect(duplicate.job?.id).toBe(first.job?.id);
    expect(duplicate.reused).toBe(true);
  });

  it("stops retrying at the per-step retry limit", async () => {
    const job = await durableJob({ retry_limit: 2 });
    const first = await claimRepoAtlasStep(job.id, "runner-a");
    expect(first).not.toBeNull();
    expect(await failRepoAtlasStep(first!, new Error("temporary"), true)).toBe(true);
    await prisma.repo_atlas_jobs.update({ where: { id: job.id }, data: { next_retry_at: new Date(Date.now() - 1000) } });
    const second = await claimRepoAtlasStep(job.id, "runner-b");
    expect(second?.attempt_count).toBe(2);
    expect(await failRepoAtlasStep(second!, new Error("still unavailable"), true)).toBe(true);
    const stored = await prisma.repo_atlas_jobs.findUniqueOrThrow({ where: { id: job.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.finished_at).not.toBeNull();
  });

  it("persists the snapshot before reporting completion", async () => {
    const job = await durableJob({ commit_sha: "b".repeat(40) });
    const claim = await claimRepoAtlasStep(job.id, "runner-a");
    expect(claim).not.toBeNull();
    const snapshot = await completeDurableRepoAtlasStep(claim!, { graph, analysisMode: "AI_ENHANCED", stage: "READY_AI_ENHANCED" });
    const stored = await prisma.repo_atlas_jobs.findUniqueOrThrow({ where: { id: job.id } });
    expect(stored.status).toBe("COMPLETED");
    expect(stored.snapshot_id).toBe(snapshot.id);
    expect(snapshot.analysis_mode).toBe("AI_ENHANCED");
  });

  it("saves static fallback after an interrupted final AI step without reporting AI success", async () => {
    const commitSha = "c".repeat(40);
    const job = await durableJob({ status: "RUNNING", stage: "ENHANCING_AI", commit_sha: commitSha, checkpoint: { phase: "ENHANCE", commitSha, graph, evidence: { manifests: [] } }, attempt_count: 1, retry_limit: 1, lease_owner: "dead-runner", lease_token: randomUUID(), lease_expires_at: new Date(Date.now() - 1000), gemini_consent: true });
    const result = await advanceRepoAtlasJob(job.id, { publicOnly: true });
    expect(result?.job.status).toBe("FAILED");
    expect(result?.job.stage).toBe("AI_FAILED");
    expect(result?.snapshot?.analysis_mode).toBe("STATIC_FALLBACK");
  });
});
