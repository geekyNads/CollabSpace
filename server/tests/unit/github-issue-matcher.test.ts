import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scoreAndRankIssues, type CandidateIssue, type ScoredIssue } from "../../src/services/github-issue-matcher.service.js";
import type { ContributorProfileData } from "../../src/services/github-contributor-profile.service.js";

const NOW = new Date("2026-01-31T12:00:00.000Z");
const REPO = "acme/app";
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

// Long enough to avoid the short-body beginner rule, and names no technology.
const NEUTRAL_BODY = "The page shows an outdated total. ".repeat(12);

function profile(overrides: Partial<ContributorProfileData> = {}): ContributorProfileData {
  return {
    id: "profile-1",
    userId: "user-1",
    technologies: [],
    topics: [],
    experienceLevel: "ADVANCED",
    learningGoals: [],
    preferredIssueTypes: [],
    experienceSummary: null,
    inferredFromGithub: false,
    lastSyncedAt: null,
    githubUsername: null,
    connectedRepositoriesCount: 0,
    ...overrides,
  };
}

function issue(overrides: Partial<CandidateIssue> = {}): CandidateIssue {
  return {
    id: 1,
    number: 1,
    title: "Update the total",
    body: NEUTRAL_BODY,
    html_url: `https://github.com/${REPO}/issues/1`,
    state: "open",
    comments: 0,
    labels: [],
    assignees: [],
    repository_full_name: REPO,
    created_at: daysAgo(90),
    updated_at: daysAgo(90),
    ...overrides,
  };
}

const labels = (...names: string[]) => names.map((name) => ({ name }));
const assignees = [{ login: "someone", avatar_url: "" }];

