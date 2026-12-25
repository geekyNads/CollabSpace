export const RESERVED_APP_SEGMENTS = new Set([
  "architecture",
  "context",
  "issues",
  "profile",
  "repositories",
  "connect",
  "auth",
  "settings",
  "api",
  "tasks",
  "login",
  "signup",
  "onboarding",
  "pull-requests",
  "contributors",
  "activity",
  "codebase",
  "workspaces",
  "projects",
  "execution",
  "delivery-health",
  "insights",
]);

const SLUG_RE = /^[A-Za-z0-9_.-]{1,100}$/;

export function isValidGithubSegment(value: string | undefined): value is string {
  return Boolean(value && SLUG_RE.test(value) && value !== "." && value !== "..");
}

export function isReservedAppSegment(value: string | undefined): boolean {
  return Boolean(value && RESERVED_APP_SEGMENTS.has(value.toLowerCase()));
}

export type ParsedGithubTarget =
  | { kind: "repo"; owner: string; repo: string; branch?: string }
  | { kind: "issue"; owner: string; repo: string; issueNumber: number };

export function parseGithubInput(raw: string): ParsedGithubTarget | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Support owner/repo#123 shorthand
  const hashIssue = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/);
  if (hashIssue) {
    const [, owner, repo, num] = hashIssue;
    const issueNumber = Number(num);
    if (isValidGithubSegment(owner) && isValidGithubSegment(repo) && Number.isSafeInteger(issueNumber) && issueNumber > 0) {
      return { kind: "issue", owner, repo, issueNumber };
    }
    return null;
  }

  // Support full GitHub URLs
  if (/^https?:\/\//i.test(trimmed) || /^github\.com\//i.test(trimmed)) {
    try {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const url = new URL(normalized);
      if (!/^(?:www\.)?github\.com$/i.test(url.hostname)) return null;
      const parts = url.pathname.split("/").filter(Boolean);
      const owner = parts[0];
      const rawRepo = parts[1]?.replace(/\.git$/i, "");
      if (!isValidGithubSegment(owner) || !isValidGithubSegment(rawRepo)) return null;

      if (parts[2] === "issues" && parts[3]) {
        const issueNumber = Number(parts[3]);
        if (Number.isSafeInteger(issueNumber) && issueNumber > 0) {
          return { kind: "issue", owner, repo: rawRepo, issueNumber };
        }
        return null;
      }

      if (parts[2] === "tree" && parts[3]) {
        return { kind: "repo", owner, repo: rawRepo, branch: parts.slice(3).join("/") };
      }

      return { kind: "repo", owner, repo: rawRepo };
    } catch {
      return null;
    }
  }

  // Support owner/repo or owner/repo/tree/branch or owner/repo/issues/123
  const parts = trimmed.replace(/^\/+|\/+$/g, "").split("/");
  if (parts.length === 2) {
    const [owner, repo] = parts;
    if (isValidGithubSegment(owner) && isValidGithubSegment(repo) && !isReservedAppSegment(owner)) {
      return { kind: "repo", owner, repo: repo.replace(/\.git$/i, "") };
    }
  }
  if (parts.length >= 4 && parts[2] === "issues") {
    const [owner, repo, , num] = parts;
    const issueNumber = Number(num);
    if (isValidGithubSegment(owner) && isValidGithubSegment(repo) && Number.isSafeInteger(issueNumber) && issueNumber > 0) {
      return { kind: "issue", owner, repo, issueNumber };
    }
  }
  if (parts.length >= 4 && parts[2] === "tree") {
    const [owner, repo] = parts;
    if (isValidGithubSegment(owner) && isValidGithubSegment(repo)) {
      return { kind: "repo", owner, repo, branch: parts.slice(3).join("/") };
    }
  }

  return null;
}

export function targetToAppPath(target: ParsedGithubTarget): string {
  const owner = encodeURIComponent(target.owner);
  const repo = encodeURIComponent(target.repo);
  if (target.kind === "issue") {
    return `/${owner}/${repo}/issues/${target.issueNumber}`;
  }
  if (target.branch) {
    return `/${owner}/${repo}/tree/${encodeURIComponent(target.branch)}`;
  }
  return `/${owner}/${repo}`;
}
