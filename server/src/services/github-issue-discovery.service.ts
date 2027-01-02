import { prisma } from "../db/prisma.js";
import { getGithubAccessToken } from "./github-oauth.service.js";
import { getOrCreateContributorProfile } from "./github-contributor-profile.service.js";
import {
  getUserHiddenIssueKeys,
  getUserSavedIssueKeys,
  listSavedIssues,
} from "./github-saved-issues.service.js";
import {
  scoreAndRankIssues,
  type CandidateIssue,
  type ScoredIssue,
} from "./github-issue-matcher.service.js";
import { serviceUnavailable } from "../lib/AppError.js";
import { ISSUE_PROGRAMS, matchesProgram, type ProgramFilter } from "../lib/issue-programs.js";

interface SearchIssuesInput {
  tab: "for-you" | "explore" | "unassigned" | "my-repositories" | "contributing" | "assigned-to-me" | "saved";
  query?: string;
  language?: string;
  label?: string;
  difficulty?: "BEGINNER" | "INTERMEDIATE" | "ADVANCED" | "ALL";
  assignment?: "unassigned" | "assigned-me" | "assigned-other" | "all";
  relationship?: "all" | "my-repos" | "contributing" | "contributed-previously" | "external";
  program?: ProgramFilter;
  sort?: "best-match" | "updated" | "recent" | "oldest" | "comments" | "reactions" | "easiest" | "hardest" | "learning-value";
  page: number;
  limit: number;
}

// In-memory TTL cache for GitHub issue queries to respect rate limits
const cache = new Map<string, { data: { items: ScoredIssue[]; total: number; rateLimitRemaining: number | null }; expiresAt: number }>();
const CACHE_TTL_MS = 60_000;

