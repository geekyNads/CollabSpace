import { prisma } from "../db/prisma.js";
import { getGithubAccessToken } from "./github-oauth.service.js";
import { notFound, serviceUnavailable } from "../lib/AppError.js";
import { getUserSavedIssueKeys } from "./github-saved-issues.service.js";

export interface IssueDetailResponse {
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
  labels: Array<{ name: string; color?: string | null | undefined; description?: string | null | undefined }>;
  assignees: Array<{ login: string; avatar_url: string }>;
  repository: {
    owner: string;
    name: string;
    fullName: string;
    htmlUrl: string;
    description: string | null;
    language: string | null;
    stargazersCount?: number | undefined;
    openIssuesCount?: number | undefined;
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

export async function getIssueDetailAndContributionPrep(
  userId: string,
  owner: string,
  repo: string,
  issueNumber: number
): Promise<IssueDetailResponse> {
  let token: string | null = null;
  try {
    token = await getGithubAccessToken(userId);
  } catch {
    token = process.env.GITHUB_FALLBACK_TOKEN || process.env.GITHUB_TOKEN || null;
  }

  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "User-Agent": "CollabSpace",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  // 1. Fetch Issue & Comments concurrently from GitHub
  const [issueRes, commentsRes, repoRes] = await Promise.all([
    fetch(`https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}`, { headers }),
    fetch(`https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=15`, { headers }),
    fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers }),
  ]);

  if (issueRes.status === 404) throw notFound("Issue not found on GitHub.");
  if (!issueRes.ok) throw serviceUnavailable(`GitHub request failed (${issueRes.status}).`);

  const issueData = (await issueRes.json()) as {
    id: number;
    number: number;
    title: string;
    body: string | null;
    state: string;
    html_url: string;
    comments: number;
    labels: Array<{ name: string; color?: string; description?: string }>;
    assignees: Array<{ login: string; avatar_url: string }>;
    user: { login: string; avatar_url: string };
    created_at: string;
    updated_at: string;
  };

  const commentsData = commentsRes.ok
    ? ((await commentsRes.json()) as Array<{
        id: number;
        user: { login: string; avatar_url: string };
        body: string;
        created_at: string;
      }>)
    : [];

  const repoData = repoRes.ok
    ? ((await repoRes.json()) as {
        description?: string | null;
        language?: string | null;
        stargazers_count?: number;
        open_issues_count?: number;
      })
    : {};

  // 2. Check CollabSpace repository connection & membership
  const fullName = `${owner}/${repo}`;
  const collabRepo = await prisma.github_repositories.findFirst({
    where: { full_name: { equals: fullName, mode: "insensitive" }, members: { some: { user_id: userId } } },
    select: {
      id: true,
      members: {
        where: { user_id: userId },
        select: { role: true },
      },
    },
  });

  const savedKeys = await getUserSavedIssueKeys(userId);
  const issueKey = `${fullName}#${issueNumber}`;

  // 3. Generate grounded AI Contribution Preparation
  const bodyText = (issueData.body || "").toLowerCase();
  const titleText = issueData.title.toLowerCase();
  const labelNames = (issueData.labels || []).map((l) => l.name.toLowerCase());
  const isBug = labelNames.some((l) => l.includes("bug")) || titleText.includes("bug") || titleText.includes("fix");
  const isDoc = labelNames.some((l) => l.includes("doc")) || titleText.includes("doc");
  const isFeature = labelNames.some((l) => l.includes("feature") || l.includes("enhancement"));

  const suggestedFirstSteps: string[] = [];
  const technicalRequirements: string[] = [];
  const questionsToClarify: string[] = [];
  const potentialAreas: string[] = [];

