import "dotenv/config";
import { UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import { prisma } from "../db/prisma.js";
import { analyzeRepository } from "../lib/repo-atlas/analyzer.js";
import { readRepositoryArchive } from "../lib/repo-atlas/archive.js";
import { ARCHITECTURE_SCHEMA_VERSION } from "../lib/repo-atlas/types.js";
import { enhanceArchitecture } from "../lib/repo-atlas/enhance.js";
import { redisUrl } from "../lib/redis.js";
import { REPO_ATLAS_QUEUE } from "../queues/repo-atlas.queue.js";
import { completeJob, createSnapshot, snapshotForCommit, updateJob } from "../repositories/repo-atlas.repository.js";
import { scheduleRepoAtlasFromPush } from "../services/repo-atlas.service.js";
import { getGithubAccessToken } from "../services/github-oauth.service.js";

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

async function processArchitecture(job: JobPayload) {
  const userId = job.userId;
  const token = await getToken(userId, !job.repositoryId);
  await updateJob(job.jobId, { status: "RUNNING", stage: "FETCHING_REPOSITORY" });
  const repoPath = `/repos/${encodeURIComponent(job.owner)}/${encodeURIComponent(job.name)}`;
  const metadata = await (await request(repoPath, token)).json() as { private?: boolean; default_branch?: string; full_name?: string; owner?: { login?: string } };
  if (!job.repositoryId && metadata.private) throw new Error("PUBLIC_REPOSITORY_ONLY");
  const branch = job.branch || metadata.default_branch;
  if (!branch) throw new Error("DEFAULT_BRANCH_NOT_FOUND");
  const branchInfo = await (await request(`${repoPath}/branches/${encodeURIComponent(branch)}`, token)).json() as { commit?: { sha?: string } };
  const commitSha = branchInfo.commit?.sha;
  if (!commitSha) throw new Error("DEFAULT_BRANCH_COMMIT_NOT_FOUND");
  await updateJob(job.jobId, { stage: "ANALYZING_FILES", commit_sha: commitSha });
  const cached = await snapshotForCommit({ repositoryId: job.repositoryId, owner: metadata.owner?.login ?? job.owner, name: job.name, commitSha });
  const cachedSchemaVersion = cached?.graph && typeof cached.graph === "object" && !Array.isArray(cached.graph) ? (cached.graph as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (cached && cachedSchemaVersion === ARCHITECTURE_SCHEMA_VERSION) {
    const rerun = await completeJob(job.jobId, { stage: "READY_FROM_CACHE", snapshot_id: cached.id, commit_sha: commitSha });
    if (rerun && job.repositoryId) await scheduleRepoAtlasFromPush(job.repositoryId);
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
  const enhanced = await enhanceArchitecture(graph, { ...(readme ? { readme } : {}), manifests: manifestFiles });
  const snapshot = await createSnapshot({ repositoryId: job.repositoryId, workspaceId: job.workspaceId, owner: metadata.owner?.login ?? job.owner, name: job.name, commitSha, graph: enhanced.graph, analysisMode: enhanced.mode });
  const rerun = await completeJob(job.jobId, { stage: "READY", commit_sha: commitSha, snapshot_id: snapshot.id });
  if (rerun && job.repositoryId) await scheduleRepoAtlasFromPush(job.repositoryId);
}

const redis = redisUrl();
if (!redis) throw new Error("REDIS_URL is required to run RepoAtlas architecture analysis");
const connection = new Redis(redis, { maxRetriesPerRequest: null });
const worker = new Worker<JobPayload>(REPO_ATLAS_QUEUE, (job) => processArchitecture(job.data), { connection, concurrency: 2 });
worker.on("failed", async (job, error) => {
  if (!job) return;
  const final = error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
  await updateJob(job.data.jobId, { status: final ? "FAILED" : "QUEUED", stage: final ? "FAILED" : "RETRYING", ...(final ? { active_key: null, finished_at: new Date() } : {}), error_message: final ? (error.message || "ANALYSIS_FAILED").slice(0, 500) : null }).catch(() => undefined);
});
worker.on("completed", (job) => console.info("RepoAtlas snapshot created", { jobId: job.data.jobId }));
console.info("RepoAtlas architecture worker ready.");

async function shutdown() { await worker.close(); await connection.quit(); await prisma.$disconnect(); }
process.once("SIGINT", () => { void shutdown().finally(() => process.exit(0)); });
process.once("SIGTERM", () => { void shutdown().finally(() => process.exit(0)); });
