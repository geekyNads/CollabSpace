import type { GithubContributor } from "../api/githubPlatform";

export const CONTRIBUTOR_SORTS = [
  { value: "active", label: "Most recently active" },
  { value: "contributions", label: "Total contributions" },
  { value: "issues", label: "Tasks opened" },
  { value: "prs", label: "Pull requests" },
  { value: "reviews", label: "Reviews" },
] as const;

export type ContributorSort = (typeof CONTRIBUTOR_SORTS)[number]["value"];

// The API returns stats for every repository in the workspace, even when the list is filtered to one.
export function contributorTotals(contributor: GithubContributor, repositoryId = "") {
  const totals = { contributions: 0, issues: 0, prs: 0, reviews: 0 };
  for (const item of contributor.repositories) {
    if (repositoryId && item.repositories.id !== repositoryId) continue;
    totals.contributions += item.contribution_count;
    totals.issues += item.issues_opened;
    totals.prs += item.prs_opened;
    totals.reviews += item.reviews_submitted;
  }
  return totals;
}

export function selectContributors(contributors: GithubContributor[], options: { search: string; sort: ContributorSort; repositoryId?: string }) {
  const { search, sort, repositoryId } = options;
  const term = search.trim().replace(/^@/, "").toLowerCase();
  return contributors
    .filter(({ login, display_name }) => login.toLowerCase().includes(term) || display_name?.toLowerCase().includes(term))
    .map((contributor) => ({ contributor, totals: contributorTotals(contributor, repositoryId) }))
    .sort((a, b) => {
      const byActivity = Date.parse(b.contributor.last_seen_at) - Date.parse(a.contributor.last_seen_at);
      return sort === "active" ? byActivity : b.totals[sort] - a.totals[sort] || byActivity;
    });
}
