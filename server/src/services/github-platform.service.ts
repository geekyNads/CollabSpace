import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../db/prisma.js";
import { badRequest, conflict, forbidden, notFound, serviceUnavailable } from "../lib/AppError.js";
import { writeAuditLog } from "./audit.service.js";
import { githubJSON } from "./github-api.service.js";
import { githubClosingIssueNumbers } from "../lib/github-links.js";
import { publishExecutionEvent } from "../realtime/server.js";

type GithubActor = { id?: number | null; login?: string | null; name?: string | null; avatar_url?: string | null; html_url?: string | null };
type GithubRepository = { id: number; name: string; full_name: string; owner: GithubActor; description: string | null; default_branch: string | null; visibility?: string; private: boolean; html_url: string; permissions?: { push?: boolean; admin?: boolean; maintain?: boolean } };
type GithubIssue = { id: number; number: number; title: string; body: string | null; user: GithubActor; assignees: GithubActor[]; labels: Array<{ name: string; color?: string; description?: string | null }>; milestone?: { title: string } | null; state: "open" | "closed"; created_at: string; updated_at: string; closed_at: string | null; html_url: string; pull_request?: unknown };
type GithubPullRequest = GithubIssue & { head: { ref: string }; base: { ref: string }; draft: boolean; merged: boolean; merged_at: string | null; requested_reviewers: GithubActor[]; commits: number; additions: number; deletions: number };
type GithubIssueComment = { id: number; body: string; user: GithubActor; html_url: string; created_at: string; updated_at: string };

const apiRepositoryPath = (repository: { owner_login: string; name: string }) => `/repos/${encodeURIComponent(repository.owner_login)}/${encodeURIComponent(repository.name)}`;
const parseDate = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value)) ? new Date(value) : new Date();
const inviteCodeHash = (code: string) => createHash("sha256").update(code).digest("hex");

async function createNotification(userId: string, type: string, title: string, body: string | null, href: string | null, metadata: Record<string, unknown> = {}) {
  return prisma.github_notifications.create({ data: { user_id: userId, type, title, body, href, metadata: metadata as never } });
}

function createInviteCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(12);
  return `CS-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
}

async function upsertContributor(actor: GithubActor | null | undefined) {
  if (!actor?.id || !actor.login || !actor.html_url) return null;
  const githubId = BigInt(actor.id);
  const registered = await prisma.users.findUnique({ where: { github_user_id: githubId }, select: { id: true } });
  return prisma.github_contributors.upsert({
    where: { github_user_id: githubId },
    create: { github_user_id: githubId, login: actor.login, display_name: actor.name ?? null, avatar_url: actor.avatar_url ?? null, profile_url: actor.html_url, user_id: registered?.id ?? null },
    update: { login: actor.login, display_name: actor.name ?? null, avatar_url: actor.avatar_url ?? null, profile_url: actor.html_url, ...(registered ? { user_id: registered.id } : {}), last_seen_at: new Date() },
    select: { id: true, github_user_id: true, login: true, display_name: true, avatar_url: true, profile_url: true, user_id: true },
  });
}

async function mapIssue(repositoryId: string, issue: GithubIssue) {
  const author = await upsertContributor(issue.user);
  const assignees = (issue.assignees ?? []).map((item) => ({ id: item.id ?? null, login: item.login ?? "", avatarUrl: item.avatar_url ?? null, profileUrl: item.html_url ?? null }));
  const labels = (issue.labels ?? []).map((item) => ({ name: item.name, color: item.color ?? null, description: item.description ?? null }));
  return prisma.github_issues.upsert({
    where: { repository_id_github_id: { repository_id: repositoryId, github_id: BigInt(issue.id) } },
    create: { repository_id: repositoryId, github_id: BigInt(issue.id), number: issue.number, title: issue.title, body: issue.body, author_contributor_id: author?.id ?? null, author_login: issue.user?.login ?? null, author_avatar_url: issue.user?.avatar_url ?? null, author_profile_url: issue.user?.html_url ?? null, assignees, labels, milestone_title: issue.milestone?.title ?? null, state: issue.state, created_at: parseDate(issue.created_at), updated_at: parseDate(issue.updated_at), closed_at: issue.closed_at ? parseDate(issue.closed_at) : null, html_url: issue.html_url },
    update: { title: issue.title, body: issue.body, author_contributor_id: author?.id ?? null, author_login: issue.user?.login ?? null, author_avatar_url: issue.user?.avatar_url ?? null, author_profile_url: issue.user?.html_url ?? null, assignees, labels, milestone_title: issue.milestone?.title ?? null, state: issue.state, updated_at: parseDate(issue.updated_at), closed_at: issue.closed_at ? parseDate(issue.closed_at) : null, html_url: issue.html_url },
  });
}

async function mapIssueComment(issueId: string, comment: GithubIssueComment) {
  const author = await upsertContributor(comment.user);
  return prisma.github_issue_comments.upsert({
    where: { github_id: BigInt(comment.id) },
    create: {
      issue_id: issueId,
      github_id: BigInt(comment.id),
      author_contributor_id: author?.id ?? null,
      author_login: comment.user?.login ?? null,
      author_avatar_url: comment.user?.avatar_url ?? null,
      body: comment.body,
      html_url: comment.html_url,
      created_at: parseDate(comment.created_at),
      updated_at: parseDate(comment.updated_at),
    },
    update: {
      author_contributor_id: author?.id ?? null,
      author_login: comment.user?.login ?? null,
      author_avatar_url: comment.user?.avatar_url ?? null,
      body: comment.body,
      html_url: comment.html_url,
      updated_at: parseDate(comment.updated_at),
    },
  });
}

async function mapPullRequest(repositoryId: string, pull: GithubPullRequest) {
  const author = await upsertContributor(pull.user);
  const reviewers = (pull.requested_reviewers ?? []).map((item) => ({ id: item.id ?? null, login: item.login ?? "", avatarUrl: item.avatar_url ?? null, profileUrl: item.html_url ?? null }));
  const linkedIssues = githubClosingIssueNumbers(pull.title, pull.body);
  const mergeStatus = pull.merged ? "MERGED" : pull.state === "closed" ? "CLOSED" : pull.draft ? "DRAFT" : "OPEN";
  return prisma.github_pull_requests.upsert({
    where: { repository_id_github_id: { repository_id: repositoryId, github_id: BigInt(pull.id) } },
    create: { repository_id: repositoryId, github_id: BigInt(pull.id), number: pull.number, title: pull.title, body: pull.body, author_contributor_id: author?.id ?? null, author_login: pull.user?.login ?? null, author_avatar_url: pull.user?.avatar_url ?? null, author_profile_url: pull.user?.html_url ?? null, head_branch: pull.head.ref, base_branch: pull.base.ref, is_draft: pull.draft, state: pull.state, is_merged: pull.merged, merge_status: mergeStatus, requested_reviewers: reviewers, linked_issues: linkedIssues, commits_count: pull.commits ?? 0, additions: pull.additions ?? 0, deletions: pull.deletions ?? 0, created_at: parseDate(pull.created_at), updated_at: parseDate(pull.updated_at), merged_at: pull.merged_at ? parseDate(pull.merged_at) : null, closed_at: pull.closed_at ? parseDate(pull.closed_at) : null, html_url: pull.html_url },
    update: { title: pull.title, body: pull.body, author_contributor_id: author?.id ?? null, author_login: pull.user?.login ?? null, author_avatar_url: pull.user?.avatar_url ?? null, author_profile_url: pull.user?.html_url ?? null, head_branch: pull.head.ref, base_branch: pull.base.ref, is_draft: pull.draft, state: pull.state, is_merged: pull.merged, merge_status: mergeStatus, requested_reviewers: reviewers, linked_issues: linkedIssues, commits_count: pull.commits ?? 0, additions: pull.additions ?? 0, deletions: pull.deletions ?? 0, updated_at: parseDate(pull.updated_at), merged_at: pull.merged_at ? parseDate(pull.merged_at) : null, closed_at: pull.closed_at ? parseDate(pull.closed_at) : null, html_url: pull.html_url },
  });
}

async function fetchPages<T>(userId: string, path: string, maxPages = 5) {
  const results: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const separator = path.includes("?") ? "&" : "?";
    const items = await githubJSON<T[]>(userId, `${path}${separator}per_page=100&page=${page}`);
    results.push(...items);
    if (items.length < 100) break;
  }
  return results;
}

export async function listAvailableRepositories(userId: string, query = "") {
  const repositories = await fetchPages<GithubRepository>(userId, "/user/repos?visibility=public&affiliation=owner,collaborator,organization_member&sort=updated", 3);
  const normalizedQuery = query.trim().toLowerCase();
  return repositories
    .filter((repo) => !repo.private && (!normalizedQuery || repo.full_name.toLowerCase().includes(normalizedQuery) || (repo.description ?? "").toLowerCase().includes(normalizedQuery)))
    .map((repo) => ({ githubId: String(repo.id), name: repo.name, fullName: repo.full_name, owner: repo.owner.login ?? "", description: repo.description, defaultBranch: repo.default_branch, visibility: repo.visibility ?? "public", htmlUrl: repo.html_url, canPush: Boolean(repo.permissions?.push || repo.permissions?.admin || repo.permissions?.maintain) }));
}

export async function connectRepository(userId: string, workspaceId: string, githubId: string) {
  if (!/^\d{1,20}$/.test(githubId)) throw badRequest("Choose a valid repository from your GitHub account.");
  const selected = (await listAvailableRepositories(userId)).find((repo) => repo.githubId === githubId);
  if (!selected) throw forbidden("This repository is not available to the connected GitHub account.");
  const connected = await prisma.github_repositories.upsert({
    where: { workspace_id_github_id: { workspace_id: workspaceId, github_id: BigInt(githubId) } },
    create: { workspace_id: workspaceId, connected_by: userId, github_id: BigInt(githubId), owner_login: selected.owner, name: selected.name, full_name: selected.fullName, description: selected.description, default_branch: selected.defaultBranch, visibility: selected.visibility, html_url: selected.htmlUrl, sync_state: "PENDING" },
    update: { owner_login: selected.owner, name: selected.name, full_name: selected.fullName, description: selected.description, default_branch: selected.defaultBranch, visibility: selected.visibility, html_url: selected.htmlUrl, sync_state: "PENDING", last_sync_error: null },
  });
  await prisma.github_repository_members.upsert({
    where: { repository_id_user_id: { repository_id: connected.id, user_id: userId } },
    create: { repository_id: connected.id, user_id: userId, role: "MAINTAINER" },
    update: { role: "MAINTAINER" },
  });
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_REPOSITORY_CONNECTED", targetType: "GITHUB_REPOSITORY", targetId: connected.id, metadata: { repository: connected.full_name, githubId } });
  const sync = await syncGithubRepository(userId, workspaceId, connected.id).catch(async (error) => {
    await prisma.github_repositories.update({ where: { id: connected.id }, data: { sync_state: "ERROR", last_sync_error: "INITIAL_SYNC_FAILED" } });
    return { error: error instanceof Error ? error.message : "Initial sync failed" };
  });
  
const repository = await prisma.github_repositories.findUnique({
  where: { id: connected.id },
});

return {
  repository: repository
    ? {
        ...repository,
        github_id: String(repository.github_id),
      }
    : null,
  sync,
};

}

export async function listConnectedRepositories(workspaceId: string, userId: string) {
  return prisma.github_repositories.findMany({
    where: { workspace_id: workspaceId, members: { some: { user_id: userId } } },
    orderBy: { created_at: "desc" },
    select: { id: true, github_id: true, owner_login: true, name: true, full_name: true, description: true, default_branch: true, visibility: true, html_url: true, sync_state: true, last_synced_at: true, last_sync_error: true, created_at: true, members: { where: { user_id: userId }, select: { role: true, can_create_issues: true, can_manage_settings: true } } },
  }).then((items) => items.map(({ members, ...item }) => ({ ...item, github_id: String(item.github_id), role: members[0]?.role ?? "CONTRIBUTOR", can_create_issues: members[0]?.can_create_issues ?? false, can_manage_settings: members[0]?.can_manage_settings ?? false })));
}

export async function createRepositoryInviteCode(userId: string, workspaceId: string, repositoryId: string, options: { expiresInDays: number; maxUses: number }) {
  const repository = await accessibleRepository(workspaceId, userId, repositoryId, true);
  const expiresAt = new Date(Date.now() + options.expiresInDays * 24 * 60 * 60 * 1000);
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = createInviteCode();
    try {
      await prisma.github_repository_invite_codes.create({
        data: { repository_id: repository.id, created_by: userId, code_hash: inviteCodeHash(code), expires_at: expiresAt, max_uses: options.maxUses },
      });
      await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_REPOSITORY_INVITE_CREATED", targetType: "GITHUB_REPOSITORY", targetId: repository.id, metadata: { repository: repository.full_name, expiresAt: expiresAt.toISOString() } });
      return { code, expiresAt, maxUses: options.maxUses, repository: { id: repository.id, fullName: repository.full_name } };
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  throw serviceUnavailable("Could not generate a contributor code. Try again.");
}

export async function joinRepositoryByCode(userId: string, code: string) {
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const invitation = await tx.github_repository_invite_codes.findFirst({
      where: { code_hash: inviteCodeHash(code), revoked_at: null, OR: [{ expires_at: null }, { expires_at: { gt: now } }] },
      include: { repositories: { select: { id: true, workspace_id: true, full_name: true, html_url: true } } },
    });
    if (!invitation) throw badRequest("This contributor code is invalid, expired, or no longer active.");
    if (invitation.uses >= invitation.max_uses) throw badRequest("This contributor code has reached its use limit.");
    const claimed = await tx.github_repository_invite_codes.updateMany({
      where: { id: invitation.id, revoked_at: null, uses: invitation.uses },
      data: { uses: { increment: 1 } },
    });
    if (claimed.count !== 1) throw badRequest("This contributor code has reached its use limit.");
    await tx.workspace_members.upsert({
      where: { user_id_workspace_id: { user_id: userId, workspace_id: invitation.repositories.workspace_id } },
      create: { user_id: userId, workspace_id: invitation.repositories.workspace_id, role: "MEMBER" },
      update: {},
    });
    const membership = await tx.github_repository_members.upsert({
      where: { repository_id_user_id: { repository_id: invitation.repository_id, user_id: userId } },
      create: { repository_id: invitation.repository_id, user_id: userId, role: "CONTRIBUTOR" },
      update: {},
      select: { role: true },
    });
    return { workspaceId: invitation.repositories.workspace_id, repository: { id: invitation.repositories.id, fullName: invitation.repositories.full_name, htmlUrl: invitation.repositories.html_url }, role: membership.role };
  });
  await writeAuditLog({ actorId: userId, workspaceId: result.workspaceId, action: "GITHUB_REPOSITORY_JOINED", targetType: "GITHUB_REPOSITORY", targetId: result.repository.id, metadata: { repository: result.repository.fullName, role: result.role } });
  return result;
}

export async function listRepositoryMembers(userId: string, workspaceId: string, repositoryId: string) {
  await accessibleRepository(workspaceId, userId, repositoryId, true);
  return prisma.github_repository_members.findMany({
    where: { repository_id: repositoryId },
    include: { users: { select: { id: true, name: true, email: true, github_username: true, github_avatar_url: true, github_profile_url: true } } },
    orderBy: [{ role: "asc" }, { joined_at: "desc" }],
  });
}

export async function listRepositoryInviteCodes(userId: string, workspaceId: string, repositoryId: string) {
  await accessibleRepository(workspaceId, userId, repositoryId, true);
  return prisma.github_repository_invite_codes.findMany({
    where: { repository_id: repositoryId },
    select: { id: true, expires_at: true, max_uses: true, uses: true, revoked_at: true, created_at: true, creator: { select: { name: true, github_username: true } } },
    orderBy: { created_at: "desc" },
    take: 30,
  });
}

export async function revokeRepositoryInviteCode(userId: string, workspaceId: string, repositoryId: string, codeId: string) {
  const repository = await accessibleRepository(workspaceId, userId, repositoryId, true);
  const result = await prisma.github_repository_invite_codes.updateMany({ where: { id: codeId, repository_id: repository.id, revoked_at: null }, data: { revoked_at: new Date() } });
  if (!result.count) throw notFound("Active contributor code not found.");
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_REPOSITORY_INVITE_REVOKED", targetType: "GITHUB_REPOSITORY", targetId: repository.id, metadata: { codeId } });
}

export async function updateRepositoryMember(userId: string, workspaceId: string, repositoryId: string, memberUserId: string, input: { canCreateIssues?: boolean; canManageSettings?: boolean }) {
  const repository = await accessibleRepository(workspaceId, userId, repositoryId, true);
  const target = await prisma.github_repository_members.findUnique({ where: { repository_id_user_id: { repository_id: repository.id, user_id: memberUserId } } });
  if (!target) throw notFound("Repository member not found.");
  if (target.role === "MAINTAINER") throw badRequest("Maintainer permissions cannot be changed here.");
  const member = await prisma.github_repository_members.update({
    where: { repository_id_user_id: { repository_id: repository.id, user_id: memberUserId } },
    data: { ...(input.canCreateIssues === undefined ? {} : { can_create_issues: input.canCreateIssues }), ...(input.canManageSettings === undefined ? {} : { can_manage_settings: input.canManageSettings }) },
    include: { users: { select: { id: true, name: true, email: true, github_username: true, github_avatar_url: true, github_profile_url: true } } },
  });
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_REPOSITORY_MEMBER_UPDATED", targetType: "GITHUB_REPOSITORY", targetId: repository.id, metadata: { memberUserId, canCreateIssues: member.can_create_issues, canManageSettings: member.can_manage_settings } });
  return member;
}

export async function removeRepositoryMember(userId: string, workspaceId: string, repositoryId: string, memberUserId: string) {
  const repository = await accessibleRepository(workspaceId, userId, repositoryId, true);
  const target = await prisma.github_repository_members.findUnique({ where: { repository_id_user_id: { repository_id: repository.id, user_id: memberUserId } } });
  if (!target) throw notFound("Repository member not found.");
  if (target.role === "MAINTAINER") throw badRequest("Transfer maintenance before removing a maintainer.");
  await prisma.github_repository_members.delete({ where: { repository_id_user_id: { repository_id: repository.id, user_id: memberUserId } } });
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_REPOSITORY_MEMBER_REMOVED", targetType: "GITHUB_REPOSITORY", targetId: repository.id, metadata: { memberUserId } });
}

async function accessibleRepository(workspaceId: string, userId: string, repositoryId: string, requireMaintainer = false) {
  const repository = await prisma.github_repositories.findFirst({ where: { id: repositoryId, workspace_id: workspaceId, members: { some: { user_id: userId } } } });
  if (!repository) throw notFound("Repository not found or you have not joined it.");
  if (requireMaintainer) {
    const membership = await prisma.github_repository_members.findUnique({ where: { repository_id_user_id: { repository_id: repositoryId, user_id: userId } }, select: { role: true, can_manage_settings: true } });
    if (membership?.role !== "MAINTAINER" && !membership?.can_manage_settings) throw forbidden("Only a repository maintainer can do that.");
  }
  return repository;
}

export async function removeRepository(workspaceId: string, repositoryId: string, userId: string) {
  const repository = await accessibleRepository(workspaceId, userId, repositoryId, true);
  await prisma.github_repositories.delete({ where: { id: repository.id } });
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_REPOSITORY_DISCONNECTED", targetType: "GITHUB_REPOSITORY", targetId: repository.id, metadata: { repository: repository.full_name } });
}

export async function syncGithubRepository(userId: string, workspaceId: string, repositoryId: string) {
  const repository = await accessibleRepository(workspaceId, userId, repositoryId, true);
  await prisma.github_repositories.update({ where: { id: repositoryId }, data: { sync_state: "SYNCING", last_sync_error: null } });
  try {
    const apiPath = apiRepositoryPath(repository);
    const [issuesRaw, pulls, contributors] = await Promise.all([
      fetchPages<GithubIssue & { pull_request?: unknown }>(userId, `${apiPath}/issues?state=all&sort=updated&direction=desc`, 5),
      fetchPages<GithubPullRequest>(userId, `${apiPath}/pulls?state=all&sort=updated&direction=desc`, 5),
      fetchPages<GithubActor & { contributions?: number }>(userId, `${apiPath}/contributors?anon=0`, 3),
    ]);
    const issues = issuesRaw.filter((item) => !item.pull_request) as GithubIssue[];
    for (const issue of issues) await mapIssue(repository.id, issue);
    for (const pull of pulls) await mapPullRequest(repository.id, pull);
    for (const actor of contributors) {
      const contributor = await upsertContributor(actor);
      if (!contributor) continue;
      await prisma.github_repository_contributors.upsert({
        where: { repository_id_contributor_id: { repository_id: repository.id, contributor_id: contributor.id } },
        create: { repository_id: repository.id, contributor_id: contributor.id, contribution_count: actor.contributions ?? 0, last_contributed_at: new Date() },
        update: { contribution_count: actor.contributions ?? 0, last_contributed_at: new Date() },
      });
    }
    const updated = await prisma.github_repositories.update({ where: { id: repository.id }, data: { sync_state: "READY", last_synced_at: new Date(), last_sync_error: null } });
    await publishExecutionEvent(workspaceId, "repository", "updated", updated.id).catch(() => null);
    return { repositoryId: updated.id, issuesSynced: issues.length, pullRequestsSynced: pulls.length, contributorsSynced: contributors.length };
  } catch (error) {
    await prisma.github_repositories.update({ where: { id: repository.id }, data: { sync_state: "ERROR", last_sync_error: error instanceof Error ? error.message.slice(0, 120) : "SYNC_FAILED" } });
    throw error;
  }
}

function repositoryScope(workspaceId: string, userId: string, repositoryId?: string) {
  return {
    ...(repositoryId ? { repository_id: repositoryId } : {}),
    repositories: {
      workspace_id: workspaceId,
      members: {
        some: {
          user_id: userId,
        },
      },
    },
  };
}

export async function listIssues(workspaceId: string, userId: string, input: { repositoryId?: string; state?: string; search?: string; author?: string; label?: string; unassigned?: boolean; sort?: "updated" | "recent"; page?: number; limit?: number }) {
  if (input.repositoryId) await accessibleRepository(workspaceId, userId, input.repositoryId);
  const where = {
    ...repositoryScope(workspaceId, userId, input.repositoryId),
    ...(input.state && input.state !== "all" ? { state: input.state } : {}),
    ...(input.author ? { author_login: { contains: input.author, mode: "insensitive" as const } } : {}),
    ...(input.search ? { OR: [{ title: { contains: input.search, mode: "insensitive" as const } }, { body: { contains: input.search, mode: "insensitive" as const } }] } : {}),
  };
  const page = Math.max(1, input.page ?? 1);
  const limit = Math.min(100, Math.max(1, input.limit ?? 30));
  const isPostFiltered = Boolean(input.label || input.unassigned);
  const [items, total] = await Promise.all([
    prisma.github_issues.findMany({
      where,
      include: {
        repositories: { select: { id: true, full_name: true, html_url: true } },
        author: { select: { login: true, avatar_url: true, profile_url: true, display_name: true } },
      },
      orderBy: input.sort === "recent" ? { created_at: "desc" } : { updated_at: "desc" },
      take: isPostFiltered ? 1000 : limit,
      ...(isPostFiltered ? {} : { skip: (page - 1) * limit }),
    }),
    prisma.github_issues.count({ where }),
  ]);

  const filtered = isPostFiltered
    ? items.filter((issue) => {
        if (input.label && !hasLabel(issue.labels, input.label.toLowerCase())) return false;
        if (input.unassigned && !isUnassigned(issue.assignees)) return false;
        return true;
      })
    : items;

  const paginatedItems = isPostFiltered
    ? filtered.slice((page - 1) * limit, page * limit)
    : filtered;

  const serializedItems = paginatedItems.map((issue) => ({
    ...issue,
    github_id: String(issue.github_id),
  }));

  return {
    items: serializedItems,
    page,
    limit,
    total: isPostFiltered ? filtered.length : total,
  };
}

export async function createIssue(userId: string, workspaceId: string, input: { repositoryId: string; title: string; body?: string; labels?: string[]; assignees?: string[] }) {
  const repository = await accessibleRepository(workspaceId, userId, input.repositoryId);
  const membership = await prisma.github_repository_members.findUnique({ where: { repository_id_user_id: { repository_id: repository.id, user_id: userId } }, select: { role: true, can_create_issues: true } });
  if (membership?.role !== "MAINTAINER" && !membership?.can_create_issues) throw forbidden("The maintainer has not allowed you to create repository tasks.");
  const created = await githubJSON<GithubIssue>(userId, `${apiRepositoryPath(repository)}/issues`, { method: "POST", body: JSON.stringify({ title: input.title.trim(), body: input.body?.trim(), labels: input.labels ?? [], assignees: input.assignees ?? [] }) });
  const issue = await mapIssue(repository.id, created);
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_ISSUE_CREATED", targetType: "GITHUB_ISSUE", targetId: issue.id, metadata: { repository: repository.full_name, number: issue.number } });
  return issue;
}

export async function getIssueDetail(workspaceId: string, userId: string, issueId: string) {
  const issue = await prisma.github_issues.findFirst({
    where: { id: issueId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } },
    include: {
      repositories: { select: { id: true, full_name: true, html_url: true } },
      author: { select: { login: true, avatar_url: true, profile_url: true, display_name: true } },
      comments: {
        include: { author: { select: { login: true, avatar_url: true, profile_url: true, display_name: true } } },
        orderBy: { created_at: "asc" },
      },
    },
  });
  if (!issue) throw notFound("Task not found.");
  const pullRequests = await prisma.github_pull_requests.findMany({
    where: { repository_id: issue.repository_id },
    select: { id: true, number: true, title: true, state: true, is_draft: true, is_merged: true, review_status: true, html_url: true, updated_at: true, linked_issues: true },
    orderBy: { updated_at: "desc" },
    take: 200,
  });
  const linkedPullRequests = pullRequests.filter((pull) => Array.isArray(pull.linked_issues) && pull.linked_issues.some((reference) => Number(reference) === issue.number));
  return {
    ...issue,
    github_id: String(issue.github_id),
    comments: issue.comments.map((comment) => ({
      ...comment,
      github_id: String(comment.github_id),
    })),
    linkedPullRequests,
  };
}

export async function createIssueComment(userId: string, workspaceId: string, issueId: string, body: string) {
  const issue = await prisma.github_issues.findFirst({ where: { id: issueId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } }, include: { repositories: true } });
  if (!issue) throw notFound("Task not found.");
  const created = await githubJSON<GithubIssueComment>(userId, `${apiRepositoryPath(issue.repositories)}/issues/${issue.number}/comments`, { method: "POST", body: JSON.stringify({ body: body.trim() }) });
  const saved = await mapIssueComment(issue.id, created);
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_ISSUE_COMMENTED", targetType: "GITHUB_ISSUE", targetId: issue.id, metadata: { repository: issue.repositories.full_name, number: issue.number } });
  return prisma.github_issue_comments.findUnique({
    where: { id: saved.id },
    include: { author: { select: { login: true, avatar_url: true, profile_url: true, display_name: true } } },
  });
}

export async function listIssueClaims(workspaceId: string, userId: string, issueId: string) {
  const issue = await prisma.github_issues.findFirst({ where: { id: issueId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } }, select: { id: true } });
  if (!issue) throw notFound("Task not found.");
  return prisma.github_issue_claims.findMany({
    where: { issue_id: issue.id },
    include: { requester: { select: { id: true, name: true, github_username: true, github_avatar_url: true, github_profile_url: true } }, decider: { select: { id: true, name: true, github_username: true } } },
    orderBy: { created_at: "desc" },
  });
}

export async function requestIssueClaim(userId: string, workspaceId: string, issueId: string, message?: string) {
  const issue = await prisma.github_issues.findFirst({ where: { id: issueId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } }, include: { repositories: true } });
  if (!issue) throw notFound("Task not found.");
  if (issue.state !== "open") throw badRequest("Only open tasks can be claimed.");
  const requester = await prisma.users.findUnique({ where: { id: userId }, select: { name: true, github_username: true } });
  if (!requester?.github_username) throw badRequest("Connect your GitHub account before requesting a task so a maintainer can assign it correctly.");
  const activeClaim = await prisma.github_issue_claims.findFirst({ where: { issue_id: issue.id, status: { in: ["PENDING", "APPROVED"] } }, select: { id: true } });
  if (activeClaim) throw conflict("This task already has an active claim. Wait for the maintainer or choose another task.");
  const claim = await prisma.github_issue_claims.create({
    data: { issue_id: issue.id, requester_id: userId, message: message?.trim() || null },
    include: { requester: { select: { id: true, name: true, github_username: true, github_avatar_url: true, github_profile_url: true } } },
  });
  const maintainers = await prisma.github_repository_members.findMany({ where: { repository_id: issue.repository_id, OR: [{ role: "MAINTAINER" }, { can_manage_settings: true }] }, select: { user_id: true } });
  await Promise.all(maintainers.filter((member) => member.user_id !== userId).map((member) => createNotification(member.user_id, "TASK_CLAIM_REQUESTED", `${requester.name} wants to work on #${issue.number}`, issue.title, `/tasks/${issue.id}`, { claimId: claim.id, repositoryId: issue.repository_id })));
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_ISSUE_CLAIM_REQUESTED", targetType: "GITHUB_ISSUE", targetId: issue.id, metadata: { repository: issue.repositories.full_name, number: issue.number, claimId: claim.id } });
  return claim;
}

