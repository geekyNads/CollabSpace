import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { DiscoveryIssue } from "../api/githubDiscovery";
import { IssueCard } from "../components/github/IssueCard";
import { ProjectPlanPanel } from "../components/github/ProjectPlanPanel";
import { applyPlan, EMPTY_PLAN, goalKeywords, loadPlan, matchPlan, parseList, savePlan, type ProjectPlan } from "../lib/projectPlan";

const issue = (overrides: Partial<DiscoveryIssue> = {}): DiscoveryIssue => ({
  id: 1, number: 1, title: "Update the total", body: null, html_url: "https://github.com/acme/app/issues/1", state: "open", comments: 0,
  labels: [], repository_owner: "acme", repository_name: "app", repository_full_name: "acme/app", created_at: "2026-01-01", updated_at: "2026-01-01",
  matchScore: 50, recommendationCategory: "BEST_MATCH", estimatedDifficulty: "BEGINNER", whyItMatches: "", technologiesInvolved: [], programs: [],
  learningValue: "", requirements: [], blockers: [], isUnassigned: true, repositoryRelationship: "EXTERNAL", ...overrides,
});
const plan = (overrides: Partial<ProjectPlan> = {}): ProjectPlan => ({ ...EMPTY_PLAN, enabled: true, ...overrides });
const full = plan({ goals: "Faster search with accessible forms", technologies: ["React", "Prisma"], difficulty: "BEGINNER", labels: ["frontend"] });

describe("project plan matching", () => {
  it("scores every part of the plan and explains it", () => {
    const match = matchPlan(issue({ title: "Accessible search forms, faster", body: "Query with Prisma.", technologiesInvolved: ["React"], labels: [{ name: "Frontend" }] }), full);
    expect(match).toEqual({ score: 100, reasons: ["Uses React, Prisma", "Mentions “faster”, “search”, “accessible” from your goals", "Labelled frontend", "Estimated as beginner"] });
  });

  it("gives partial credit for some of the technologies", () => {
    expect(matchPlan(issue({ technologiesInvolved: ["React"] }), plan({ technologies: ["React", "Prisma"] })).score).toBe(50);
  });

  it("scores only the filled-in parts", () => {
    expect(matchPlan(issue(), plan({ difficulty: "BEGINNER" })).score).toBe(100);
    expect(matchPlan(issue(), plan({ difficulty: "ADVANCED" }))).toEqual({ score: 0, reasons: [] });
  });

  it.each([
    ["Go", "Go to the settings page"],
    ["Java", "Fix the JavaScript build"],
    ["C", "Support C++ and C#"],
  ])("does not claim %s from %j", (technology, title) => {
    expect(matchPlan(issue({ title }), plan({ technologies: [technology] })).reasons).toEqual([]);
  });

  it("ignores common words in goals and accepts special characters", () => {
    expect(goalKeywords("Improve the search for users, and search more")).toEqual(["search"]);
    expect(matchPlan(issue({ title: "Use C++ (beta)" }), plan({ technologies: ["C++", "(beta"] })).score).toBe(100);
  });
});

describe("plan order", () => {
  const issues = [issue({ number: 1 }), issue({ number: 2, technologiesInvolved: ["React"] }), issue({ number: 3 })];
  const numbers = (sort: string, value: ProjectPlan) => applyPlan(issues, value, sort).map((item) => item.issue.number);

  it("puts the closest issues first and keeps the order of ties", () => {
    expect(numbers("best-match", plan({ technologies: ["React"] }))).toEqual([2, 1, 3]);
  });

  it("keeps another chosen sort but still explains matches", () => {
    const result = applyPlan(issues, plan({ technologies: ["React"] }), "recent");
    expect(result.map((item) => item.issue.number)).toEqual([1, 2, 3]);
    expect(result[1].planMatch?.score).toBe(100);
  });

  it.each([["no plan", EMPTY_PLAN], ["an empty enabled plan", plan()], ["a paused plan", { ...full, enabled: false }]])("changes nothing with %s", (_name, value) => {
    expect(applyPlan(issues, value, "best-match")).toEqual(issues.map((item) => ({ issue: item })));
  });
});

describe("saved plan", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("restores a plan only for the same account and forgets a removed one", () => {
    expect(savePlan("user-1", full)).toBe(true);
    expect(loadPlan("user-1")).toEqual(full);
    expect(loadPlan("user-2")).toEqual(EMPTY_PLAN);
    savePlan("user-1", EMPTY_PLAN);
    expect(store.size).toBe(0);
  });

  it.each(["not json", "[]", "null", '{"technologies":"React","difficulty":"HARD","labels":[1]}'])("falls back safely for damaged data %j", (value) => {
    store.set("gitcollab_project_plan:user-1", value);
    expect(loadPlan("user-1")).toEqual(EMPTY_PLAN);
  });

  it("reports when the browser blocks storage", () => {
    vi.stubGlobal("localStorage", { setItem: () => { throw new Error("blocked"); } });
    expect(savePlan("user-1", full)).toBe(false);
  });
});

describe("plan interface", () => {
  it("splits lists and drops blanks and duplicates", () => {
    expect(parseList(" React, ,react, Node.js ")).toEqual(["React", "Node.js"]);
  });

  it("shows the explanation on a card only when there is a plan match", () => {
    const card = (planMatch?: { score: number; reasons: string[] }) => renderToStaticMarkup(createElement(IssueCard, { issue: issue(), planMatch, onSelect: () => {}, onToggleSave: () => {} }));
    expect(card({ score: 75, reasons: ["Uses React"] })).toContain("Uses React.");
    expect(card({ score: 0, reasons: [] })).toContain("Nothing in this issue matches your plan.");
    expect(card()).not.toContain("project plan match");
  });

  it("offers the switch only when a plan exists", () => {
    const view = (value: ProjectPlan) => renderToStaticMarkup(createElement(ProjectPlanPanel, { plan: value, onChange: () => {} }));
    expect(view(EMPTY_PLAN)).toContain("Add plan");
    expect(view(EMPTY_PLAN)).not.toContain("checkbox");
    expect(view(full)).toContain("Match issues to my plan");
  });
});
