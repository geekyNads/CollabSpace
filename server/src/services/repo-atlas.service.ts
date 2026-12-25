import { AppError, notFound, serviceUnavailable, badRequest, forbidden } from "../lib/AppError.js";
import { prisma } from "../db/prisma.js";
import { decryptIntegrationCredentials } from "../lib/integration-crypto.js";
import { getRepoAtlasQueue } from "../queues/repo-atlas.queue.js";
import { activeConnectedJob, activePublicJob, createConnectedJob, createPublicJobUnderLimit, findAccessibleRepository, latestConnectedJob, latestConnectedSnapshot, latestPublicJob, latestPublicSnapshot, requestConnectedJobRerun, snapshotForCommit } from "../repositories/repo-atlas.repository.js";

const slug = /^[A-Za-z0-9_.-]{1,100}$/;
const branchRe = /^[A-Za-z0-9_./-]{1,200}$/;
const isUniqueConflict = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002");
const jobView = (job: { id: string; status: string; stage: string; error_message: string | null; commit_sha: string | null; created_at: Date; finished_at: Date | null }) => ({ id: job.id, status: job.status, stage: job.stage, error_message: job.error_message, commit_sha: job.commit_sha, created_at: job.created_at, finished_at: job.finished_at });
const snapshotView = (snapshot: { id: string; owner_login: string; repository_name: string; commit_sha: string; graph: unknown; analysis_mode: string; created_at: Date } | null) => snapshot ? ({ id: snapshot.id, owner_login: snapshot.owner_login, repository_name: snapshot.repository_name, commit_sha: snapshot.commit_sha, graph: snapshot.graph, analysis_mode: snapshot.analysis_mode, created_at: snapshot.created_at }) : null;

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

async function enqueue(job: { id: string; owner_login: string; repository_name: string; requested_by: string | null; repository_id: string | null; workspace_id: string | null }, branch?: string | null) {
  const queue = getRepoAtlasQueue();
  if (!queue) throw serviceUnavailable("RepoAtlas requires REDIS_URL and a running RepoAtlas worker.");
  await queue.add("analyze", { jobId: job.id, owner: job.owner_login, name: job.repository_name, branch: branch ?? null, userId: job.requested_by, repositoryId: job.repository_id, workspaceId: job.workspace_id }, { jobId: job.id, attempts: 3, backoff: { type: "exponential", delay: 3000 }, removeOnComplete: { age: 86400, count: 1000 }, removeOnFail: { age: 7 * 86400, count: 1000 } });
}

export async function getConnectedArchitecture(workspaceId: string, userId: string, repositoryId: string) {
  const repository = await findAccessibleRepository(workspaceId, userId, repositoryId);
  if (!repository) throw notFound("Repository not found or you have not joined it.");
  const [snapshot, job] = await Promise.all([latestConnectedSnapshot(repositoryId), latestConnectedJob(repositoryId)]);
  return { repository: { id: repository.id, fullName: repository.full_name, defaultBranch: repository.default_branch }, snapshot: snapshotView(snapshot), job: job ? jobView(job) : null };
}

export async function requestConnectedArchitecture(workspaceId: string, userId: string, repositoryId: string) {
  const repository = await findAccessibleRepository(workspaceId, userId, repositoryId);
  if (!repository) throw notFound("Repository not found or you have not joined it.");
  const existing = await activeConnectedJob(repositoryId);
  if (existing) return { job: jobView(existing), reused: true };
  let job;
  try { job = await createConnectedJob({ repositoryId, workspaceId, userId, owner: repository.owner_login, name: repository.name }); }
  catch (error) { if (isUniqueConflict(error)) { const current = await activeConnectedJob(repositoryId); if (current) return { job: jobView(current), reused: true }; } throw error; }
  try { await enqueue(job); } catch (error) {
    await import("../repositories/repo-atlas.repository.js").then(({ updateJob }) => updateJob(job.id, { status: "FAILED", stage: "QUEUE_UNAVAILABLE", active_key: null, error_message: error instanceof Error ? error.message.slice(0, 500) : "QUEUE_UNAVAILABLE", finished_at: new Date() }));
    throw serviceUnavailable("Architecture map queue is unavailable. Start Redis and the RepoAtlas worker, then retry.");
  }
  return { job: jobView(job), reused: false };
}