  // Suggest steps based on issue type
  if (isBug) {
    suggestedFirstSteps.push(`Fork the repository and reproduce the issue locally with a minimal reproduction case.`);
    suggestedFirstSteps.push(`Write a failing test case that captures the bug behavior before writing the fix.`);
    suggestedFirstSteps.push(`Inspect recent commits and pull requests that touched the relevant subsystem.`);
  } else if (isDoc) {
    suggestedFirstSteps.push(`Locate the relevant documentation files or markdown files in the repository.`);
    suggestedFirstSteps.push(`Verify the current documentation wording and draft the clarified text.`);
    suggestedFirstSteps.push(`Run any documentation preview or linter tools specified in the contributing guide.`);
  } else if (isFeature) {
    suggestedFirstSteps.push(`Read CONTRIBUTING.md and verify if an RFC or maintainer discussion is required first.`);
    suggestedFirstSteps.push(`Draft a minimal implementation plan and verify existing abstractions.`);
    suggestedFirstSteps.push(`Check for similar existing features or tests to follow established patterns.`);
  } else {
    suggestedFirstSteps.push(`Review the issue description and read recent maintainer comments.`);
    suggestedFirstSteps.push(`Set up the local development environment and run the test suite to ensure tests pass.`);
    suggestedFirstSteps.push(`Create a feature branch for your changes.`);
  }

  // Technical requirements grounded in repo & labels
  if (repoData.language) {
    technicalRequirements.push(`Proficiency in ${repoData.language}.`);
  }
  if (bodyText.includes("api") || titleText.includes("api")) {
    technicalRequirements.push(`Understanding of API contracts and error handling.`);
  }
  if (bodyText.includes("test") || labelNames.some((l) => l.includes("test"))) {
    technicalRequirements.push(`Unit or integration test coverage.`);
  }

  // Questions to clarify
  if (issueData.comments === 0) {
    questionsToClarify.push(`Confirm with the maintainer if they are open to an external PR for this issue.`);
  } else {
    questionsToClarify.push(`Confirm if anyone has already started working on a fix to prevent duplicate effort.`);
  }
  questionsToClarify.push(`Clarify any specific backward compatibility or breaking change concerns.`);

  // Detect file mentions or directory hints from issue body
  const fileRegex = /([a-zA-Z0-9_\-\.\/]+\.(?:ts|tsx|js|jsx|py|go|rs|java|md|json|yml|yaml))/g;
  const matches = (issueData.body || "").match(fileRegex);
  if (matches && matches.length > 0) {
    const uniqueFiles = Array.from(new Set(matches)).slice(0, 5);
    potentialAreas.push(...uniqueFiles);
  } else if (repoData.language) {
    potentialAreas.push(`Source files related to ${repoData.language} entry points and tests.`);
  }

  const summary = `${isBug ? "Bug fix" : isFeature ? "Feature enhancement" : isDoc ? "Documentation update" : "Issue contribution"} for ${fullName}: "${issueData.title}".`;

  return {
    id: issueData.id,
    number: issueData.number,
    title: issueData.title,
    body: issueData.body,
    state: issueData.state,
    html_url: issueData.html_url,
    comments: issueData.comments,
    commentsList: commentsData.map((c) => ({
      id: c.id,
      author: { login: c.user?.login || "unknown", avatar_url: c.user?.avatar_url || "" },
      body: c.body,
      created_at: c.created_at,
    })),
    labels: issueData.labels || [],
    assignees: issueData.assignees || [],
    repository: {
      owner,
      name: repo,
      fullName,
      htmlUrl: `https://github.com/${fullName}`,
      description: repoData.description || null,
      language: repoData.language || null,
      stargazersCount: repoData.stargazers_count,
      openIssuesCount: repoData.open_issues_count,
      collabSpaceRepositoryId: collabRepo?.id || null,
      isCollabSpaceConnected: Boolean(collabRepo),
      userIsMember: Boolean(collabRepo?.members && collabRepo.members.length > 0),
    },
    author: {
      login: issueData.user?.login || "unknown",
      avatar_url: issueData.user?.avatar_url || "",
    },
    created_at: issueData.created_at,
    updated_at: issueData.updated_at,
    isSaved: savedKeys.has(issueKey),
    contributionPrep: {
      summary,
      suggestedFirstSteps,
      technicalRequirements,
      questionsToClarify,
      potentialAreas,
    },
  };
}
