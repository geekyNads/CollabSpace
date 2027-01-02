import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DiscoveryIssue } from "../api/githubDiscovery";
import { IssueCard } from "../components/github/IssueCard";
import { DEFAULT_ISSUE_FILTERS, parseIssueFilterParams, serializeIssueFilterParams } from "../lib/issueFilterParams";

const issue: DiscoveryIssue = {
  id: 1, number: 1, title: "Notes for GSoC and SWoC", body: null, html_url: "https://github.com/acme/app/issues/1", state: "open", comments: 0,
  labels: [], repository_owner: "acme", repository_name: "app", repository_full_name: "acme/app", created_at: "2026-01-01", updated_at: "2026-01-01",
  matchScore: 50, recommendationCategory: "BEST_MATCH", estimatedDifficulty: "BEGINNER", whyItMatches: "", technologiesInvolved: [], programs: [],
  learningValue: "", requirements: [], blockers: [], isUnassigned: true, repositoryRelationship: "EXTERNAL",
};
const badges = (programs: DiscoveryIssue["programs"]) =>
  renderToStaticMarkup(createElement(IssueCard, { issue: { ...issue, programs }, onSelect: () => {}, onToggleSave: () => {} })).match(/>(GSoC|SWoC)<\/span>/g) ?? [];

describe("issue programs", () => {
  it("shows a badge for each program and none for an untagged issue that mentions one", () => {
    expect(badges(["gsoc", "swoc"])).toHaveLength(2);
    expect(badges([])).toHaveLength(0);
  });

  it("keeps the program in the URL with other filters and pages", () => {
    const filters = { ...DEFAULT_ISSUE_FILTERS, program: "swoc" as const, language: "Go", sort: "recent" as const, page: 3 };
    const params = serializeIssueFilterParams("for-you", filters);
    expect(params.toString()).toBe("language=Go&program=swoc&sort=recent&page=3");
    expect(parseIssueFilterParams(params).filters).toEqual(filters);
  });

  it("ignores an unknown program in a link", () => {
    expect(parseIssueFilterParams(new URLSearchParams("program=other")).filters.program).toBe("all");
  });
});
