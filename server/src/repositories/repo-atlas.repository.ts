import { prisma } from "../db/prisma.js";
import type { ArchitectureGraph } from "../lib/repo-atlas/types.js";

export async function findAccessibleRepository(workspaceId: string, userId: string, repositoryId: string) {
  return prisma.github_repositories.findFirst({
    where: { id: repositoryId, workspace_id: workspaceId, members: { some: { user_id: userId } } },
    select: { id: true, workspace_id: true, owner_login: true, name: true, full_name: true, visibility: true, default_branch: true, members: { where: { user_id: userId }, select: { role: true, can_manage_settings: true } } },
  });
}

export async function latestConnectedSnapshot(repositoryId: string) {
  return prisma.repo_atlas_snapshots.findFirst({ where: { repository_id: repositoryId }, orderBy: { created_at: "desc" } });
}

export async function latestPublicSnapshot(owner: string, name: string) {
  return prisma.repo_atlas_snapshots.findFirst({ where: { repository_id: null, owner_login: { equals: owner, mode: "insensitive" }, repository_name: { equals: name, mode: "insensitive" } }, orderBy: { created_at: "desc" } });
}

export async function snapshotForCommit(input: { repositoryId: string | null; owner: string; name: string; commitSha: string }) {
  return prisma.repo_atlas_snapshots.findFirst({ where: { repository_id: input.repositoryId, owner_login: { equals: input.owner, mode: "insensitive" }, repository_name: { equals: input.name, mode: "insensitive" }, commit_sha: input.commitSha }, orderBy: { created_at: "desc" } });
}

export async function latestConnectedJob(repositoryId: string) {
  return prisma.repo_atlas_jobs.findFirst({ where: { repository_id: repositoryId }, orderBy: { created_at: "desc" } });
}

export async function activeConnectedJob(repositoryId: string) {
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
  return prisma.repo_atlas_jobs.findFirst({
    where: {
      active_key: publicActiveKey(owner, name, branch),
      status: { in: ["QUEUED", "RUNNING"] },
    },
    orderBy: { created_at: "desc" },
  });
}

export async function createConnectedJob(input: { repositoryId: string; workspaceId: string; userId: string; owner: string; name: string }) {
  return prisma.repo_atlas_jobs.create({ data: { active_key: `connected:${input.repositoryId}`, repository_id: input.repositoryId, workspace_id: input.workspaceId, requested_by: input.userId, owner_login: input.owner, repository_name: input.name } });
}

export async function createPublicJobUnderLimit(input: { userId: string | null; rateLimitKey: string; owner: string; name: string; branch?: string | null; since: Date; limit: number }) {
  const activeKey = publicActiveKey(input.owner, input.name, input.branch);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_advisory_xact_lock(hashtextextended(${input.rateLimitKey}, 0)) IS NULL AS locked`;
    if (!input.userId) {
      await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_advisory_xact_lock(hashtextextended('public-repo-atlas:global', 0)) IS NULL AS locked`;
    }
    const activeJob = await tx.repo_atlas_jobs.findFirst({
      where: { active_key: activeKey, status: { in: ["QUEUED", "RUNNING"] } },
      orderBy: { created_at: "desc" },
    });
    if (activeJob) return { job: activeJob, reused: true, rateLimited: false };
    if (input.userId) {
      const recentCount = await tx.repo_atlas_jobs.count({ where: { requested_by: input.userId, repository_id: null, created_at: { gte: input.since } } });
      if (recentCount >= input.limit) return { job: null, reused: false, rateLimited: true };
    } else {
      const globalRecentCount = await tx.repo_atlas_jobs.count({ where: { repository_id: null, requested_by: null, created_at: { gte: input.since } } });
      if (globalRecentCount >= input.limit * 6) return { job: null, reused: false, rateLimited: true };
    }
    const job = await tx.repo_atlas_jobs.create({ data: { active_key: activeKey, requested_by: input.userId, owner_login: input.owner, repository_name: input.name } });
    return { job, reused: false, rateLimited: false };
  });
}

export async function updateJob(jobId: string, data: { status?: string; stage?: string; active_key?: string | null; commit_sha?: string | null; error_message?: string | null; snapshot_id?: string | null; finished_at?: Date | null }) {
  return prisma.repo_atlas_jobs.update({ where: { id: jobId }, data });
}

export async function requestConnectedJobRerun(jobId: string) {
  await prisma.repo_atlas_jobs.updateMany({ where: { id: jobId, status: "RUNNING" }, data: { rerun_requested: true } });
}

export async function completeJob(jobId: string, data: { stage: string; commit_sha?: string; snapshot_id: string }) {
  const job = await prisma.repo_atlas_jobs.update({ where: { id: jobId }, data: { ...data, status: "COMPLETED", active_key: null, error_message: null, finished_at: new Date() } });
  return job.rerun_requested;
}

export async function createSnapshot(input: { repositoryId: string | null; workspaceId: string | null; owner: string; name: string; commitSha: string; graph: ArchitectureGraph; analysisMode?: string }) {
  if (input.repositoryId) {
    return prisma.repo_atlas_snapshots.upsert({
      where: { repository_id_commit_sha: { repository_id: input.repositoryId, commit_sha: input.commitSha } },
      create: { repository_id: input.repositoryId, workspace_id: input.workspaceId, owner_login: input.owner, repository_name: input.name, commit_sha: input.commitSha, graph: input.graph, warnings: input.graph.warnings, analysis_mode: input.analysisMode ?? "STATIC" },
      update: { graph: input.graph, warnings: input.graph.warnings, analysis_mode: input.analysisMode ?? "STATIC", created_at: new Date() },
    });
  }
  return prisma.repo_atlas_snapshots.create({ data: { owner_login: input.owner, repository_name: input.name, commit_sha: input.commitSha, graph: input.graph, warnings: input.graph.warnings, analysis_mode: input.analysisMode ?? "STATIC" } });
}

export async function latestSnapshotForIssue(repositoryId: string) {
  return latestConnectedSnapshot(repositoryId);
}
