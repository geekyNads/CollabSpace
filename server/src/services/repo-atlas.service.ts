import { AppError, notFound, serviceUnavailable, badRequest, forbidden } from "../lib/AppError.js";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { cachedPublicGithub, forgetPublicGithub } from "../cache/publicGithub.js";
import { prisma } from "../db/prisma.js";
import { decryptIntegrationCredentials } from "../lib/integration-crypto.js";
import { advanceRepoAtlasJob } from "./repo-atlas-durable.service.js";
import { activeConnectedJob, activePublicJob, createConnectedJob, createPublicJobUnderLimit, expireStaleConnectedJobs, expireStalePublicJobs, findAccessibleRepository, latestConnectedJob, latestConnectedSnapshot, latestPublicJob, latestPublicSnapshot, recoverExpiredRepoAtlasLease } from "../repositories/repo-atlas.repository.js";

const slug = /^[A-Za-z0-9_.-]{1,100}$/;
const branchRe = /^[A-Za-z0-9_./-]{1,200}$/;
const isUniqueConflict = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002");
const jobView = (job: { id: string; status: string; stage: string; error_message: string | null; commit_sha: string | null; created_at: Date; finished_at: Date | null; processing_mode?: string; gemini_consent?: boolean; next_retry_at?: Date | null }) => ({ id: job.id, status: job.status, stage: job.stage, error_message: job.error_message, commit_sha: job.commit_sha, created_at: job.created_at, finished_at: job.finished_at, ...(job.processing_mode ? { processing_mode: job.processing_mode } : {}), ...(typeof job.gemini_consent === "boolean" ? { gemini_consent: job.gemini_consent } : {}), ...(job.next_retry_at ? { next_retry_at: job.next_retry_at } : {}) });
const snapshotView = (snapshot: { id: string; owner_login: string; repository_name: string; branch_name: string | null; commit_sha: string; graph: unknown; analysis_mode: string; created_at: Date } | null) => snapshot ? ({ id: snapshot.id, owner_login: snapshot.owner_login, repository_name: snapshot.repository_name, branch_name: snapshot.branch_name, commit_sha: snapshot.commit_sha, graph: snapshot.graph, analysis_mode: snapshot.analysis_mode, created_at: snapshot.created_at }) : null;

function assertPublicRepositoryName(owner: string, name: string) {
  if (!slug.test(owner) || !slug.test(name) || owner === "." || owner === ".." || name === "." || name === "..") throw badRequest("Enter a valid GitHub owner and repository name.");
}

export function normalizeBranchName(branch?: string | null): string | null {
  if (!branch) return null;
  const trimmed = branch.trim();
  if (!trimmed) return null;
  if (!branchRe.test(trimmed) || trimmed.includes("..") || trimmed.startsWith("/") || trimmed.endsWith("/")) {
    throw badRequest("Enter a valid Git branch name.");
  }
  return trimmed;
}

const durableIdempotencyKey = (scope: string, key?: string | null) => key ? createHash("sha256").update(`${scope}:${key}`).digest("hex") : null;
type ArchitectureMode = "STATIC" | "AI_ENHANCED";
function requestedMode(mode: unknown, legacyAiDefault: boolean): ArchitectureMode {
  if (mode === undefined) return legacyAiDefault ? "AI_ENHANCED" : "STATIC";
  if (mode !== "STATIC" && mode !== "AI_ENHANCED") throw badRequest("Choose Static or AI-enhanced analysis.");
  return mode;
}
function validatePerRunGeminiKey(value: unknown, mode: ArchitectureMode) {
  if (value === undefined || value === null || value === "") return undefined;
  if (mode !== "AI_ENHANCED" || typeof value !== "string" || value.trim().length < 20 || value.length > 2048) throw badRequest("Enter a valid Gemini API key for AI-enhanced analysis.");
  return value.trim();
}

