import { describe, expect, it } from "vitest";
import {
  DEFAULT_ISSUE_FILTERS,
  parseIssueFilterParams,
  serializeIssueFilterParams,
} from "../lib/issueFilterParams";

describe("issueFilterParams", () => {
  it("parses an empty query string to the defaults", () => {
    const { tab, filters } = parseIssueFilterParams(new URLSearchParams());
    expect(tab).toBe("for-you");
    expect(filters).toEqual(DEFAULT_ISSUE_FILTERS);
  });

  it("omits defaults when serializing, so reset clears the params", () => {
    expect(serializeIssueFilterParams("for-you", { ...DEFAULT_ISSUE_FILTERS }).toString()).toBe("");
    // Reset keeps the current tab; a non-default tab is the only param left.
    expect(
      serializeIssueFilterParams("explore", { ...DEFAULT_ISSUE_FILTERS, tab: "explore" }).toString(),
    ).toBe("tab=explore");
  });

  it("maps the search query to the q param", () => {
    const params = serializeIssueFilterParams("explore", {
      ...DEFAULT_ISSUE_FILTERS,
      query: "react hooks",
      language: "TypeScript",
      difficulty: "BEGINNER",
    });
    expect(params.get("q")).toBe("react hooks");
    expect(params.get("language")).toBe("TypeScript");
    expect(params.get("difficulty")).toBe("BEGINNER");
    expect(params.get("tab")).toBe("explore");

    const { filters } = parseIssueFilterParams(new URLSearchParams("q=react+hooks"));
    expect(filters.query).toBe("react hooks");
  });

  it("round-trips non-default filters through serialize and parse", () => {
    const filters = {
      ...DEFAULT_ISSUE_FILTERS,
      tab: "unassigned" as const,
      query: "docs",
      language: "Python",
      label: "good first issue",
      difficulty: "INTERMEDIATE" as const,
      assignment: "unassigned" as const,
      relationship: "external" as const,
      sort: "recent" as const,
      page: 3,
      limit: 50,
    };
    const parsed = parseIssueFilterParams(serializeIssueFilterParams("unassigned", filters));
    expect(parsed.tab).toBe("unassigned");
    expect(parsed.filters).toEqual(filters);
  });

  it("falls back to defaults for invalid tab, difficulty, sort, and page", () => {
    const { tab, filters } = parseIssueFilterParams(
      new URLSearchParams("tab=nope&difficulty=HARD&sort=random&page=0&assignment=me&relationship=near"),
    );
    expect(tab).toBe("for-you");
    expect(filters.difficulty).toBe("ALL");
    expect(filters.sort).toBe("best-match");
    expect(filters.page).toBe(1);
    expect(filters.assignment).toBe("all");
    expect(filters.relationship).toBe("all");
  });

  it("falls back for non-numeric and fractional pages", () => {
    expect(parseIssueFilterParams(new URLSearchParams("page=abc")).filters.page).toBe(1);
    expect(parseIssueFilterParams(new URLSearchParams("page=2.5")).filters.page).toBe(1);
    expect(parseIssueFilterParams(new URLSearchParams("page=-2")).filters.page).toBe(1);
    expect(parseIssueFilterParams(new URLSearchParams("page=4")).filters.page).toBe(4);
  });

  it("accepts a lowercase difficulty in a shared link", () => {
    expect(parseIssueFilterParams(new URLSearchParams("difficulty=beginner")).filters.difficulty).toBe(
      "BEGINNER",
    );
  });
});