export async function decideIssueClaim(userId: string, workspaceId: string, issueId: string, claimId: string, decision: "APPROVE" | "DECLINE", note?: string) {
  const claim = await prisma.github_issue_claims.findFirst({
    where: { id: claimId, issue_id: issueId, status: "PENDING", issues: { repositories: { workspace_id: workspaceId, members: { some: { user_id: userId, OR: [{ role: "MAINTAINER" }, { can_manage_settings: true }] } } } } },
    include: { issues: { include: { repositories: true } }, requester: { select: { id: true, name: true, github_username: true } } },
  });
  if (!claim) throw notFound("Pending task claim not found.");
  if (decision === "APPROVE") {
    if (!claim.requester.github_username) throw badRequest("The contributor must connect GitHub before this task can be assigned.");
    const currentAssignees = Array.isArray(claim.issues.assignees) ? claim.issues.assignees as Array<{ login?: string }> : [];
    const assignees = [...new Set([...currentAssignees.map((item) => item.login).filter((login): login is string => Boolean(login)), claim.requester.github_username])];
    const updated = await githubJSON<GithubIssue>(userId, `${apiRepositoryPath(claim.issues.repositories)}/issues/${claim.issues.number}`, { method: "PATCH", body: JSON.stringify({ assignees }) });
    await mapIssue(claim.issues.repository_id, updated);
  }
  const updatedClaim = await prisma.github_issue_claims.update({
    where: { id: claim.id },
    data: { status: decision === "APPROVE" ? "APPROVED" : "DECLINED", decided_by: userId, decision_note: note?.trim() || null, decided_at: new Date() },
    include: { requester: { select: { id: true, name: true, github_username: true, github_avatar_url: true, github_profile_url: true } }, decider: { select: { id: true, name: true, github_username: true } } },
  });
  await createNotification(claim.requester_id, decision === "APPROVE" ? "TASK_CLAIM_APPROVED" : "TASK_CLAIM_DECLINED", decision === "APPROVE" ? `You were assigned to #${claim.issues.number}` : `Your claim for #${claim.issues.number} was declined`, note?.trim() || claim.issues.title, `/tasks/${claim.issues.id}`, { claimId: claim.id, issueId: claim.issues.id });
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_ISSUE_CLAIM_DECIDED", targetType: "GITHUB_ISSUE", targetId: claim.issues.id, metadata: { repository: claim.issues.repositories.full_name, number: claim.issues.number, claimId: claim.id, decision } });
  return updatedClaim;
}

