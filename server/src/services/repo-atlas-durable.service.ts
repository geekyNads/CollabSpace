import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/client.js";
import { badRequest } from "../lib/AppError.js";
import { analyzeRepository } from "../lib/repo-atlas/analyzer.js";
import { readRepositoryArchive } from "../lib/repo-atlas/archive.js";
import { enhanceArchitecture } from "../lib/repo-atlas/enhance.js";
import { fetchGithubRepositoryArchive } from "../lib/repo-atlas/github-archive.js";
import { isReusableAiEnhancedSnapshot, completedArchitectureStage } from "../lib/repo-atlas/cache.js";
import { GeminiApiError } from "./gemini.service.js";
import { getGithubAccessToken } from "./github-oauth.service.js";
import {
  claimRepoAtlasStep,
  completeDurableRepoAtlasStep,
  failRepoAtlasStep,
  saveRepoAtlasStep,
  snapshotForCommit,
  type DurableRepoAtlasJob,
} from "../repositories/repo-atlas.repository.js";

type Evidence = { readme?: string; manifests: Array<{ path: string; content: string }> };
type Checkpoint = { phase?: "ANALYZE" | "ENHANCE"; commitSha?: string; graph?: Parameters<typeof enhanceArchitecture>[0]; evidence?: Evidence };

const REPO_API = "https://api.github.com";
const WORKER_ID = `http-${process.pid}-${randomUUID()}`;
const jobView = (job: { id: string; status: string; stage: string; error_message: string | null; commit_sha: string | null; created_at: Date; finished_at: Date | null; processing_mode?: string; gemini_consent?: boolean; next_retry_at?: Date | null }) => ({ id: job.id, status: job.status, stage: job.stage, error_message: job.error_message, commit_sha: job.commit_sha, created_at: job.created_at, finished_at: job.finished_at, ...(job.processing_mode ? { processing_mode: job.processing_mode } : {}), ...(typeof job.gemini_consent === "boolean" ? { gemini_consent: job.gemini_consent } : {}), ...(job.next_retry_at ? { next_retry_at: job.next_retry_at } : {}) });

async function githubRequest(path: string, token?: string, timeoutMs = 10_000) {
  const url = new URL(path, REPO_API);
  if (url.origin !== REPO_API) throw new Error("UNSAFE_GITHUB_API_URL");
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "GitCollab-Architecture", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw Object.assign(new Error("GitHub could not be reached before the step timed out."), { retryable: true });
  }
  if (!response.ok) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    const retrySeconds = Number(response.headers.get("retry-after"));
    const resetSeconds = Number(response.headers.get("x-ratelimit-reset"));
    const limited = response.status === 429 || (response.status === 403 && (remaining === "0" || response.headers.has("retry-after")));
    const error = new Error(response.status === 404 ? "REPOSITORY_UNAVAILABLE_OR_NOT_ACCESSIBLE" : `GITHUB_REQUEST_FAILED_${response.status}`);
    Object.assign(error, { status: response.status, retryable: limited || response.status === 408 || response.status >= 500, retryAfterMs: retrySeconds > 0 ? retrySeconds * 1000 : resetSeconds > 0 ? Math.max(0, resetSeconds * 1000 - Date.now()) : 0 });
    throw error;
  }
  return response;
}

async function tokenFor(job: DurableRepoAtlasJob) {
  if (!job.requested_by) return undefined;
  return getGithubAccessToken(job.requested_by);
}

function checkpointFor(job: DurableRepoAtlasJob): Checkpoint {
  if (!job.checkpoint || typeof job.checkpoint !== "object" || Array.isArray(job.checkpoint)) return {};
  return job.checkpoint as Checkpoint;
}

