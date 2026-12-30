import { describe, expect, it } from "vitest";
import { issuePrograms, matchesProgram } from "../../src/lib/issue-programs.js";

const labels = (...names: string[]) => names.map((name) => ({ name }));

describe("issue programs", () => {
  it.each([
    [["gsoc"], ["gsoc"]],
    [["SWoC", "bug"], ["swoc"]],
    [["swoc", "GSoC"], ["gsoc", "swoc"]],
  ])("reads explicit labels %j", (names, expected) => {
    expect(issuePrograms(labels(...names))).toEqual(expected);
  });

  it.each([["gsoc-ideas"], ["not swoc"], ["Google Summer of Code"], ["bug"]])("does not tag an issue labelled %j", (name) => {
    expect(issuePrograms(labels(name))).toEqual([]);
    expect(matchesProgram(labels(name), "untagged")).toBe(true);
  });

  it("treats missing labels as untagged", () => {
    expect(matchesProgram(null, "untagged")).toBe(true);
    expect(matchesProgram([], "gsoc")).toBe(false);
    expect(matchesProgram([], "all")).toBe(true);
  });
});
