import { prisma } from "../db/prisma.js";

/** Matches the assignment rule in CONTRIBUTING.md. */
export const ASSIGNED_ISSUE_LIMIT = 2;
const RECENTLY_CLOSED_LIMIT = 5;

type Stage = "REQUESTED" | "ASSIGNED" | "PR_OPEN" | "CHANGES_REQUESTED" | "MERGED" | "CLOSED";
type NextStep = "CONNECT_GITHUB" | "NO_REPOSITORIES" | "ADDRESS_REVIEW" | "LIMIT_REACHED" | "OPEN_PR" | "WAIT_FOR_REVIEW" | "WAIT_FOR_ASSIGNMENT" | "REQUEST_ISSUE";

function nextStep(stages: Stage[], assignedCount: number): NextStep {
  if (stages.includes("CHANGES_REQUESTED")) return "ADDRESS_REVIEW";
  if (assignedCount >= ASSIGNED_ISSUE_LIMIT) return "LIMIT_REACHED";
  if (stages.includes("ASSIGNED")) return "OPEN_PR";
  if (stages.includes("PR_OPEN")) return "WAIT_FOR_REVIEW";
  if (stages.includes("REQUESTED")) return "WAIT_FOR_ASSIGNMENT";
  return "REQUEST_ISSUE";
}

export async function getContributionProgress(userId: string) {
  const user = await prisma.users.findUnique({ where: { id: userId }, select: { github_username: true } });
  const login = user?.github_username ?? null;
  const empty = { githubLogin: login, assignedCount: 0, limit: ASSIGNED_ISSUE_LIMIT, items: [] };
  if (!login) return { ...empty, nextStep: "CONNECT_GITHUB" as NextStep };

  // This route has no workspace in its path, so both memberships are checked here.
  const repositories = await prisma.github_repositories.findMany({
    where: { members: { some: { user_id: userId } }, workspaces: { workspace_members: { some: { user_id: userId } } } },
    select: { id: true },
  });
  if (!repositories.length) return { ...empty, nextStep: "NO_REPOSITORIES" as NextStep };

  const inRepositories = { repository_id: { in: repositories.map((repository) => repository.id) } };
  const assignedToUser = { assignees: { array_contains: [{ login }] } };
  const pendingClaim = { requester_id: userId, status: "PENDING" };
  const select = {
    github_id: true, number: true, title: true, state: true, html_url: true, assignees: true,
    repositories: { select: { github_id: true, full_name: true } },
    claims: { where: pendingClaim, select: { id: true } },
  };
  const [open, closed, pulls] = await Promise.all([
    prisma.github_issues.findMany({ where: { ...inRepositories, state: "open", OR: [assignedToUser, { claims: { some: pendingClaim } }] }, select, orderBy: { updated_at: "desc" } }),
    prisma.github_issues.findMany({ where: { ...inRepositories, state: "closed", ...assignedToUser }, select, orderBy: { closed_at: "desc" }, take: RECENTLY_CLOSED_LIMIT }),
    prisma.github_pull_requests.findMany({
      where: { ...inRepositories, author_login: { equals: login, mode: "insensitive" } },
      select: { number: true, html_url: true, state: true, is_merged: true, review_status: true, linked_issues: true, repositories: { select: { github_id: true } } },
      orderBy: { updated_at: "desc" },
    }),
  ]);

  // The same repository can be connected to several workspaces, so each GitHub issue is counted once.
  const seen = new Set<bigint>();
  const issues = [...open, ...closed].filter((issue) => !seen.has(issue.github_id) && seen.add(issue.github_id));
  const items = issues.map((issue) => {
    const linked = pulls.filter((pull) =>
      pull.repositories.github_id === issue.repositories.github_id &&
      Array.isArray(pull.linked_issues) && pull.linked_issues.includes(issue.number));
    const pull = linked.find((item) => item.state === "open") ?? linked.find((item) => item.is_merged);
    const assigned = (issue.assignees as Array<{ login?: string }>).some((assignee) => assignee.login === login);
    const stage: Stage =
      pull?.state === "open" ? (pull.review_status === "CHANGES_REQUESTED" ? "CHANGES_REQUESTED" : "PR_OPEN")
      : pull ? "MERGED"
      : issue.state === "closed" ? "CLOSED"
      : assigned ? "ASSIGNED"
      : "REQUESTED";
    return {
      id: String(issue.github_id),
      number: issue.number,
      title: issue.title,
      htmlUrl: issue.html_url,
      repository: issue.repositories.full_name,
      stage,
      countsTowardLimit: assigned && issue.state === "open",
      pullRequest: pull ? { number: pull.number, htmlUrl: pull.html_url } : null,
    };
  });

  const assignedCount = items.filter((item) => item.countsTowardLimit).length;
  return { githubLogin: login, assignedCount, limit: ASSIGNED_ISSUE_LIMIT, nextStep: nextStep(items.map((item) => item.stage), assignedCount), items };
}