export async function getConnectedArchitecture(workspaceId: string, userId: string, repositoryId: string) {
  const repository = await findAccessibleRepository(workspaceId, userId, repositoryId);
  if (!repository) throw notFound("Repository not found or you have not joined it.");
  await expireStaleConnectedJobs(repositoryId);
  const [snapshot, initialJob] = await Promise.all([latestConnectedSnapshot(repositoryId), latestConnectedJob(repositoryId)]);
  if (initialJob?.processing_mode === "POSTGRES") await recoverExpiredRepoAtlasLease(initialJob.id);
  const job = initialJob?.processing_mode === "POSTGRES" ? await latestConnectedJob(repositoryId) : initialJob;
  return { repository: { id: repository.id, fullName: repository.full_name, defaultBranch: repository.default_branch, visibility: repository.visibility }, snapshot: snapshotView(snapshot), job: job ? jobView(job) : null };
}

export async function requestConnectedArchitecture(workspaceId: string, userId: string, repositoryId: string, options: { mode?: unknown; allowGemini?: boolean; idempotencyKey?: string | null } = {}) {
  const repository = await findAccessibleRepository(workspaceId, userId, repositoryId);
  if (!repository) throw notFound("Repository not found or you have not joined it.");
  const mode = requestedMode(options.mode, repository.visibility !== "private" || options.allowGemini === true);
  if (mode === "AI_ENHANCED" && repository.visibility === "private" && options.allowGemini !== true) throw forbidden("Confirm that you want to send this private repository’s architecture data to Gemini.");
  if (options.idempotencyKey) {
    const prior = await prisma.repo_atlas_jobs.findUnique({ where: { idempotency_key: durableIdempotencyKey(`${workspaceId}:${userId}`, options.idempotencyKey)! } });
    if (prior) return { job: jobView(prior), reused: true };
  }
  const existing = await activeConnectedJob(repositoryId);
  if (existing) return { job: jobView(existing), reused: true };
  let job;
  try { job = await createConnectedJob({ repositoryId, workspaceId, userId, owner: repository.owner_login, name: repository.name, branch: repository.default_branch, geminiConsent: mode === "AI_ENHANCED", idempotencyKey: durableIdempotencyKey(`${workspaceId}:${userId}`, options.idempotencyKey) }); }
  catch (error) { if (isUniqueConflict(error)) { if (options.idempotencyKey) { const prior = await prisma.repo_atlas_jobs.findUnique({ where: { idempotency_key: durableIdempotencyKey(`${workspaceId}:${userId}`, options.idempotencyKey)! } }); if (prior) return { job: jobView(prior), reused: true }; } const current = await activeConnectedJob(repositoryId); if (current) return { job: jobView(current), reused: true }; } throw error; }
  return { job: jobView(job), reused: false };
}

async function publicRepositoryDefaultBranch(owner: string, name: string) {
  return cachedPublicGithub(`repo:${owner}/${name}`, 300, z.string().min(1), async () => {
    const fallbackToken = process.env.GITHUB_FALLBACK_TOKEN || process.env.GITHUB_TOKEN || null;
    const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, {
      headers: { accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "GitCollab-Architecture", ...(fallbackToken ? { authorization: `Bearer ${fallbackToken}` } : {}) },
      signal: AbortSignal.timeout(8_000),
      redirect: "error",
    }).catch(() => { throw serviceUnavailable("GitHub could not be reached to verify that this repository is public."); });
    if (response.status === 404) throw notFound("Public repository not found on GitHub.");
    if (!response.ok) throw serviceUnavailable(`GitHub repository check failed (${response.status}).`);
    const data = await response.json() as { private?: boolean; default_branch?: string };
    if (data.private || !data.default_branch) throw notFound("Public repository not found on GitHub.");
    return { value: data.default_branch, cacheable: data.private === false };
  });
}