async function resolvePublicBranchCommit(owner: string, name: string, branch: string): Promise<{ commitSha: string; defaultBranch: string | null } | null> {
  const fallbackToken = process.env.GITHUB_FALLBACK_TOKEN || process.env.GITHUB_TOKEN || null;
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "GitCollab-Architecture",
    ...(fallbackToken ? { authorization: `Bearer ${fallbackToken}` } : {}),
  };
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const [repoRes, branchRes] = await Promise.all([
    fetch(base, { headers, signal: AbortSignal.timeout(10_000) }),
    fetch(`${base}/branches/${encodeURIComponent(branch)}`, { headers, signal: AbortSignal.timeout(10_000) }),
  ]);
  if (repoRes.status === 404 || branchRes.status === 404) {
    throw notFound("Public repository or branch not found on GitHub.");
  }
  if (!repoRes.ok || !branchRes.ok) return null;
  const repoData = (await repoRes.json()) as { private?: boolean; default_branch?: string };
  if (repoData.private) throw notFound("Public repository or branch not found on GitHub.");
  const branchData = (await branchRes.json()) as { commit?: { sha?: string } };
  if (!branchData.commit?.sha) return null;
  return { commitSha: branchData.commit.sha, defaultBranch: repoData.default_branch ?? null };
}

export async function getPublicArchitecture(owner: string, name: string, rawBranch?: string | null) {
  assertPublicRepositoryName(owner, name);
  const branch = normalizeBranchName(rawBranch);
  if (branch) {
    const [resolved, activeJob, latestJob] = await Promise.all([
      resolvePublicBranchCommit(owner, name, branch),
      activePublicJob(owner, name, branch),
      latestPublicJob(owner, name),
    ]);
    const snapshot = resolved
      ? await snapshotForCommit({ repositoryId: null, owner, name, commitSha: resolved.commitSha })
      : null;
    const job = activeJob ?? (latestJob && (!resolved || latestJob.commit_sha === resolved.commitSha || latestJob.status === "FAILED") ? latestJob : null);
    return {
      repository: { owner, name, fullName: `${owner}/${name}`, defaultBranch: resolved?.defaultBranch ?? branch, branch },
      snapshot: snapshotView(snapshot),
      job: job ? jobView(job) : null,
    };
  }
  const [snapshot, job] = await Promise.all([latestPublicSnapshot(owner, name), latestPublicJob(owner, name)]);
  return { repository: { owner, name, fullName: `${owner}/${name}`, defaultBranch: null }, snapshot: snapshotView(snapshot), job: job ? jobView(job) : null };
}

