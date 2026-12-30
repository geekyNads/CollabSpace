import { apiFetch } from "../lib/api";

export type DiscoveryTab =
  | "for-you"
  | "explore"
  | "unassigned"
  | "my-repositories"
  | "contributing"
  | "assigned-to-me"
  | "saved"
  | "workspace-tasks";

export type IssueProgram = "gsoc" | "swoc";

export interface DiscoveryIssue {
  id: number | string;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: "open" | "closed";
  comments: number;
  reactions?: { total_count?: number; "+1"?: number };
  user?: { login: string; avatar_url: string };
  labels: Array<{ name: string; color?: string | null; description?: string | null }>;
  assignees?: Array<{ login: string; avatar_url: string }>;
  repository_owner: string;
  repository_name: string;
  repository_full_name: string;
  language?: string | null;
  created_at: string;
  updated_at: string;
  matchScore: number;
  recommendationCategory: "BEST_MATCH" | "GOOD_FIRST_ISSUE" | "BEGINNER_FRIENDLY" | "STRETCH_GOAL" | "LEARN_NEW";
  estimatedDifficulty: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  whyItMatches: string;
  technologiesInvolved: string[];
  programs: IssueProgram[];
  learningValue: string;
  requirements: string[];
  blockers: string[];
  isUnassigned: boolean;
  repositoryRelationship: "OWNED_BY_YOU" | "COLLABSPACE_MEMBER" | "CONTRIBUTED_PREVIOUSLY" | "EXTERNAL";
  isSaved?: boolean;
}

export interface DiscoveryResponse {
  items: DiscoveryIssue[];
  total: number;
  page: number;
  limit: number;
  tab: DiscoveryTab;
  rateLimitRemaining: number | null;
  message?: string;
}

export interface ContributorProfile {
  id: string;
  userId: string;
  technologies: string[];
  topics: string[];
  experienceLevel: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  learningGoals: string[];
  preferredIssueTypes: string[];
  experienceSummary: string | null;
  inferredFromGithub: boolean;
  lastSyncedAt: string | null;
  githubUsername: string | null;
  connectedRepositoriesCount: number;
}

export interface IssueDetailData {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  comments: number;
  commentsList: Array<{
    id: number;
    author: { login: string; avatar_url: string };
    body: string;
    created_at: string;
  }>;
  labels: Array<{ name: string; color?: string; description?: string }>;
  assignees: Array<{ login: string; avatar_url: string }>;
  repository: {
    owner: string;
    name: string;
    fullName: string;
    htmlUrl: string;
    description: string | null;
    language: string | null;
    stargazersCount?: number;
    openIssuesCount?: number;
    collabSpaceRepositoryId: string | null;
    isCollabSpaceConnected: boolean;
    userIsMember: boolean;
  };
  author: {
    login: string;
    avatar_url: string;
  };
  created_at: string;
  updated_at: string;
  isSaved: boolean;
  contributionPrep: {
    summary: string;
    suggestedFirstSteps: string[];
    technicalRequirements: string[];
    questionsToClarify: string[];
    potentialAreas: string[];
  };
}

export interface SearchIssuesParams {
  tab?: DiscoveryTab;
  query?: string;
  language?: string;
  label?: string;
  difficulty?: "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "ALL";
  assignment?: "unassigned" | "assigned-me" | "assigned-other" | "all";
  relationship?: "all" | "my-repos" | "contributing" | "contributed-previously" | "external";
  program?: "all" | IssueProgram | "untagged";
  sort?: "best-match" | "updated" | "recent" | "oldest" | "comments" | "reactions" | "easiest" | "hardest" | "learning-value";
  page?: number;
  limit?: number;
}