export async function getPublicArchitecture(owner: string, name: string, rawBranch?: string | null) {
  assertPublicRepositoryName(owner, name);
  const defaultBranch = await publicRepositoryDefaultBranch(owner, name);
  const branch = normalizeBranchName(rawBranch) ?? defaultBranch;
  await expireStalePublicJobs(owner, name, branch);
  const [snapshot, branchJob, defaultBranchJob, latestJob] = await Promise.all([
    latestPublicSnapshot(owner, name, branch),
    activePublicJob(owner, name, branch),
    branch === defaultBranch ? activePublicJob(owner, name) : Promise.resolve(null),
    latestPublicJob(owner, name),
  ]);
  const activeJob = branchJob ?? defaultBranchJob;
  const initialJob = activeJob ?? (latestJob && (latestJob.branch_name === branch || latestJob.status === "FAILED") ? latestJob : null);
  if (initialJob?.processing_mode === "POSTGRES" && initialJob.status === "RUNNING") await recoverExpiredRepoAtlasLease(initialJob.id);
  const refreshed = initialJob?.processing_mode === "POSTGRES" ? await latestPublicJob(owner, name) : initialJob;
  const job = refreshed && (refreshed.branch_name === branch || refreshed.status === "FAILED") ? refreshed : null;
  return { repository: { owner, name, fullName: `${owner}/${name}`, defaultBranch, branch }, snapshot: snapshotView(snapshot), job: job ? jobView(job) : null };
}

export async function requestPublicArchitecture(userId: string | null, owner: string, name: string, rateLimitKey = userId ?? "anonymous", rawBranch?: string | null, requestKey?: string | null, options: { mode?: unknown } = {}) {
  assertPublicRepositoryName(owner, name);
  const branch = normalizeBranchName(rawBranch);
  const mode = requestedMode(options.mode, true);
  let result;
  try { result = await createPublicJobUnderLimit({ userId, rateLimitKey, owner, name, branch, geminiConsent: mode === "AI_ENHANCED", idempotencyKey: durableIdempotencyKey(rateLimitKey, requestKey), since: new Date(Date.now() - 60 * 60 * 1000), limit: 5 }); }
  catch (error) { if (isUniqueConflict(error)) { const current = await activePublicJob(owner, name, branch); if (current) return { job: jobView(current), reused: true }; } throw error; }
  if (result.rateLimited) throw new AppError("Public repository map limit reached. Try again in an hour.", 429);
  if (!result.job) throw serviceUnavailable("Could not create the architecture analysis job.");
  if (result.reused) return { job: jobView(result.job), reused: true };
  const job = result.job;
  await forgetPublicGithub(`repo:${owner}/${name}`);
  return { job: jobView(job), reused: false };
}

