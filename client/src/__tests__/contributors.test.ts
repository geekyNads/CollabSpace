import { describe, expect, it } from "vitest";
import type { GithubContributor } from "../api/githubPlatform";
import { contributorTotals, selectContributors, type ContributorSort } from "../lib/contributors";

const stats = (repositoryId: string, contributions: number, issues: number, prs: number, reviews: number): GithubContributor["repositories"][number] => ({
  contribution_count: contributions, issues_opened: issues, prs_opened: prs, prs_merged: 0, reviews_submitted: reviews, last_contributed_at: null,
  repositories: { id: repositoryId, full_name: `acme/${repositoryId}`, html_url: `https://github.com/acme/${repositoryId}` },
});
const person = (login: string, displayName: string | null, lastSeenAt: string, repositories: GithubContributor["repositories"]): GithubContributor => ({
  id: login, login, display_name: displayName, avatar_url: null, profile_url: `https://github.com/${login}`, github_user_id: login, user_id: null,
  first_seen_at: "2026-01-01T00:00:00.000Z", last_seen_at: lastSeenAt, repositories,
});

const people = [
  person("octocat", "Mona Lisa", "2026-12-01T00:00:00.000Z", [stats("api", 5, 9, 1, 2), stats("web", 40, 0, 0, 0)]),
  person("Hubot", null, "2026-12-03T00:00:00.000Z", [stats("api", 20, 1, 3, 2)]),
  person("devon", "Devon Octo", "2026-12-02T00:00:00.000Z", [stats("api", 10, 4, 8, 7)]),
];
const logins = (search: string, sort: ContributorSort = "active", repositoryId = "") =>
  selectContributors(people, { search, sort, repositoryId }).map(({ contributor }) => contributor.login);

describe("contributor search and sorting", () => {
  it("matches handles and display names, ignoring case, spaces and a leading @", () => {
    expect(logins("OCTO")).toEqual(["devon", "octocat"]);
    expect(logins(" @hubot ")).toEqual(["Hubot"]);
    expect(logins("mona")).toEqual(["octocat"]);
    expect(logins("nobody")).toEqual([]);
    expect(logins("")).toHaveLength(3);
  });

  it.each<[ContributorSort, string[]]>([
    ["active", ["Hubot", "devon", "octocat"]],
    ["contributions", ["octocat", "Hubot", "devon"]],
    ["issues", ["octocat", "devon", "Hubot"]],
    ["prs", ["devon", "Hubot", "octocat"]],
    ["reviews", ["devon", "Hubot", "octocat"]],
  ])("sorts by %s, breaking ties by recent activity", (sort, expected) => {
    expect(logins("", sort)).toEqual(expected);
  });

  it("uses only the selected repository for totals and sorting", () => {
    expect(contributorTotals(people[0])).toEqual({ contributions: 45, issues: 9, prs: 1, reviews: 2 });
    expect(contributorTotals(people[0], "api")).toEqual({ contributions: 5, issues: 9, prs: 1, reviews: 2 });
    expect(logins("", "contributions", "api")).toEqual(["Hubot", "devon", "octocat"]);
  });
});