export async function searchIssues(userId: string, input: SearchIssuesInput) {
  // 1. Saved tab queries local DB
  if (input.tab === "saved") {
    const saved = await listSavedIssues(userId, {
      ...(input.query ? { search: input.query } : {}),
      program: input.program,
      page: input.page,
      limit: input.limit,
    });
    const profile = await getOrCreateContributorProfile(userId);
    const candidateIssues: CandidateIssue[] = saved.items.map((item) => ({
      id: item.id,
      number: item.number,
      title: item.title,
      body: item.body_snippet,
      html_url: item.html_url,
      state: item.state,
      comments: item.comments_count,
      reactions: { total_count: item.reactions_count },
      user: { login: item.author_login || "unknown", avatar_url: item.author_avatar_url || "" },
      labels: item.labels,
      repository_owner: item.repository_owner,
      repository_name: item.repository_name,
      repository_full_name: item.repository_full_name,
      language: item.language,
      created_at: item.created_at.toISOString(),
      updated_at: item.updated_at.toISOString(),
    }));

    const relationships = await resolveRepositoryRelationships(
      userId,
      candidateIssues.map((i) => i.repository_full_name || `${i.repository_owner}/${i.repository_name}`)
    );
    const savedKeys = new Set(saved.items.map((i) => i.issue_key));
    const scored = scoreAndRankIssues(candidateIssues, profile, relationships, savedKeys);

    return {
      items: scored,
      total: saved.total,
      page: input.page,
      limit: input.limit,
      tab: input.tab,
      rateLimitRemaining: null,
    };
  }

  // 2. Fetch User Context (GitHub username and token)
  const user = await prisma.users.findUnique({
    where: { id: userId },
    select: {
      github_username: true,
      github_repository_memberships: {
        include: {
          repositories: {
            select: { full_name: true },
          },
        },
      },
    },
  });

  let token: string | null = null;
  try {
    token = await getGithubAccessToken(userId);
  } catch {
    token = process.env.GITHUB_FALLBACK_TOKEN || process.env.GITHUB_TOKEN || null;
  }

  const profile = await getOrCreateContributorProfile(userId);
  const [hiddenKeys, savedKeys] = await Promise.all([
    getUserHiddenIssueKeys(userId),
    getUserSavedIssueKeys(userId),
  ]);

  // 3. Build GitHub Search Query
  const queryParts: string[] = ["is:issue"];

  // State: Default open
  queryParts.push("is:open");

  // Tab-specific constraints
  if (input.tab === "unassigned") {
    queryParts.push("no:assignee");
  } else if (input.tab === "my-repositories") {
    if (user?.github_username) {
      queryParts.push(`user:${user.github_username}`);
    } else {
      return { items: [], total: 0, page: input.page, limit: input.limit, tab: input.tab, rateLimitRemaining: null, message: "Connect your GitHub account to view issues from your repositories." };
    }
  } else if (input.tab === "assigned-to-me") {
    if (user?.github_username) {
      queryParts.push(`assignee:${user.github_username}`);
    } else {
      return { items: [], total: 0, page: input.page, limit: input.limit, tab: input.tab, rateLimitRemaining: null, message: "Connect your GitHub account to view assigned issues." };
    }
  } else if (input.tab === "contributing") {
    const memberRepos = user?.github_repository_memberships
      ?.map((m) => m.repositories?.full_name)
      .filter((name): name is string => Boolean(name)) || [];

    if (memberRepos.length > 0) {
      const repoFilters = memberRepos.slice(0, 5).map((r) => `repo:${r}`).join(" ");
      queryParts.push(repoFilters);
    } else if (user?.github_username) {
      queryParts.push(`commenter:${user.github_username}`);
    }
  } else if (input.tab === "for-you") {
    // Prioritize unassigned issues matching user's top languages or good first issues
    if (input.assignment === "all") {
      queryParts.push("no:assignee");
    }
    if (!input.language && profile.technologies.length > 0) {
      // Pick top 2 languages
      const topLang = profile.technologies[0];
      if (topLang) queryParts.push(`language:${topLang}`);
    }
  }

  // Assignment filter
  if (input.assignment === "unassigned") {
    queryParts.push("no:assignee");
  } else if (input.assignment === "assigned-me" && user?.github_username) {
    queryParts.push(`assignee:${user.github_username}`);
  }

  // Language filter
  if (input.language) {
    queryParts.push(`language:"${input.language}"`);
  }

  // Label filter
  if (input.label) {
    queryParts.push(`label:"${input.label}"`);
  }

  // Program filter: explicit labels only
  if (input.program === "untagged") {
    queryParts.push(...ISSUE_PROGRAMS.map((program) => `-label:${program}`));
  } else if (input.program && input.program !== "all") {
    queryParts.push(`label:${input.program}`);
  }

  // Text search query
  if (input.query?.trim()) {
    queryParts.push(input.query.trim());
  }

  const q = queryParts.join(" ");

  // Map Sorting
  let githubSort = "";
  let githubOrder = "desc";
  if (input.sort === "updated") {
    githubSort = "updated";
    githubOrder = "desc";
  } else if (input.sort === "recent") {
    githubSort = "created";
    githubOrder = "desc";
  } else if (input.sort === "oldest") {
    githubSort = "created";
    githubOrder = "asc";
  } else if (input.sort === "comments") {
    githubSort = "comments";
    githubOrder = "desc";
  } else if (input.sort === "reactions") {
    githubSort = "reactions";
    githubOrder = "desc";
  }

  // Check cache
  // The whole input is in the key because some filters and sorts are applied after the GitHub search.
  const cacheKey = `${userId}:${q}:${JSON.stringify(input)}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      items: cached.data.items,
      total: cached.data.total,
      page: input.page,
      limit: input.limit,
      tab: input.tab,
      rateLimitRemaining: cached.data.rateLimitRemaining,
    };
  }

  // 4. Call GitHub Search API
  const url = new URL("https://api.github.com/search/issues");
  url.searchParams.set("q", q);
  url.searchParams.set("page", String(input.page));
  url.searchParams.set("per_page", String(input.limit));
  if (githubSort) {
    url.searchParams.set("sort", githubSort);
    url.searchParams.set("order", githubOrder);
  }

  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "User-Agent": "CollabSpace",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), { headers });
  } catch (err) {
    throw serviceUnavailable("Network error connecting to GitHub search API. Try again.");
  }

  const rateLimitRemaining = response.headers.get("x-ratelimit-remaining")
    ? Number.parseInt(response.headers.get("x-ratelimit-remaining")!, 10)
    : null;

  if (response.status === 403 && rateLimitRemaining === 0) {
    const resetTime = response.headers.get("x-ratelimit-reset");
    const resetDate = resetTime ? new Date(Number.parseInt(resetTime, 10) * 1000).toLocaleTimeString() : "soon";
    throw serviceUnavailable(`GitHub API search rate limit reached. Resets at ${resetDate}. Connect GitHub for higher limits.`);
  }

  if (!response.ok) {
    const errBody = (await response.json().catch(() => ({}))) as { message?: string };
    throw serviceUnavailable(errBody.message || `GitHub search request failed with status ${response.status}.`);
  }

  const searchResult = (await response.json()) as {
    total_count: number;
    items: Array<{
      id: number;
      number: number;
      title: string;
      body: string | null;
      html_url: string;
      state: string;
      comments: number;
      reactions?: { total_count?: number; "+1"?: number };
      user?: { login: string; avatar_url: string };
      labels: Array<{ name: string; color?: string; description?: string }>;
      assignees?: Array<{ login: string; avatar_url: string }>;
      repository_url: string;
      created_at: string;
      updated_at: string;
    }>;
  };

  // 5. Transform raw GitHub items into CandidateIssues
  const candidateIssues: CandidateIssue[] = searchResult.items.map((item) => {
    const parts = item.repository_url.split("/");
    const repoName = parts[parts.length - 1];
    const repoOwner = parts[parts.length - 2];
    const fullName = `${repoOwner}/${repoName}`;

    return {
      id: item.id,
      number: item.number,
      title: item.title,
      body: item.body,
      html_url: item.html_url,
      state: item.state,
      comments: item.comments,
      reactions: item.reactions ? { total_count: item.reactions.total_count, "+1": item.reactions["+1"] } : undefined,
      user: item.user ? { login: item.user.login, avatar_url: item.user.avatar_url } : undefined,
      labels: item.labels,
      assignees: item.assignees,
      repository_owner: repoOwner,
      repository_name: repoName,
      repository_full_name: fullName,
      created_at: item.created_at,
      updated_at: item.updated_at,
    };
  });

  // 6. Resolve repository relationships
  const repoNames = candidateIssues.map((i) => i.repository_full_name!).filter(Boolean);
  const relationships = await resolveRepositoryRelationships(userId, repoNames);

  // 7. Score and rank issues
  let scored = scoreAndRankIssues(candidateIssues, profile, relationships, savedKeys);

  // 8. Filter out hidden or not-relevant feedback issues
  scored = scored.filter((issue) => {
    const issueKey = `${issue.repository_full_name}#${issue.number}`;
    return !hiddenKeys.has(issueKey);
  });

  // 9. Client-requested post-filters (difficulty & relationship filters)
  if (input.difficulty && input.difficulty !== "ALL") {
    scored = scored.filter((i) => i.estimatedDifficulty === input.difficulty);
  }

  if (input.program) {
    scored = scored.filter((i) => matchesProgram(i.labels, input.program!));
  }

  if (input.relationship && input.relationship !== "all") {
    const relMap: Record<string, ScoredIssue["repositoryRelationship"]> = {
      "my-repos": "OWNED_BY_YOU",
      contributing: "COLLABSPACE_MEMBER",
      "contributed-previously": "CONTRIBUTED_PREVIOUSLY",
      external: "EXTERNAL",
    };
    const target = relMap[input.relationship];
    if (target) {
      scored = scored.filter((i) => i.repositoryRelationship === target);
    }
  }

  // 10. Secondary sorting for AI-specific sort criteria
  if (input.sort === "best-match" || input.tab === "for-you") {
    scored.sort((a, b) => b.matchScore - a.matchScore);
  } else if (input.sort === "easiest") {
    const order = { BEGINNER: 0, INTERMEDIATE: 1, ADVANCED: 2 };
    scored.sort((a, b) => order[a.estimatedDifficulty] - order[b.estimatedDifficulty]);
  } else if (input.sort === "hardest") {
    const order = { BEGINNER: 2, INTERMEDIATE: 1, ADVANCED: 0 };
    scored.sort((a, b) => order[a.estimatedDifficulty] - order[b.estimatedDifficulty]);
  } else if (input.sort === "learning-value") {
    scored.sort((a, b) => {
      const aVal = a.recommendationCategory === "LEARN_NEW" ? 2 : a.recommendationCategory === "STRETCH_GOAL" ? 1 : 0;
      const bVal = b.recommendationCategory === "LEARN_NEW" ? 2 : b.recommendationCategory === "STRETCH_GOAL" ? 1 : 0;
      return bVal - aVal;
    });
  }

  const result = {
    items: scored,
    total: Math.max(scored.length, searchResult.total_count),
    page: input.page,
    limit: input.limit,
    tab: input.tab,
    rateLimitRemaining,
  };

  // Cache result
  cache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });

  return result;
}