function score(
  issueOverrides: Partial<CandidateIssue> = {},
  profileOverrides: Partial<ContributorProfileData> = {},
  relationship?: ScoredIssue["repositoryRelationship"],
): ScoredIssue {
  const relationships = new Map(relationship ? [[REPO, relationship]] : []);
  return scoreAndRankIssues([issue(issueOverrides)], profile(profileOverrides), relationships, new Set())[0]!;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("technology detection", () => {
  it("combines the repository language with technologies named in the title and body", () => {
    const result = score({ language: "Elixir", title: "Move the React form", body: `Store it in PostgreSQL. ${NEUTRAL_BODY}` });
    expect(result.technologiesInvolved).toEqual(["Elixir", "React", "PostgreSQL"]);
  });

  it("lists a technology once when the language and the text both name it", () => {
    expect(score({ language: "Python", title: "Upgrade python" }).technologiesInvolved).toEqual(["Python"]);
  });

  it.each([
    ["Support Python3 and C++17", ["Python", "C++"]],
    ["Fix the C# client (Node.js)", ["C#", "Node.js"]],
    ["Port the Go service", ["Go"]],
    ["Add a golang example", ["Go"]],
  ])("detects technologies in %j", (title, expected) => {
    expect(score({ title }).technologiesInvolved).toEqual(expected);
  });

  it.each([
    ["Good category names are ongoing work", "Go"],
    ["Go to the settings page and go back", "Go"],
    ["JavaScript build fails", "Java"],
    ["Add trusted publishers", "Rust"],
    ["Reactive updates are slow", "React"],
  ])("does not read %j as %s", (title, technology) => {
    expect(score({ title }).technologiesInvolved).not.toContain(technology);
  });
});

describe("profile matching and score", () => {
  // Base for these issues: difficulty 15 + unassigned 15 = 30.
  it("adds 20 points for each matching technology, up to 40", () => {
    const technologies = ["react", "TYPESCRIPT", "Docker"];
    expect(score({ title: "React" }, { technologies }).matchScore).toBe(50);
    expect(score({ title: "React TypeScript" }, { technologies }).matchScore).toBe(70);
    expect(score({ title: "React TypeScript Docker" }, { technologies }).matchScore).toBe(70);
  });

  it("gives technologies outside the profile no points and no mention as a skill", () => {
    const result = score({ title: "Ruby and PHP" }, { technologies: ["React"] });
    expect(result.matchScore).toBe(30);
    expect(result.technologiesInvolved).toEqual(["Ruby", "PHP"]);
    expect(result.requirements).toEqual(["Open for assignment", "Read repository guidelines"]);
    expect(`${result.whyItMatches} ${result.learningValue}`).not.toMatch(/React|Ruby|PHP/);
  });

  it("gives issues that name no technology a small general score", () => {
    expect(score().matchScore).toBe(45);
  });

  it("adds 20 points for a learning goal", () => {
    const result = score({ title: "Rust parser" }, { learningGoals: ["rust"] });
    expect(result.matchScore).toBe(50);
    expect(result.recommendationCategory).toBe("LEARN_NEW");
  });

  it("adds 10 points when the difficulty matches the contributor's level", () => {
    expect(score({}, { experienceLevel: "INTERMEDIATE" }).matchScore).toBe(55);
  });

  it.each([[6, 10], [7, 5], [29, 5], [30, 0]])("scores an issue updated %i days ago with %i activity points", (days, points) => {
    expect(score({ updated_at: daysAgo(days) }).matchScore).toBe(45 + points);
  });

  it("keeps scores between 25 and 100", () => {
    expect(score({ title: "Ruby", assignees }).matchScore).toBe(25);
    const best = score(
      { title: "React TypeScript", updated_at: daysAgo(0) },
      { technologies: ["React", "TypeScript"], learningGoals: ["React"], experienceLevel: "INTERMEDIATE" },
    );
    expect(best.matchScore).toBe(100);
  });
});

describe("difficulty and category", () => {
  it.each(["good first issue", "Good-First-Issue", "docs"])("treats the label %j as a beginner signal", (label) => {
    const result = score({ labels: labels(label) });
    expect(result.estimatedDifficulty).toBe("BEGINNER");
    expect(result.recommendationCategory).toBe("GOOD_FIRST_ISSUE");
  });

  it("keeps a beginner label ahead of advanced signals", () => {
    expect(score({ labels: labels("security", "easy"), comments: 20 }).estimatedDifficulty).toBe("BEGINNER");
  });

  it.each([
    ["an advanced label", { labels: labels("Architecture") }],
    ["a very long body", { body: "a".repeat(2501) }],
    ["more than 15 comments", { comments: 16 }],
  ])("treats %s as advanced", (_name, overrides) => {
    const result = score(overrides);
    expect(result.estimatedDifficulty).toBe("ADVANCED");
    expect(result.recommendationCategory).toBe("STRETCH_GOAL");
  });

  it("estimates a short, quiet issue as beginner-friendly without claiming it has a label", () => {
    const result = score({ title: "React total", body: "Fix the total." }, { technologies: ["React"] });
    expect(result.estimatedDifficulty).toBe("BEGINNER");
    expect(result.recommendationCategory).toBe("BEGINNER_FRIENDLY");
    expect(result.whyItMatches).not.toMatch(/marked|good first issue|beginner/i);
  });

  it.each([
    ["a missing body", { body: null }],
    ["a short body with an active discussion", { body: "Fix the total.", comments: 3 }],
    ["an unrelated label", { labels: labels("bug") }],
  ])("does not call an issue beginner-friendly because of %s", (_name, overrides) => {
    expect(score(overrides).estimatedDifficulty).toBe("INTERMEDIATE");
  });

  it("recommends an advanced issue as a best match only when it is unassigned and scores above 85", () => {
    const strong = { title: "React TypeScript", labels: labels("core"), updated_at: daysAgo(0) };
    const skills = { technologies: ["React", "TypeScript"] };
    expect(score(strong, skills).recommendationCategory).toBe("BEST_MATCH");
    expect(score({ ...strong, assignees }, skills).recommendationCategory).toBe("STRETCH_GOAL");
  });
});

describe("explanations", () => {
  it("quotes the matching skill and the issue's own beginner label", () => {
    const result = score({ title: "React and Ruby", labels: labels("bug", "Starter") }, { technologies: ["React"] });
    expect(result.whyItMatches).toBe("Matches your experience in React. It is unassigned and marked 'starter', making it a prime candidate.");
    expect(result.requirements).toEqual(["Open for assignment", "Familiarity with React"]);
    expect(result.learningValue).toContain("React");
  });

  it("names only the technologies shared with the profile", () => {
    const result = score({ title: "React, Docker and Ruby" }, { technologies: ["React", "Docker", "Python"] });
    expect(result.whyItMatches).toBe("Aligns with your React and Docker background. Currently unassigned and open for PRs.");
  });

  it("names the learning goal when no current skill matches", () => {
    const result = score({ title: "Rust parser" }, { technologies: ["React"], learningGoals: ["Rust", "Kotlin"] });
    expect(result.whyItMatches).toContain("Involves Rust, which matches your learning goals.");
    expect(result.learningValue).toContain("Rust");
    expect(`${result.whyItMatches} ${result.learningValue}`).not.toMatch(/React|Kotlin/);
  });

  it("does not claim a skill because its name appears inside another word", () => {
    const result = score({ title: "Good category names in JavaScript" }, { technologies: ["Go", "Java"] });
    expect(result.whyItMatches).toBe(`Active open source issue in ${REPO}. No assignees currently assigned.`);
  });

  it("describes the contributor's relationship to the repository", () => {
    const owned = score({}, {}, "OWNED_BY_YOU");
    expect(owned.repositoryRelationship).toBe("OWNED_BY_YOU");
    expect(owned.whyItMatches).toContain("your own repository");
    expect(score({ title: "React" }, { technologies: ["React"] }, "COLLABSPACE_MEMBER").whyItMatches)
      .toBe(`You are a member of ${REPO} in CollabSpace. It uses React from your skill set.`);
    expect(score({}, {}, "COLLABSPACE_MEMBER").whyItMatches).toContain("Ready for team contribution.");
  });

  it("warns about assigned issues instead of calling them available", () => {
    const result = score({ title: "React", assignees, labels: labels("easy") }, { technologies: ["React"] });
    expect(result.isUnassigned).toBe(false);
    expect(result.whyItMatches).not.toMatch(/unassigned/i);
    expect(result.requirements[0]).toBe("Currently has assignees; verify availability");
    expect(result.blockers).toEqual(["An assignee is already attached. Confirm with maintainer before starting work."]);
  });

  it("warns about a discussion only above 10 comments", () => {
    expect(score({ comments: 10 }).blockers).toEqual([]);
    expect(score({ comments: 11 }).blockers).toEqual(["Discussion is active. Review existing comments for prior work."]);
  });
});

describe("fallbacks and order", () => {
  it("handles an empty profile and an issue with minimal data", () => {
    const result = score({
      body: null, assignees: undefined, language: null,
      repository_full_name: undefined, repository_owner: "acme", repository_name: "tools",
    });
    expect(result).toMatchObject({ matchScore: 45, technologiesInvolved: [], isUnassigned: true, repositoryRelationship: "EXTERNAL", blockers: [], isSaved: false });
    expect(result.whyItMatches).toBe("Active open source issue in acme/tools. No assignees currently assigned.");
    expect(result.learningValue).toBe("Contributing to open-source software and collaborating with maintainers.");
  });

  it("returns an empty list for no issues", () => {
    expect(scoreAndRankIssues([], profile(), new Map(), new Set())).toEqual([]);
  });

  it("marks only the saved issue as saved", () => {
    const results = scoreAndRankIssues([issue({ number: 1 }), issue({ number: 11 })], profile(), new Map(), new Set([`${REPO}#11`]));
    expect(results.map((result) => result.isSaved)).toEqual([false, true]);
  });

  // The discovery service sorts by score with a stable sort, so ties keep this order.
  it("keeps the incoming order for tied issues and does not change the input", () => {
    const input = [issue({ number: 3 }), issue({ number: 1 }), issue({ number: 2 })];
    const before = structuredClone(input);
    const results = scoreAndRankIssues(input, profile(), new Map(), new Set());
    expect(new Set(results.map((result) => result.matchScore)).size).toBe(1);
    expect(results.map((result) => result.number)).toEqual([3, 1, 2]);
    expect(input).toEqual(before);
  });
});