async function resolveRepository(job: DurableRepoAtlasJob, previous: Checkpoint) {
  const token = await tokenFor(job);
  const base = `/repos/${encodeURIComponent(job.owner_login)}/${encodeURIComponent(job.repository_name)}`;
  const metadata = await (await githubRequest(base, token)).json() as { private?: boolean; default_branch?: string; owner?: { login?: string } };
  if (!job.repository_id && metadata.private) throw new Error("PUBLIC_REPOSITORY_ONLY");
  const branch = job.branch_name || metadata.default_branch;
  if (!branch) throw new Error("DEFAULT_BRANCH_NOT_FOUND");
  const branchInfo = await (await githubRequest(`${base}/branches/${encodeURIComponent(branch)}`, token)).json() as { commit?: { sha?: string } };
  const commitSha = branchInfo.commit?.sha;
  if (!commitSha) throw new Error("DEFAULT_BRANCH_COMMIT_NOT_FOUND");
  const owner = metadata.owner?.login ?? job.owner_login;
  const cached = await snapshotForCommit({ repositoryId: job.repository_id, owner, name: job.repository_name, commitSha });
  if (job.gemini_consent && cached && isReusableAiEnhancedSnapshot(cached)) {
    await completeDurableRepoAtlasStep(job, { graph: cached.graph as never, analysisMode: "AI_ENHANCED", stage: "READY_AI_ENHANCED_CACHE", commitSha });
    return;
  }
  await saveRepoAtlasStep(job, { stage: "ANALYZING_FILES", checkpoint: { ...previous, phase: "ANALYZE", commitSha }, commitSha, branchName: branch });
}

async function analyzeFiles(job: DurableRepoAtlasJob, checkpoint: Checkpoint) {
  if (!checkpoint.commitSha) throw new Error("ARCHITECTURE_CHECKPOINT_MISSING_COMMIT");
  const token = await tokenFor(job);
  const archive = await fetchGithubRepositoryArchive({ owner: job.owner_login, repository: job.repository_name, commitSha: checkpoint.commitSha, ...(token ? { token } : {}), timeoutMs: 20_000 });
  const size = Number(archive.headers.get("content-length") || "0");
  if (Number.isFinite(size) && size > 25 * 1024 * 1024) throw new Error("Repository archive exceeds the 25 MB download limit.");
  if (!archive.body) throw new Error("GitHub returned an empty repository archive.");
  const source = await readRepositoryArchive(archive.body);
  const graph = await analyzeRepository({ files: source.files, totalTreeEntries: source.totalEntries, treeTruncated: source.truncated });
  if (!job.gemini_consent) {
    await completeDurableRepoAtlasStep(job, { graph, analysisMode: "STATIC", stage: "READY_STATIC", commitSha: checkpoint.commitSha });
    return;
  }
  const safeManifestNames = new Set(["package.json", "pnpm-workspace.yaml", "tsconfig.json", "turbo.json", "nx.json", "pyproject.toml", "requirements.txt", "go.mod", "cargo.toml", "pom.xml", "build.gradle", "composer.json"]);
  const manifests = source.files.filter((file) => safeManifestNames.has(file.path.split("/").at(-1)?.toLowerCase() ?? "")).slice(0, 2).map(({ path: filePath, content }) => ({ path: filePath, content: content.slice(0, 500) }));
  const readme = source.files.find((file) => file.path.split("/").at(-1)?.toLowerCase() === "readme.md")?.content?.slice(0, 1000);
  await saveRepoAtlasStep(job, { stage: "ENHANCING_AI", checkpoint: { phase: "ENHANCE", commitSha: checkpoint.commitSha, graph, evidence: { ...(readme ? { readme } : {}), manifests } }, commitSha: checkpoint.commitSha, branchName: job.branch_name, fallbackSnapshot: graph });
}

async function enhance(job: DurableRepoAtlasJob, checkpoint: Checkpoint, apiKey?: string) {
  if (!checkpoint.graph || !checkpoint.commitSha) throw new Error("ARCHITECTURE_CHECKPOINT_MISSING_GRAPH");
  const result = await enhanceArchitecture(checkpoint.graph, checkpoint.evidence ?? { manifests: [] }, { ...(apiKey ? { apiKey } : {}) });
  await completeDurableRepoAtlasStep(job, { graph: result.graph, analysisMode: result.mode, stage: completedArchitectureStage(result.mode) });
}