export async function requestPublicArchitecture(userId: string | null, owner: string, name: string, rateLimitKey = userId ?? "anonymous", rawBranch?: string | null) {
  assertPublicRepositoryName(owner, name);
  const branch = normalizeBranchName(rawBranch);
  let result;
  try { result = await createPublicJobUnderLimit({ userId, rateLimitKey, owner, name, branch, since: new Date(Date.now() - 60 * 60 * 1000), limit: 5 }); }
  catch (error) { if (isUniqueConflict(error)) { const current = await activePublicJob(owner, name, branch); if (current) return { job: jobView(current), reused: true }; } throw error; }
  if (result.rateLimited) throw new AppError("Public repository map limit reached. Try again in an hour.", 429);
  if (!result.job) throw serviceUnavailable("Could not create the architecture analysis job.");
  if (result.reused) return { job: jobView(result.job), reused: true };
  const job = result.job;
  try { await enqueue(job, branch); } catch (error) {
    await import("../repositories/repo-atlas.repository.js").then(({ updateJob }) => updateJob(job.id, { status: "FAILED", stage: "QUEUE_UNAVAILABLE", active_key: null, error_message: error instanceof Error ? error.message.slice(0, 500) : "QUEUE_UNAVAILABLE", finished_at: new Date() }));
    throw serviceUnavailable("Architecture map queue is unavailable. Start Redis and the RepoAtlas worker, then retry.");
  }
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

export async function getPublicIssueContext(owner: string, name: string, issueNumber: number) {
  assertPublicRepositoryName(owner, name);
  if (!Number.isSafeInteger(issueNumber) || issueNumber < 1) {
    throw badRequest("Issue number must be a positive integer.");
  }

  const fallbackToken = process.env.GITHUB_FALLBACK_TOKEN || process.env.GITHUB_TOKEN || null;
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "GitCollab-Context",
    ...(fallbackToken ? { authorization: `Bearer ${fallbackToken}` } : {}),
  };

  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const [repoRes, issueRes] = await Promise.all([
    fetch(base, { headers }),
    fetch(`${base}/issues/${issueNumber}`, { headers }),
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
    labels?: Array<{ name: string; color?: string }>;
    user?: { login: string; avatar_url?: string };
    created_at: string;
    updated_at: string;
    comments?: number;
  };

  const snapshot = await latestPublicSnapshot(owner, name);
  const labels = (issueData.labels ?? []).map((l) => ({ name: l.name, color: l.color ?? null }));
  const suggestedModules = snapshot
    ? matchIssueToSnapshot({ title: issueData.title, body: issueData.body, labels }, snapshot.graph)
    : [];

  return {
    repository: {
      owner,
      name,
      fullName: repoData.full_name ?? `${owner}/${name}`,
      htmlUrl: repoData.html_url ?? `https://github.com/${owner}/${name}`,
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
      labels,
      author: issueData.user ? { login: issueData.user.login, avatarUrl: issueData.user.avatar_url ?? null } : null,
      commentsCount: issueData.comments ?? 0,
      createdAt: issueData.created_at,
      updatedAt: issueData.updated_at,
    },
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

export async function scheduleRepoAtlasFromPush(repositoryId: string) {
  const repository = await import("../db/prisma.js").then(({ prisma }) => prisma.github_repositories.findUnique({ where: { id: repositoryId }, select: { id: true, workspace_id: true, connected_by: true, owner_login: true, name: true } }));
  if (!repository) return;
  const activeJob = await activeConnectedJob(repository.id);
  if (activeJob) {
    if (activeJob.status === "RUNNING") await requestConnectedJobRerun(activeJob.id);
    return;
  }
  let job;
  try { job = await createConnectedJob({ repositoryId: repository.id, workspaceId: repository.workspace_id, userId: repository.connected_by, owner: repository.owner_login, name: repository.name }); }
  catch (error) { if (isUniqueConflict(error)) return; throw error; }
  try {
    const queue = getRepoAtlasQueue();
    if (!queue) throw serviceUnavailable("RepoAtlas worker queue is unavailable.");
    await queue.add("analyze", { jobId: job.id, owner: job.owner_login, name: job.repository_name, userId: job.requested_by, repositoryId: job.repository_id, workspaceId: job.workspace_id }, { jobId: job.id, delay: 15_000, attempts: 3, backoff: { type: "exponential", delay: 3000 }, removeOnComplete: { age: 86400, count: 1000 }, removeOnFail: { age: 7 * 86400, count: 1000 } });
  } catch (error) {
    await import("../repositories/repo-atlas.repository.js").then(({ updateJob }) => updateJob(job.id, { status: "FAILED", stage: "QUEUE_UNAVAILABLE", active_key: null, error_message: error instanceof Error ? error.message.slice(0, 500) : "QUEUE_UNAVAILABLE", finished_at: new Date() }));
  }
}

export async function getRepoAtlasJob(workspaceId: string, userId: string, jobId: string) {
  const job = await import("../db/prisma.js").then(({ prisma }) => prisma.repo_atlas_jobs.findFirst({ where: { id: jobId, workspace_id: workspaceId, repository_id: { not: null }, repositories: { members: { some: { user_id: userId } } } }, include: { snapshot: true } }));
  if (!job) throw notFound("Architecture analysis job not found.");
  return { job: jobView(job), snapshot: snapshotView(job.snapshot) };
}

const textSourcePath = /\.(md|txt|json|ya?ml|toml|xml|html?|css|scss|sass|less|js|jsx|ts|tsx|mjs|cjs|py|go|rs|java|kt|php|rb|cs|vue|svelte|sh|ps1|sql|prisma|graphql|gql)$/i;
const blockedPath = (path: string) => path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => part === ".." || part === ".") || !textSourcePath.test(path) || /(^|\/)(\.env($|\.)|.*\.(pem|key|p12|pfx|crt|cer|der)$|id_rsa|id_ed25519|credentials?|secrets?)(\/|$)/i.test(path) || /(^|\/)(node_modules|vendor|dist|build|coverage|\.git|generated)(\/|$)/i.test(path);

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

