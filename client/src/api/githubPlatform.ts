import { apiFetch } from "../lib/api";

export type GithubRepository = {
  id: string;
  github_id: string;
  owner_login: string;
  name: string;
  full_name: string;
  description: string | null;
  default_branch: string | null;
  visibility: string;
  html_url: string;
  sync_state: string;
  last_synced_at: string | null;
  last_sync_error: string | null;
  created_at: string;
  role: "MAINTAINER" | "CONTRIBUTOR";
  can_create_issues: boolean;
  can_manage_settings: boolean;
};

export type GithubRepositoryMember = {
  repository_id: string;
  user_id: string;
  role: "MAINTAINER" | "CONTRIBUTOR";
  can_create_issues: boolean;
  can_manage_settings: boolean;
  joined_at: string;
  users: { id: string; name: string; email: string; github_username: string | null; github_avatar_url: string | null; github_profile_url: string | null };
};

export type GithubRepositoryInviteCode = {
  id: string;
  expires_at: string | null;
  max_uses: number;
  uses: number;
  revoked_at: string | null;
  created_at: string;
  creator: { name: string; github_username: string | null };
};

export type GithubRepositoryJoin = { workspaceId: string; repository: { id: string; fullName: string; htmlUrl: string }; role: "MAINTAINER" | "CONTRIBUTOR" };

export type GithubAvailableRepository = {
  githubId: string;
  name: string;
  fullName: string;
  owner: string;
  description: string | null;
  defaultBranch: string | null;
  visibility: string;
  htmlUrl: string;
  canPush: boolean;
};

export type GithubActor = { login: string; avatar_url: string | null; profile_url: string; display_name?: string | null };
export type GithubIssue = {
  id: string;
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  labels: Array<{ name: string; color?: string | null; description?: string | null }>;
  assignees: Array<{ login: string; avatarUrl?: string | null; profileUrl?: string | null }>;
  author_login: string | null;
  author_avatar_url: string | null;
  author_profile_url: string | null;
  author: GithubActor | null;
  milestone_title: string | null;
  priority: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  html_url: string;
  repositories: { id: string; full_name: string; html_url: string };
};

export type GithubIssueComment = {
  id: string;
  body: string;
  author_login: string | null;
  author_avatar_url: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  author: GithubActor | null;
};

export type GithubTaskDetail = GithubIssue & {
  comments: GithubIssueComment[];
  linkedPullRequests: Array<{ id: string; number: number; title: string; state: "open" | "closed"; is_draft: boolean; is_merged: boolean; review_status: string; html_url: string; updated_at: string }>;
};

export type GithubIssueClaim = {
  id: string;
  status: "PENDING" | "APPROVED" | "DECLINED";
  message: string | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
  requester: { id: string; name: string; github_username: string | null; github_avatar_url: string | null; github_profile_url: string | null };
  decider: { id: string; name: string; github_username: string | null } | null;
};

export type GithubPullRequest = {
  id: string;
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  is_draft: boolean;
  is_merged: boolean;
  merge_status: string;
  review_status: string;
  head_branch: string;
  base_branch: string;
  requested_reviewers: Array<{ login: string; avatarUrl?: string | null; profileUrl?: string | null }>;
  commits_count: number;
  additions: number;
  deletions: number;
  author_login: string | null;
  author_avatar_url: string | null;
  author_profile_url: string | null;
  author: GithubActor | null;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  html_url: string;
  repositories: { id: string; full_name: string; html_url: string };
};

export type GithubContributor = GithubActor & {
  id: string;
  github_user_id: string;
  user_id: string | null;
  first_seen_at: string;
  last_seen_at: string;
  repositories: Array<{ contribution_count: number; issues_opened: number; prs_opened: number; prs_merged: number; reviews_submitted: number; last_contributed_at: string | null; repositories: { id: string; full_name: string; html_url: string } }>;
};

export type GithubContributorProfile = {
  contributor: GithubContributor;
  totals: { contributions: number; issuesOpened: number; prsOpened: number; prsMerged: number; reviewsSubmitted: number };
  activity: GithubActivity[];
};

