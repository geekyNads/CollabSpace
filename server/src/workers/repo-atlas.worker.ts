import "dotenv/config";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { prisma } from "../db/prisma.js";
import { analyzeRepository } from "../lib/repo-atlas/analyzer.js";
import { readRepositoryArchive } from "../lib/repo-atlas/archive.js";
import { enhanceArchitecture } from "../lib/repo-atlas/enhance.js";
import { bullMqRedisOptions, observeBullMqRedis, redisUrl } from "../lib/redis.js";
import { idempotentShutdown } from "../lib/idempotent-shutdown.js";
import { REPO_ATLAS_QUEUE } from "../queues/repo-atlas.queue.js";
import { claimLegacyRepoAtlasJobForWorker, completeJob, createSnapshot, snapshotForCommit, updateJob } from "../repositories/repo-atlas.repository.js";
import { getGithubAccessToken } from "../services/github-oauth.service.js";
import { completedArchitectureStage, isReusableAiEnhancedSnapshot } from "../lib/repo-atlas/cache.js";

type JobPayload = { jobId: string; owner: string; name: string; branch?: string | null; userId: string | null; repositoryId: string | null; workspaceId: string | null };
const api = "https://api.github.com";
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;

async function request(path: string, token?: string, timeoutMs = 30_000) {
  const url = new URL(path, api);
  if (url.origin !== api) throw new Error("UNSAFE_GITHUB_API_URL");
  const response = await fetch(url, {
    headers: { accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "GitCollab-Architecture", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    if (response.status === 404) throw new Error("REPOSITORY_UNAVAILABLE_OR_NOT_ACCESSIBLE");
    if (response.status === 429 || (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")))) {
      const seconds = Number(response.headers.get("retry-after"));
      const reset = Number(response.headers.get("x-ratelimit-reset"));
      const retryAt = seconds > 0 ? Date.now() + seconds * 1000 : reset > 0 ? reset * 1000 : 0;
      const when = retryAt > Date.now() ? " Try again after " + new Date(retryAt).toISOString() + "." : " Please try again later.";
      throw new UnrecoverableError("GitHub temporarily limited map generation." + when);
    }
    throw new Error(`GITHUB_REQUEST_FAILED_${response.status}`);
  }
  return response;
}

async function getToken(userId: string | null, isPublic: boolean) {
  if (!userId) return undefined;
  try { return await getGithubAccessToken(userId); } catch (error) {
    if (isPublic) return undefined;
    throw error;
  }
}

async function processArchitecture(job: JobPayload, queueJob: Job<JobPayload>) {
  if (!await claimLegacyRepoAtlasJobForWorker(job.jobId)) {
    console.info("Skipped legacy RepoAtlas queue item because PostgreSQL processing owns the job", { jobId: job.jobId });
    return;
  }
  const userId = job.userId;
  const token = await getToken(userId, !job.repositoryId);
  await queueJob.updateProgress({ stage: "FETCHING_REPOSITORY" });
  const repoPath = `/repos/${encodeURIComponent(job.owner)}/${encodeURIComponent(job.name)}`;
  const metadata = await (await request(repoPath, token)).json() as { private?: boolean; default_branch?: string; full_name?: string; owner?: { login?: string } };
  if (!job.repositoryId && metadata.private) throw new Error("PUBLIC_REPOSITORY_ONLY");
  const branch = job.branch || metadata.default_branch;
  if (!branch) throw new Error("DEFAULT_BRANCH_NOT_FOUND");
  const branchInfo = await (await request(`${repoPath}/branches/${encodeURIComponent(branch)}`, token)).json() as { commit?: { sha?: string } };
  const commitSha = branchInfo.commit?.sha;
  if (!commitSha) throw new Error("DEFAULT_BRANCH_COMMIT_NOT_FOUND");
  await updateJob(job.jobId, { stage: "ANALYZING_FILES", commit_sha: commitSha });
  await queueJob.updateProgress({ stage: "ANALYZING_FILES" });
  const cached = await snapshotForCommit({ repositoryId: job.repositoryId, owner: metadata.owner?.login ?? job.owner, name: job.name, commitSha });
  if (cached && isReusableAiEnhancedSnapshot(cached)) {
    await completeJob(job.jobId, { stage: "READY_AI_ENHANCED_CACHE", snapshot_id: cached.id, commit_sha: commitSha });
    return;
  }
  const archive = await request(`${repoPath}/tarball/${encodeURIComponent(commitSha)}`, token, 60_000);
  const contentLength = Number(archive.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_ARCHIVE_BYTES) {
    throw new UnrecoverableError("Repository archive exceeds the 256 MB analysis limit.");
  }
  if (!archive.body) throw new Error("GitHub returned an empty repository archive.");
  const source = await readRepositoryArchive(archive.body);
  const sourceFiles = source.files;
  const graph = await analyzeRepository({ files: sourceFiles, totalTreeEntries: source.totalEntries, treeTruncated: source.truncated });
  const safeManifestNames = new Set(["package.json", "pnpm-workspace.yaml", "tsconfig.json", "turbo.json", "nx.json", "pyproject.toml", "requirements.txt", "go.mod", "cargo.toml", "pom.xml", "build.gradle", "composer.json"]);
  const manifestFiles = sourceFiles.filter((file) => safeManifestNames.has(file.path.split("/").at(-1)?.toLowerCase() ?? ""));
  const readme = sourceFiles.find((file) => file.path.split("/").at(-1)?.toLowerCase() === "readme.md")?.content;
  await updateJob(job.jobId, { stage: "ENHANCING_AI" });
  await queueJob.updateProgress({ stage: "ENHANCING_AI" });
  const access = job.repositoryId ? await prisma.github_repositories.findUnique({ where: { id: job.repositoryId }, select: { visibility: true } }) : null;
  const dbJob = await prisma.repo_atlas_jobs.findUnique({ where: { id: job.jobId }, select: { gemini_consent: true } });
  const allowGemini = !job.repositoryId || access?.visibility?.toLowerCase() === "public" || dbJob?.gemini_consent === true;
  const enhanced = allowGemini
    ? await enhanceArchitecture(graph, { ...(readme ? { readme } : {}), manifests: manifestFiles })
    : { graph, mode: "STATIC" as const };
  const snapshot = await createSnapshot({ repositoryId: job.repositoryId, workspaceId: job.workspaceId, owner: metadata.owner?.login ?? job.owner, name: job.name, branchName: branch, commitSha, graph: enhanced.graph, analysisMode: enhanced.mode });
  await completeJob(job.jobId, { stage: completedArchitectureStage(enhanced.mode), commit_sha: commitSha, snapshot_id: snapshot.id });
}

const redis = redisUrl();
if (!redis) throw new Error("REDIS_URL is required to run RepoAtlas architecture analysis");
const connection = new Redis(redis, bullMqRedisOptions());
observeBullMqRedis(connection, "RepoAtlas worker");
const worker = new Worker<JobPayload>(REPO_ATLAS_QUEUE, (job) => processArchitecture(job.data, job), { connection, concurrency: 2 });
worker.on("error", (error) => console.error("RepoAtlas worker error", error.name));
worker.on("failed", async (job, error) => {
  if (!job) return;
  const final = error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
  const failedDuringAi = typeof job.progress === "object" && job.progress !== null && "stage" in job.progress && job.progress.stage === "ENHANCING_AI";
  await updateJob(job.data.jobId, { status: final ? "FAILED" : "QUEUED", stage: final ? (failedDuringAi ? "AI_FAILED" : "FAILED") : (failedDuringAi ? "AI_RETRYING" : "RETRYING"), ...(final ? { active_key: null, finished_at: new Date() } : {}), error_message: final ? (error.message || "ANALYSIS_FAILED").slice(0, 500) : null }).catch(() => undefined);
});
worker.on("completed", (job) => console.info("RepoAtlas snapshot created", { jobId: job.data.jobId }));
console.info("RepoAtlas architecture worker ready.");

const shutdown = idempotentShutdown(async () => {
  let firstFailure: unknown;
  try { await worker.close(); } catch (error) { firstFailure = error; }
  try { await connection.quit(); } catch (error) { connection.disconnect(); firstFailure ??= error; }
  try { await prisma.$disconnect(); } catch (error) { firstFailure ??= error; }
  if (firstFailure) throw firstFailure;
});

function handleShutdown(signal: NodeJS.Signals) {
  console.info(`RepoAtlas worker received ${signal}; waiting for active analysis to finish.`);
  void shutdown().catch((error: unknown) => {
    console.error("RepoAtlas worker shutdown failed", error instanceof Error ? error.name : "UnknownError");
    process.exitCode = 1;
  });
}
process.once("SIGINT", handleShutdown);
process.once("SIGTERM", handleShutdown);