export async function resolveIssue(userId: string, workspaceId: string, issueId: string) {
  const issue = await prisma.github_issues.findFirst({ where: { id: issueId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId, OR: [{ role: "MAINTAINER" }, { can_manage_settings: true }] } } } }, include: { repositories: true } });
  if (!issue) throw notFound("Task not found.");
  if (issue.state === "closed") throw badRequest("This task is already closed in GitHub.");
  const updated = await githubJSON<GithubIssue>(userId, `${apiRepositoryPath(issue.repositories)}/issues/${issue.number}`, { method: "PATCH", body: JSON.stringify({ state: "closed", state_reason: "completed" }) });
  const saved = await mapIssue(issue.repository_id, updated);
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_ISSUE_RESOLVED", targetType: "GITHUB_ISSUE", targetId: saved.id, metadata: { repository: issue.repositories.full_name, number: issue.number } });
  return saved;
}

export async function listPullRequests(workspaceId: string, userId: string, input: { repositoryId?: string; state?: string; search?: string; author?: string; reviewStatus?: string; page?: number; limit?: number }) {
  if (input.repositoryId) await accessibleRepository(workspaceId, userId, input.repositoryId);
  const state = input.state;
  const where = {
    ...repositoryScope(workspaceId, userId, input.repositoryId),
    ...(state === "merged" ? { is_merged: true } : state === "draft" ? { is_draft: true, state: "open" } : state && state !== "all" ? { state } : {}),
    ...(input.author ? { author_login: { contains: input.author, mode: "insensitive" as const } } : {}),
    ...(input.reviewStatus ? { review_status: input.reviewStatus.toUpperCase() } : {}),
    ...(input.search ? { OR: [{ title: { contains: input.search, mode: "insensitive" as const } }, { body: { contains: input.search, mode: "insensitive" as const } }] } : {}),
  };
  const page = Math.max(1, input.page ?? 1);
  const limit = Math.min(100, Math.max(1, input.limit ?? 30));
  const [items, total] = await Promise.all([
    prisma.github_pull_requests.findMany({ where, include: { repositories: { select: { id: true, full_name: true, html_url: true } }, author: { select: { login: true, avatar_url: true, profile_url: true, display_name: true } } }, orderBy: { updated_at: "desc" }, skip: (page - 1) * limit, take: limit }),
    prisma.github_pull_requests.count({ where }),
  ]);
  return { items, page, limit, total };
}

