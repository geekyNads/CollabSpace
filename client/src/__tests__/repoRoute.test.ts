import { describe, expect, it } from "vitest";
import {
  isReservedAppSegment,
  isValidGithubSegment,
  parseGithubInput,
  targetToAppPath,
} from "../lib/repoRoute";

describe("repoRoute", () => {
  it("reserves application routes from being treated as GitHub owners", () => {
    expect(isReservedAppSegment("issues")).toBe(true);
    expect(isReservedAppSegment("Profile")).toBe(true);
    expect(isReservedAppSegment("context")).toBe(true);
    expect(isReservedAppSegment("facebook")).toBe(false);
  });

  it("validates GitHub owner and repository slugs with dots, hyphens, and underscores", () => {
    expect(isValidGithubSegment("vercel")).toBe(true);
    expect(isValidGithubSegment("next.js")).toBe(true);
    expect(isValidGithubSegment("my_org-1")).toBe(true);
    expect(isValidGithubSegment("..")).toBe(false);
    expect(isValidGithubSegment("a/b")).toBe(false);
  });

  it("parses owner/repo, full GitHub URLs, tree URLs, and issue URLs", () => {
    expect(parseGithubInput("facebook/react")).toEqual({
      kind: "repo",
      owner: "facebook",
      repo: "react",
    });
    expect(parseGithubInput("https://github.com/vercel/next.js")).toEqual({
      kind: "repo",
      owner: "vercel",
      repo: "next.js",
    });
    expect(parseGithubInput("https://github.com/microsoft/vscode/tree/main")).toEqual({
      kind: "repo",
      owner: "microsoft",
      repo: "vscode",
      branch: "main",
    });
    expect(parseGithubInput("https://github.com/facebook/react/issues/42")).toEqual({
      kind: "issue",
      owner: "facebook",
      repo: "react",
      issueNumber: 42,
    });
    expect(parseGithubInput("facebook/react#42")).toEqual({
      kind: "issue",
      owner: "facebook",
      repo: "react",
      issueNumber: 42,
    });
    expect(parseGithubInput("issues/my-repo")).toBeNull();
  });

  it("builds clean app paths", () => {
    expect(targetToAppPath({ kind: "repo", owner: "vercel", repo: "next.js" })).toBe("/vercel/next.js");
    expect(targetToAppPath({ kind: "issue", owner: "facebook", repo: "react", issueNumber: 42 })).toBe(
      "/facebook/react/issues/42",
    );
  });
});