export async function getDiscoveryIssues(params: SearchIssuesParams = {}): Promise<DiscoveryResponse> {
  const query = new URLSearchParams();
  if (params.tab && params.tab !== "workspace-tasks") query.set("tab", params.tab);
  if (params.query?.trim()) query.set("query", params.query.trim());
  if (params.language) query.set("language", params.language);
  if (params.label) query.set("label", params.label);
  if (params.difficulty && params.difficulty !== "ALL") query.set("difficulty", params.difficulty);
  if (params.assignment && params.assignment !== "all") query.set("assignment", params.assignment);
  if (params.relationship && params.relationship !== "all") query.set("relationship", params.relationship);
  if (params.program && params.program !== "all") query.set("program", params.program);
  if (params.sort) query.set("sort", params.sort);
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));

  return apiFetch<DiscoveryResponse>(`/api/github/discovery/issues?${query.toString()}`);
}

export async function getContributorProfile(): Promise<{ profile: ContributorProfile }> {
  return apiFetch<{ profile: ContributorProfile }>("/api/github/discovery/profile");
}

export interface ContributionProgress {
  githubLogin: string | null;
  assignedCount: number;
  limit: number;
  nextStep:
    | "CONNECT_GITHUB"
    | "NO_REPOSITORIES"
    | "ADDRESS_REVIEW"
    | "LIMIT_REACHED"
    | "OPEN_PR"
    | "WAIT_FOR_REVIEW"
    | "WAIT_FOR_ASSIGNMENT"
    | "REQUEST_ISSUE";
  items: Array<{
    id: string;
    number: number;
    title: string;
    htmlUrl: string;
    repository: string;
    stage: "REQUESTED" | "ASSIGNED" | "PR_OPEN" | "CHANGES_REQUESTED" | "MERGED" | "CLOSED";
    countsTowardLimit: boolean;
    pullRequest: { number: number; htmlUrl: string } | null;
  }>;
}

export async function getContributionProgress(): Promise<ContributionProgress> {
  return apiFetch<ContributionProgress>("/api/github/discovery/progress");
}

export async function updateContributorProfile(input: {
  technologies: string[];
  topics: string[];
  experience_level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  learning_goals: string[];
  preferred_issue_types: string[];
  experience_summary?: string | null;
}): Promise<{ profile: ContributorProfile }> {
  return apiFetch<{ profile: ContributorProfile }>("/api/github/discovery/profile", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function syncContributorProfile(): Promise<{ profile: ContributorProfile }> {
  return apiFetch<{ profile: ContributorProfile }>("/api/github/discovery/profile/sync", {
    method: "POST",
  });
}

export async function getIssueDetail(owner: string, repo: string, number: number): Promise<{ issue: IssueDetailData }> {
  return apiFetch<{ issue: IssueDetailData }>(`/api/github/discovery/issues/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${number}`);
}

export async function saveIssue(issue: {
  issue_key: string;
  github_id?: string;
  repository_owner: string;
  repository_name: string;
  repository_full_name: string;
  number: number;
  title: string;
  body_snippet?: string;
  html_url: string;
  state?: string;
  language?: string;
  labels?: Array<{ name: string; color?: string; description?: string }>;
  author_login?: string;
  author_avatar_url?: string;
  comments_count?: number;
  reactions_count?: number;
  is_assigned?: boolean;
  match_reason?: string;
}): Promise<{ saved: unknown }> {
  return apiFetch<{ saved: unknown }>("/api/github/discovery/saved", {
    method: "POST",
    body: JSON.stringify(issue),
  });
}

export async function unsaveIssue(issueKey: string): Promise<void> {
  await apiFetch(`/api/github/discovery/saved/${encodeURIComponent(issueKey)}`, {
    method: "DELETE",
  });
}

export async function sendIssueFeedback(input: {
  issue_key: string;
  feedback_type: "NOT_RELEVANT" | "HIDDEN" | "SAVED" | "THUMBS_UP" | "THUMBS_DOWN";
  reason?: string;
}): Promise<{ feedback: unknown }> {
  return apiFetch<{ feedback: unknown }>("/api/github/discovery/feedback", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