export async function listContributors(workspaceId: string, userId: string, repositoryId?: string) {
  if (repositoryId) await accessibleRepository(workspaceId, userId, repositoryId);
  return prisma.github_contributors.findMany({
    where: repositoryId ? { repositories: { some: { repository_id: repositoryId } } } : { repositories: { some: { repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } } } },
    include: { repositories: { where: { repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } }, include: { repositories: { select: { id: true, full_name: true, html_url: true } } } } },
    orderBy: { last_seen_at: "desc" },
    take: 200,
  });
}

export async function getContributorProfile(workspaceId: string, userId: string, contributorId: string) {
  const contributor = await prisma.github_contributors.findFirst({
    where: { id: contributorId, repositories: { some: { repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } } } },
    include: { repositories: { where: { repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } }, include: { repositories: { select: { id: true, full_name: true, html_url: true } } } } },
  });
  if (!contributor) throw notFound("Contributor not found.");
  const activity = await prisma.github_activity_events.findMany({
    where: { actor_contributor_id: contributor.id, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId } } } },
    include: { repositories: { select: { full_name: true, html_url: true } } },
    orderBy: { occurred_at: "desc" },
    take: 25,
  });
  const totals = contributor.repositories.reduce((result, row) => ({ contributions: result.contributions + row.contribution_count, issuesOpened: result.issuesOpened + row.issues_opened, prsOpened: result.prsOpened + row.prs_opened, prsMerged: result.prsMerged + row.prs_merged, reviewsSubmitted: result.reviewsSubmitted + row.reviews_submitted }), { contributions: 0, issuesOpened: 0, prsOpened: 0, prsMerged: 0, reviewsSubmitted: 0 });
  return { contributor, totals, activity };
}

