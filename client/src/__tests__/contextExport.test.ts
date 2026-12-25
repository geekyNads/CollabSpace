import { describe, expect, it } from "vitest";
import {
  estimateTokenCount,
  formatAsciiTree,
  formatGitingestContext,
  formatTokenCount,
  languageForPath,
  matchesGlobPatterns,
} from "../components/repo-atlas/context-export";

describe("context-export (gitingest format)", () => {
  it("formats a nested ASCII directory tree with directories before files", () => {
    const tree = formatAsciiTree(
      ["src/index.ts", "src/routes/auth.ts", "package.json"],
      "CollabSpace",
    );

    expect(tree).toBe(
      [
        "└── CollabSpace/",
        "    ├── src/",
        "    │   ├── routes/",
        "    │   │   └── auth.ts",
        "    │   └── index.ts",
        "    └── package.json",
      ].join("\n"),
    );
  });

  it("estimates and formats token counts cleanly", () => {
    expect(estimateTokenCount("")).toBe(0);
    expect(formatTokenCount(850)).toBe("850");
    expect(formatTokenCount(12_450)).toBe("12.4k");
    expect(formatTokenCount(1_250_000)).toBe("1.3M");
  });

  it("maps file extensions to fence languages", () => {
    expect(languageForPath("server/src/app.ts")).toBe("ts");
    expect(languageForPath("client/src/App.tsx")).toBe("tsx");
    expect(languageForPath("scripts/ingest.py")).toBe("python");
    expect(languageForPath("README.unknown")).toBe("");
  });

  it("matches glob patterns accurately", () => {
    expect(matchesGlobPatterns("server/tests/app.test.ts", "**/*.test.*")).toBe(true);
    expect(matchesGlobPatterns("server/src/app.ts", "**/*.test.*")).toBe(false);
    expect(matchesGlobPatterns("client/src/App.tsx", "client/**")).toBe(true);
  });

  it("formats full Gitingest-grade context package with summary, tree, and language fences", () => {
    const result = formatGitingestContext({
      repository: "piyusshhjangid/CollabSpace",
      commit: "abc1234",
      overview: "Express API + React client.",
      files: [{ path: "server/src/index.ts", content: "console.log('hi');" }],
    });

    expect(result.text).toContain("Repository: piyusshhjangid/CollabSpace");
    expect(result.text).toContain("Files analyzed: 1");
    expect(result.text).toContain("Estimated tokens: ~");
    expect(result.text).toContain("FILE: server/src/index.ts");
    expect(result.text).toContain("```ts\nconsole.log('hi');\n```");
    expect(result.estimatedTokens).toBeGreaterThan(0);
  });
});