export function matchIssueToSnapshot(
  issue: { title: string; body: string | null; labels: Array<{ name: string }> },
  graph: unknown,
) {
  if (!graph || typeof graph !== "object" || Array.isArray(graph)) return [];
  const nodes = (graph as { nodes?: Array<{ id: string; label: string; description?: string; filePaths?: string[] }> }).nodes;
  if (!Array.isArray(nodes) || !nodes.length) return [];

  const text = `${issue.title} ${issue.body ?? ""} ${issue.labels.map((l) => l.name).join(" ")}`.toLowerCase();
  const terms = [...new Set(text.split(/[^a-z0-9_./-]+/).filter((t) => t.length >= 3))];
  if (!terms.length) return [];

  return nodes
    .map((node) => {
      const labelLower = (node.label || "").toLowerCase();
      const paths = Array.isArray(node.filePaths) ? node.filePaths : [];
      const matchedTerms = terms.filter(
        (term) => labelLower.includes(term) || paths.some((p) => p.toLowerCase().includes(term)),
      );
      const relevantFiles = paths.filter((p) =>
        terms.some((term) => p.toLowerCase().includes(term)),
      );
      return {
        moduleId: node.id,
        label: node.label,
        description: node.description ?? "",
        matchedTerms: matchedTerms.slice(0, 6),
        relevantFiles: (relevantFiles.length ? relevantFiles : paths).slice(0, 6),
        score: matchedTerms.length,
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

const publicIssueSchema = z.object({
  repository: z.object({ fullName: z.string().nullable(), htmlUrl: z.string().nullable(), description: z.string().nullable(), language: z.string().nullable(), defaultBranch: z.string().nullable() }),
  issue: z.object({
    number: z.number(),
    title: z.string(),
    body: z.string().nullable(),
    state: z.string(),
    htmlUrl: z.string(),
    labels: z.array(z.object({ name: z.string(), color: z.string().nullable() })),
    author: z.object({ login: z.string(), avatarUrl: z.string().nullable() }).nullable(),
    commentsCount: z.number(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
});

// Holds only what the response needs, and nothing that depends on the caller's spelling of owner/name.
async function fetchPublicIssue(owner: string, name: string, issueNumber: number): Promise<{ value: z.infer<typeof publicIssueSchema>; cacheable: boolean }> {
  const fallbackToken = process.env.GITHUB_FALLBACK_TOKEN || process.env.GITHUB_TOKEN || null;
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "GitCollab-Context",
    ...(fallbackToken ? { authorization: `Bearer ${fallbackToken}` } : {}),
  };

  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const [repoRes, issueRes] = await Promise.all([
    fetch(base, { headers, signal: AbortSignal.timeout(8_000) }),
    fetch(`${base}/issues/${issueNumber}`, { headers, signal: AbortSignal.timeout(8_000) }),
  ]);

  if (repoRes.status === 404 || issueRes.status === 404) {
    throw notFound("Public repository or issue not found on GitHub.");
  }
  if (!repoRes.ok || !issueRes.ok) {
    throw serviceUnavailable(`GitHub request failed (${!repoRes.ok ? repoRes.status : issueRes.status}).`);
  }

  const repoData = (await repoRes.json()) as {
    private?: boolean;
    full_name?: string;
    html_url?: string;
    description?: string | null;
    language?: string | null;
    default_branch?: string;
  };
  if (repoData.private) {
    throw notFound("Public repository or issue not found on GitHub.");
  }

  const issueData = (await issueRes.json()) as {
    number: number;
    title: string;
    body: string | null;
    state: string;
    html_url: string;
    repository_url?: string;
    labels?: Array<{ name: string; color?: string }>;
    user?: { login: string; avatar_url?: string };
    created_at: string;
    updated_at: string;
    comments?: number;
  };

  return {
    value: {
      repository: {
        fullName: repoData.full_name ?? null,
        htmlUrl: repoData.html_url ?? null,
        description: repoData.description ?? null,
        language: repoData.language ?? null,
        defaultBranch: repoData.default_branch ?? null,
      },
      issue: {
        number: issueData.number,
        title: issueData.title,
        body: issueData.body ?? null,
        state: issueData.state,
        htmlUrl: issueData.html_url,
        labels: (issueData.labels ?? []).map((l) => ({ name: l.name, color: l.color ?? null })),
        author: issueData.user ? { login: issueData.user.login, avatarUrl: issueData.user.avatar_url ?? null } : null,
        commentsCount: issueData.comments ?? 0,
        createdAt: issueData.created_at,
        updatedAt: issueData.updated_at,
      },
    },
    // Cache an issue only when it belongs to the requested repository
    cacheable: repoData.private === false && issueData.repository_url?.toLowerCase() === `https://api.github.com/repos/${repoData.full_name}`.toLowerCase(),
  };
}

export async function getPublicIssueContext(owner: string, name: string, issueNumber: number) {
  assertPublicRepositoryName(owner, name);
  if (!Number.isSafeInteger(issueNumber) || issueNumber < 1) {
    throw badRequest("Issue number must be a positive integer.");
  }

  const { repository, issue } = await cachedPublicGithub(`issue:${owner}/${name}:${issueNumber}`, 60, publicIssueSchema, () => fetchPublicIssue(owner, name, issueNumber));
  const snapshot = await latestPublicSnapshot(owner, name);
  const suggestedModules = snapshot ? matchIssueToSnapshot(issue, snapshot.graph) : [];

  return {
    repository: {
      owner,
      name,
      fullName: repository.fullName ?? `${owner}/${name}`,
      htmlUrl: repository.htmlUrl ?? `https://github.com/${owner}/${name}`,
      description: repository.description,
      language: repository.language,
      defaultBranch: repository.defaultBranch,
    },
    issue,
    architecture: {
      hasSnapshot: Boolean(snapshot),
      commitSha: snapshot?.commit_sha ?? null,
      overview: snapshot?.graph && typeof snapshot.graph === "object" && "overview" in snapshot.graph
        ? String((snapshot.graph as { overview?: unknown }).overview ?? "")
        : null,
      suggestedModules,
    },
  };
}

export async function getRepoAtlasJob(workspaceId: string, userId: string, jobId: string) {
  const job = await import("../db/prisma.js").then(({ prisma }) => prisma.repo_atlas_jobs.findFirst({ where: { id: jobId, workspace_id: workspaceId, repository_id: { not: null }, repositories: { members: { some: { user_id: userId } } } }, include: { snapshot: true } }));
  if (!job) throw notFound("Architecture analysis job not found.");
  if (job.processing_mode === "POSTGRES") await recoverExpiredRepoAtlasLease(job.id);
  const refreshed = job.processing_mode === "POSTGRES" ? await import("../db/prisma.js").then(({ prisma }) => prisma.repo_atlas_jobs.findUnique({ where: { id: jobId }, include: { snapshot: true } })) : job;
  return refreshed ? { job: jobView(refreshed), snapshot: snapshotView(refreshed.snapshot) } : { job: jobView(job), snapshot: snapshotView(job.snapshot) };
}

export async function advanceConnectedArchitecture(workspaceId: string, userId: string, jobId: string, geminiApiKey?: unknown) {
  const key = validatePerRunGeminiKey(geminiApiKey, "AI_ENHANCED");
  const result = await advanceRepoAtlasJob(jobId, { workspaceId, userId, ...(key ? { geminiApiKey: key } : {}) });
  if (!result) throw notFound("Architecture analysis job not found.");
  return result;
}

export async function advancePublicArchitecture(jobId: string, geminiApiKey?: unknown) {
  const key = validatePerRunGeminiKey(geminiApiKey, "AI_ENHANCED");
  const result = await advanceRepoAtlasJob(jobId, { publicOnly: true, ...(key ? { geminiApiKey: key } : {}) });
  if (!result) throw notFound("Public Architecture analysis job not found.");
  return result;
}

const textSourcePath = /\.(md|txt|json|ya?ml|toml|xml|html?|css|scss|sass|less|js|jsx|ts|tsx|mjs|cjs|py|go|rs|java|kt|php|rb|cs|vue|svelte|sh|ps1|sql|prisma|graphql|gql)$/i;
export const blockedPath = (path: string) => path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => part === ".." || part === ".") || !textSourcePath.test(path) || /(^|\/)(\.env($|\.)|.*\.(pem|key|p12|pfx|crt|cer|der)$|id_rsa|id_ed25519|(credentials?|secrets?)(\.(json|ya?ml|toml|ini|xml|txt))?)(\/|$)/i.test(path) || /(^|\/)(node_modules|vendor|dist|build|coverage|\.git|generated)(\/|$)/i.test(path);

export async function exportRepositoryContext(workspaceId: string, userId: string, repositoryId: string, requestedPaths: unknown) {
  if (!Array.isArray(requestedPaths) || requestedPaths.length < 1 || requestedPaths.length > 30 || requestedPaths.some((path) => typeof path !== "string" || path.length > 500 || blockedPath(path))) {
    throw badRequest("Choose 1 to 30 safe repository source paths. Secret, generated, and dependency paths are excluded.");
  }
  const repository = await prisma.github_repositories.findFirst({ where: { id: repositoryId, workspace_id: workspaceId, members: { some: { user_id: userId } } }, select: { id: true, owner_login: true, name: true, visibility: true, default_branch: true, connected_by: true } });
  if (!repository) throw notFound("Repository not found or you have not joined it.");
  // Private source exports must use the requesting user's GitHub credential.
  // Never proxy the maintainer's token to a community member.
  const account = await prisma.github_accounts.findFirst({ where: { user_id: userId }, select: { access_token_encrypted: true } });
  if (repository.visibility === "private" && !account) throw forbidden("Connect a GitHub account with access to this private repository before exporting source context.");
  const token = account ? decryptIntegrationCredentials<{ accessToken: string }>(account.access_token_encrypted).accessToken : undefined;
  const snapshot = await latestConnectedSnapshot(repositoryId);
  const ref = snapshot?.commit_sha ?? repository.default_branch ?? "HEAD";
  const paths = [...new Set(requestedPaths as string[])];
  const files: Array<{ path: string; content: string }> = [];
  let totalBytes = 0;
  for (const path of paths) {
    const url = `https://api.github.com/repos/${encodeURIComponent(repository.owner_login)}/${encodeURIComponent(repository.name)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`;
    const response = await fetch(url, { headers: { accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "CollabSpace-RepoAtlas", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    if (!response.ok) throw serviceUnavailable(`GitHub could not read ${path} (HTTP ${response.status}).`);
    const file = await response.json() as { type?: string; encoding?: string; size?: number; content?: string };
    if (file.type !== "file" || file.encoding !== "base64" || !file.content || (file.size ?? 0) > 32_000) continue;
    const content = Buffer.from(file.content.replace(/\s/g, ""), "base64");
    if (content.includes(0)) continue;
    totalBytes += content.byteLength;
    if (totalBytes > 512_000) throw badRequest("Context export is limited to 512 KB. Remove some files and try again.");
    files.push({ path, content: content.toString("utf8") });
  }
  return { repository: `${repository.owner_login}/${repository.name}`, commit: ref, files, totalBytes, limits: { files: 30, fileBytes: 32_000, totalBytes: 512_000 } };
}

async function issueForMember(workspaceId: string, userId: string, repositoryId: string, number: number) {
  const issue = await prisma.github_issues.findFirst({ where: { number, repository_id: repositoryId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } }, select: { id: true } });
  if (!issue) throw notFound("Repository task not found or you have not joined its repository.");
  return issue;
}

export async function getTaskCodeLinks(workspaceId: string, userId: string, repositoryId: string, number: number) {
  const issue = await issueForMember(workspaceId, userId, repositoryId, number);
  return prisma.repo_atlas_task_links.findMany({ where: { issue_id: issue.id }, orderBy: { created_at: "asc" } });
}

export async function setTaskCodeLinks(workspaceId: string, userId: string, repositoryId: string, number: number, links: unknown) {
  const issue = await issueForMember(workspaceId, userId, repositoryId, number);
  if (!Array.isArray(links) || links.length > 30 || links.some((item) => !item || typeof item !== "object" || typeof item.moduleId !== "string" || typeof item.filePath !== "string" || item.filePath.length > 500 || blockedPath(item.filePath))) throw badRequest("Provide at most 30 safe code links.");
  const safeLinks = [...new Map((links as Array<{ moduleId: string; filePath: string }>).map((item) => [item.filePath, item])).values()];
  await prisma.$transaction(async (tx) => {
    await tx.repo_atlas_task_links.deleteMany({ where: { issue_id: issue.id } });
    if (safeLinks.length) await tx.repo_atlas_task_links.createMany({ data: safeLinks.map((item) => ({ issue_id: issue.id, created_by: userId, module_id: item.moduleId.slice(0, 255), file_path: item.filePath })) });
  });
  return getTaskCodeLinks(workspaceId, userId, repositoryId, number);
}