export async function resolveRepositoryRelationships(
  userId: string,
  fullNames: string[]
): Promise<Map<string, "OWNED_BY_YOU" | "COLLABSPACE_MEMBER" | "CONTRIBUTED_PREVIOUSLY" | "EXTERNAL">> {
  const result = new Map<string, "OWNED_BY_YOU" | "COLLABSPACE_MEMBER" | "CONTRIBUTED_PREVIOUSLY" | "EXTERNAL">();
  if (fullNames.length === 0) return result;

  const user = await prisma.users.findUnique({
    where: { id: userId },
    select: {
      github_username: true,
      github_repository_memberships: {
        include: {
          repositories: {
            select: { full_name: true },
          },
        },
      },
    },
  });

  const memberRepoNames = new Set(
    user?.github_repository_memberships
      ?.map((m) => m.repositories?.full_name?.toLowerCase())
      .filter((name): name is string => Boolean(name))
  );

  const currentLogin = user?.github_username?.toLowerCase();

  for (const name of fullNames) {
    const lower = name.toLowerCase();
    const [owner] = lower.split("/");

    if (currentLogin && owner === currentLogin) {
      result.set(name, "OWNED_BY_YOU");
    } else if (memberRepoNames.has(lower)) {
      result.set(name, "COLLABSPACE_MEMBER");
    } else {
      result.set(name, "EXTERNAL");
    }
  }

  return result;
}