export type GithubActivity = {
  id: string;
  event_type: string;
  action: string | null;
  entity_type: string | null;
  entity_number: number | null;
  actor_login: string | null;
  actor_avatar_url: string | null;
  title: string;
  body: string | null;
  html_url: string | null;
  occurred_at: string;
  repositories: { full_name: string; html_url: string };
  actor: GithubActor | null;
};

export type GithubNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  read_at: string | null;
  created_at: string;
};

export type GithubOverview = {
  repositories: Array<{ id: string; full_name: string; sync_state: string }>;
  metrics: { openIssues: number; closedIssues: number; openPullRequests: number; mergedPullRequests: number; awaitingReview: number; contributors: number };
  activity: GithubActivity[];
};

const root = (workspaceId: string) => `/api/workspaces/${encodeURIComponent(workspaceId)}/github`;
const queryString = (input: Record<string, string | number | boolean | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) if (value !== undefined && value !== "") params.set(key, String(value));
  const query = params.toString();
  return query ? `?${query}` : "";
};

export const getGithubOverview = (workspaceId: string) => apiFetch<GithubOverview>(`${root(workspaceId)}/overview`);
export const getConnectedGithubRepositories = (workspaceId: string) => apiFetch<{ repositories: GithubRepository[] }>(`${root(workspaceId)}/repositories`).then((result) => result.repositories);
export const getAvailableGithubRepositories = (workspaceId: string, query?: string) => apiFetch<{ repositories: GithubAvailableRepository[] }>(`${root(workspaceId)}/repositories/available${queryString({ query })}`).then((result) => result.repositories);
export const connectGithubRepository = (workspaceId: string, githubId: string) => apiFetch<{ repository: GithubRepository }>(`${root(workspaceId)}/repositories`, { method: "POST", body: JSON.stringify({ githubId }) });
export const removeGithubRepository = (workspaceId: string, repositoryId: string) => apiFetch<void>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}`, { method: "DELETE" });
export const syncGithubRepository = (workspaceId: string, repositoryId: string) => apiFetch<{ sync: { issuesSynced: number; pullRequestsSynced: number; contributorsSynced: number } }>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}/sync`, { method: "POST" });
export const joinGithubRepository = (code: string) => apiFetch<GithubRepositoryJoin>("/api/github/join", { method: "POST", body: JSON.stringify({ code: code.trim().toUpperCase() }) });
export const getGithubRepositoryMembers = (workspaceId: string, repositoryId: string) => apiFetch<{ members: GithubRepositoryMember[] }>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}/members`).then((result) => result.members);
export const updateGithubRepositoryMember = (workspaceId: string, repositoryId: string, userId: string, input: { canCreateIssues?: boolean; canManageSettings?: boolean }) => apiFetch<{ member: GithubRepositoryMember }>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}/members/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify(input) }).then((result) => result.member);
export const removeGithubRepositoryMember = (workspaceId: string, repositoryId: string, userId: string) => apiFetch<void>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
export const getGithubRepositoryInviteCodes = (workspaceId: string, repositoryId: string) => apiFetch<{ codes: GithubRepositoryInviteCode[] }>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}/invite-codes`).then((result) => result.codes);
export const createGithubRepositoryInviteCode = (workspaceId: string, repositoryId: string, input: { expiresInDays?: number; maxUses?: number } = {}) => apiFetch<{ code: string; expiresAt: string; maxUses: number; repository: { id: string; fullName: string } }>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}/invite-codes`, { method: "POST", body: JSON.stringify(input) });
export const revokeGithubRepositoryInviteCode = (workspaceId: string, repositoryId: string, codeId: string) => apiFetch<void>(`${root(workspaceId)}/repositories/${encodeURIComponent(repositoryId)}/invite-codes/${encodeURIComponent(codeId)}`, { method: "DELETE" });

export const getGithubTasks = (workspaceId: string, filters: { repositoryId?: string; state?: string; search?: string; author?: string; label?: string; unassigned?: boolean; sort?: "updated" | "recent"; page?: number } = {}) => apiFetch<{ items: GithubIssue[]; page: number; limit: number; total: number }>(`${root(workspaceId)}/issues${queryString(filters)}`);
export const createGithubTask = (workspaceId: string, input: { repositoryId: string; title: string; body?: string; labels?: string[]; assignees?: string[] }) => apiFetch<{ issue: GithubIssue }>(`${root(workspaceId)}/issues`, { method: "POST", body: JSON.stringify(input) }).then((result) => result.issue);
export const resolveGithubTask = (workspaceId: string, taskId: string) => apiFetch<{ issue: GithubIssue }>(`${root(workspaceId)}/issues/${encodeURIComponent(taskId)}/resolve`, { method: "POST" }).then((result) => result.issue);
export const getGithubTaskDetail = (workspaceId: string, taskId: string) => apiFetch<{ issue: GithubTaskDetail }>(`${root(workspaceId)}/issues/${encodeURIComponent(taskId)}`).then((result) => result.issue);
export const createGithubTaskComment = (workspaceId: string, taskId: string, body: string) => apiFetch<{ comment: GithubIssueComment }>(`${root(workspaceId)}/issues/${encodeURIComponent(taskId)}/comments`, { method: "POST", body: JSON.stringify({ body }) }).then((result) => result.comment);
export const getGithubTaskClaims = (workspaceId: string, taskId: string) => apiFetch<{ claims: GithubIssueClaim[] }>(`${root(workspaceId)}/issues/${encodeURIComponent(taskId)}/claims`).then((result) => result.claims);
export const requestGithubTaskClaim = (workspaceId: string, taskId: string, message?: string) => apiFetch<{ claim: GithubIssueClaim }>(`${root(workspaceId)}/issues/${encodeURIComponent(taskId)}/claims`, { method: "POST", body: JSON.stringify({ message }) }).then((result) => result.claim);
export const decideGithubTaskClaim = (workspaceId: string, taskId: string, claimId: string, decision: "APPROVE" | "DECLINE", note?: string) => apiFetch<{ claim: GithubIssueClaim }>(`${root(workspaceId)}/issues/${encodeURIComponent(taskId)}/claims/${encodeURIComponent(claimId)}/decision`, { method: "POST", body: JSON.stringify({ decision, note }) }).then((result) => result.claim);

export const getGithubPullRequests = (workspaceId: string, filters: { repositoryId?: string; state?: string; search?: string; author?: string; reviewStatus?: string; page?: number } = {}) => apiFetch<{ items: GithubPullRequest[]; page: number; limit: number; total: number }>(`${root(workspaceId)}/pull-requests${queryString(filters)}`);
export const mergeGithubPullRequest = (workspaceId: string, pullRequestId: string, method: "merge" | "squash" | "rebase" = "squash") => apiFetch<{ pullRequest: GithubPullRequest }>(`${root(workspaceId)}/pull-requests/${encodeURIComponent(pullRequestId)}/merge`, { method: "POST", body: JSON.stringify({ method }) }).then((result) => result.pullRequest);
export const getGithubContributors = (workspaceId: string, repositoryId?: string) => apiFetch<{ contributors: GithubContributor[] }>(`${root(workspaceId)}/contributors${queryString({ repositoryId })}`).then((result) => result.contributors);
export const getGithubContributorProfile = (workspaceId: string, contributorId: string) => apiFetch<GithubContributorProfile>(`${root(workspaceId)}/contributors/${encodeURIComponent(contributorId)}`);
export const getGithubActivity = (workspaceId: string, filters: { page?: number; repositoryId?: string; eventType?: string; actor?: string } = {}) => apiFetch<{ items: GithubActivity[]; page: number; limit: number; total: number }>(`${root(workspaceId)}/activity${queryString(filters)}`);
export const getGithubNotifications = () => apiFetch<{ items: GithubNotification[]; unread: number }>("/api/github/notifications");
export const markGithubNotificationRead = (notificationId: string) => apiFetch<void>(`/api/github/notifications/${encodeURIComponent(notificationId)}/read`, { method: "PATCH" });
export const markAllGithubNotificationsRead = () => apiFetch<void>("/api/github/notifications/read-all", { method: "POST" });
