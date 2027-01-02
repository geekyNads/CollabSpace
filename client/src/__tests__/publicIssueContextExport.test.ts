import { describe, expect, it } from "vitest";
import type { PublicIssueContextResponse } from "../api/repoAtlas";
import { formatPublicIssueContextMarkdown } from "../lib/publicIssueContextExport";

const fixture: PublicIssueContextResponse = {
  repository: { owner: "demo", name: "project", fullName: "demo/project", htmlUrl: "https://github.com/demo/project",
    description: null, language: "TypeScript", defaultBranch: "main" },
  issue: { number: 12, title: "Fix [search]", body: "Reproduce the bug.\n\n# Additional detail", state: "open",
    htmlUrl: "https://github.com/demo/project/issues/12", labels: [{ name: "bug", color: null }],
    author: null, commentsCount: 0, createdAt: "2026-12-29", updatedAt: "2026-12-29" },
  architecture: { hasSnapshot: true, commitSha: "abc123456789", overview: "Generated overview",
    suggestedModules: [{ moduleId: "m1", label: "Search", description: "Possible starting point",
      matchedTerms: ["search"], relevantFiles: ["src/search.ts", "src/example_[test].ts"], score: 1 }] },
};

describe("public issue context Markdown", () => {
  it("preserves returned issue and snapshot details, clearly separating suggestions", () => {
    const markdown = formatPublicIssueContextMarkdown(fixture);
    expect(markdown).toContain("# demo/project#12: Fix \\[search\\]");
    expect(markdown).toContain(fixture.issue.htmlUrl);
    expect(markdown).toContain("Labels: bug");
    expect(markdown).toContain("> Reproduce the bug.\n> \n> # Additional detail");
    expect(markdown).toContain("abc123456789");
    expect(markdown).toContain("Repository-derived file candidates");
    expect(markdown).toContain("src/search.ts");
    expect(markdown).toContain("src/example\\_\\[test\\].ts");
    expect(markdown).toContain("Snapshot summaries (may be AI-generated)");
    expect(markdown).toContain("Possible starting point");
    expect(markdown).toContain("Generated overview");
  });

  it("does not manufacture files or suggestions when there is no snapshot", () => {
    const markdown = formatPublicIssueContextMarkdown({
      ...fixture, issue: { ...fixture.issue, body: null, labels: [] },
      architecture: { hasSnapshot: false, commitSha: null, overview: null, suggestedModules: [] },
    });
    expect(markdown).toContain("No description provided.");
    expect(markdown).toContain("Labels: None");
    expect(markdown).toContain("No Architecture snapshot available.");
    expect(markdown).not.toContain("src/");
    expect(markdown).not.toContain("Generated overview");
  });

  it("preserves empty matches without inferring filenames", () => {
    const markdown = formatPublicIssueContextMarkdown({
      ...fixture, architecture: { ...fixture.architecture, overview: null,
        suggestedModules: [{ ...fixture.architecture.suggestedModules[0], relevantFiles: [], description: "", matchedTerms: [] }] },
    });
    expect(markdown).toContain("No files returned.");
    expect(markdown).not.toContain("src/");
    expect(markdown).not.toContain("Possible starting point");
  });
});