export async function listGithubActivity(workspaceId: string, userId: string, input: { page?: number; repositoryId?: string; eventType?: string; actor?: string } = {}) {
  const limit = 50;
  if (input.repositoryId) await accessibleRepository(workspaceId, userId, input.repositoryId);
  const page = Math.max(1, input.page ?? 1);
  const where = {
    workspace_id: workspaceId,
    repositories: { members: { some: { user_id: userId } } },
    ...(input.repositoryId ? { repository_id: input.repositoryId } : {}),
    ...(input.eventType && input.eventType !== "all" ? { event_type: input.eventType } : {}),
    ...(input.actor ? { actor_login: { contains: input.actor, mode: "insensitive" as const } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.github_activity_events.findMany({ where, include: { repositories: { select: { full_name: true, html_url: true } }, actor: { select: { login: true, avatar_url: true, profile_url: true } }, workspaces: false }, orderBy: { occurred_at: "desc" }, skip: (page - 1) * limit, take: limit }),
    prisma.github_activity_events.count({ where }),
  ]);
  return { items, page, limit, total };
}

export async function listGithubNotifications(userId: string) {
  const [items, unread] = await Promise.all([
    prisma.github_notifications.findMany({
      where: { user_id: userId },
      orderBy: { created_at: "desc" },
      take: 30,
    }),
    prisma.github_notifications.count({ where: { user_id: userId, read_at: null } }),
  ]);
  return { items, unread };
}

export async function markGithubNotificationRead(userId: string, notificationId: string) {
  const notification = await prisma.github_notifications.findFirst({ where: { id: notificationId, user_id: userId }, select: { id: true } });
  if (!notification) throw notFound("Notification not found.");
  await prisma.github_notifications.update({ where: { id: notification.id }, data: { read_at: new Date() } });
}

export async function markAllGithubNotificationsRead(userId: string) {
  await prisma.github_notifications.updateMany({ where: { user_id: userId, read_at: null }, data: { read_at: new Date() } });
}

export async function getGithubOverview(workspaceId: string, userId: string) {
  const repositories = await prisma.github_repositories.findMany({ where: { workspace_id: workspaceId, members: { some: { user_id: userId } } }, select: { id: true, full_name: true, sync_state: true } });
  const ids = repositories.map((item) => item.id);
  if (!ids.length) return { repositories: [], metrics: { openIssues: 0, closedIssues: 0, openPullRequests: 0, mergedPullRequests: 0, awaitingReview: 0, contributors: 0 }, activity: [] };
  const [openIssues, closedIssues, openPullRequests, mergedPullRequests, awaitingReview, contributors, activity] = await Promise.all([
    prisma.github_issues.count({ where: { repository_id: { in: ids }, state: "open" } }),
    prisma.github_issues.count({ where: { repository_id: { in: ids }, state: "closed" } }),
    prisma.github_pull_requests.count({ where: { repository_id: { in: ids }, state: "open", is_merged: false } }),
    prisma.github_pull_requests.count({ where: { repository_id: { in: ids }, is_merged: true } }),
    prisma.github_pull_requests.count({ where: { repository_id: { in: ids }, state: "open", review_status: { in: ["NONE", "REVIEW_REQUIRED"] } } }),
    prisma.github_repository_contributors.findMany({ where: { repository_id: { in: ids } }, distinct: ["contributor_id"], select: { contributor_id: true } }),
    prisma.github_activity_events.findMany({ where: { workspace_id: workspaceId, repository_id: { in: ids } }, include: { repositories: { select: { full_name: true } }, actor: { select: { login: true, avatar_url: true, profile_url: true } } }, orderBy: { occurred_at: "desc" }, take: 10 }),
  ]);
  return { repositories, metrics: { openIssues, closedIssues, openPullRequests, mergedPullRequests, awaitingReview, contributors: contributors.length }, activity };
}

function hasLabel(value: unknown, target: string) {
  return Array.isArray(value) && value.some((label) => label && typeof label === "object" && typeof (label as { name?: unknown }).name === "string" && (label as { name: string }).name.toLowerCase() === target);
}

function isUnassigned(value: unknown) {
  return Array.isArray(value) && value.length === 0;
}

export async function mergePullRequest(userId: string, workspaceId: string, pullRequestId: string, method: "merge" | "squash" | "rebase") {
  const pull = await prisma.github_pull_requests.findFirst({ where: { id: pullRequestId, repositories: { workspace_id: workspaceId, members: { some: { user_id: userId, OR: [{ role: "MAINTAINER" }, { can_manage_settings: true }] } } } }, include: { repositories: true } });
  if (!pull) throw notFound("Pull request not found.");
  if (pull.is_merged) throw badRequest("This pull request is already merged.");
  const result = await githubJSON<{ merged: boolean; message: string; sha?: string }>(userId, `${apiRepositoryPath(pull.repositories)}/pulls/${pull.number}/merge`, { method: "PUT", body: JSON.stringify({ merge_method: method }) });
  if (!result.merged) throw serviceUnavailable(result.message || "GitHub did not merge this pull request.");
  const refreshed = await githubJSON<GithubPullRequest>(userId, `${apiRepositoryPath(pull.repositories)}/pulls/${pull.number}`);
  const saved = await mapPullRequest(pull.repository_id, refreshed);
  await writeAuditLog({ actorId: userId, workspaceId, action: "GITHUB_PULL_REQUEST_MERGED", targetType: "GITHUB_PULL_REQUEST", targetId: saved.id, metadata: { repository: pull.repositories.full_name, number: pull.number, mergeMethod: method } });
  return saved;
}