function retryable(error: unknown) {
  if (error instanceof GeminiApiError) return error.retryable || error.status === 429;
  return Boolean(error && typeof error === "object" && "retryable" in error && error.retryable === true);
}

function retryAfterMs(error: unknown) {
  if (error instanceof GeminiApiError) return error.retryAfterMs;
  return error && typeof error === "object" && "retryAfterMs" in error && typeof error.retryAfterMs === "number" ? error.retryAfterMs : 0;
}

function staticFallback(checkpoint: Checkpoint, error: unknown) {
  const detail = error instanceof GeminiApiError && error.status === 429
    ? "Gemini quota or rate limit was reached; this snapshot contains static analysis only."
    : "Gemini enhancement failed after retries; this snapshot contains static analysis only.";
  return { ...checkpoint.graph!, warnings: [...checkpoint.graph!.warnings, detail] };
}

export async function advanceRepoAtlasJob(jobId: string, access: { workspaceId?: string; userId?: string; publicOnly?: boolean; geminiApiKey?: string }) {
  const { prisma } = await import("../db/prisma.js");
  if (!access.publicOnly && (!access.workspaceId || !access.userId)) return null;
  const where: Prisma.repo_atlas_jobsWhereInput = access.publicOnly
    ? { id: jobId, repository_id: null }
    : { id: jobId, workspace_id: access.workspaceId!, repository_id: { not: null }, repositories: { members: { some: { user_id: access.userId! } } } };
  const current = await prisma.repo_atlas_jobs.findFirst({ where, include: { snapshot: true } });
  if (!current) return null;
  if (access.geminiApiKey && !current.gemini_consent) throw badRequest("A Gemini key can only be used for an AI-enhanced Architecture job.");
  if (["COMPLETED", "FAILED"].includes(current.status)) return { job: jobView(current), snapshot: current.snapshot };
  if (current.next_retry_at && current.next_retry_at.getTime() > Date.now()) return { job: jobView(current), snapshot: current.snapshot };

  const job = await claimRepoAtlasStep(jobId, WORKER_ID);
  if (!job) {
    const refreshed = await prisma.repo_atlas_jobs.findFirst({ where, include: { snapshot: true } });
    return refreshed ? { job: jobView(refreshed), snapshot: refreshed.snapshot } : null;
  }

  const checkpoint = checkpointFor(job);
  try {
    if (job.attempt_count >= job.retry_limit && job.stage === "ENHANCING_AI" && checkpoint.graph && job.commit_sha) {
      await completeDurableRepoAtlasStep(job, { graph: staticFallback(checkpoint, new Error("lease expired")), analysisMode: "STATIC_FALLBACK", stage: "AI_FAILED", failed: true, errorMessage: "Architecture processing was interrupted after the retry limit; a static fallback was saved." });
    } else if (!checkpoint.phase) await resolveRepository(job, checkpoint);
    else if (checkpoint.phase === "ANALYZE") await analyzeFiles(job, checkpoint);
    else if (checkpoint.phase === "ENHANCE") await enhance(job, checkpoint, access.geminiApiKey);
    else throw new Error("ARCHITECTURE_CHECKPOINT_INVALID");
  } catch (error) {
    if (job.stage === "ENHANCING_AI" && (job.attempt_count >= job.retry_limit || !retryable(error)) && checkpoint.graph && job.commit_sha) {
      await completeDurableRepoAtlasStep(job, { graph: staticFallback(checkpoint, error), analysisMode: "STATIC_FALLBACK", stage: "AI_FAILED", failed: true, errorMessage: error instanceof Error ? error.message.slice(0, 500) : "AI_ENHANCEMENT_FAILED" });
    } else {
      await failRepoAtlasStep(job, error, retryable(error), retryAfterMs(error));
    }
  }
  const refreshed = await prisma.repo_atlas_jobs.findFirst({ where, include: { snapshot: true } });
  return refreshed ? { job: jobView(refreshed), snapshot: refreshed.snapshot } : null;
}
