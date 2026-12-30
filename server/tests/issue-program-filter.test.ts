import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "./setup.js";
import { createUser, issueAccessToken } from "./factories.js";

const now = "2026-01-01T00:00:00.000Z";
const FIXTURES = [
  { number: 1, title: "Add search", labels: ["GSoC"] },
  { number: 2, title: "Fix login", labels: ["swoc", "good first issue"] },
  { number: 3, title: "Ideas for GSoC and SWoC students", labels: ["gsoc-ideas"] },
];
const searches: string[] = [];
let userId: string;

const search = async (params: Record<string, string>) => {
  const response = await request(app).get("/api/github/discovery/issues").query(params).set("Authorization", `Bearer ${issueAccessToken(userId)}`);
  return { body: response.body, numbers: response.body.items?.map((item: { number: number }) => item.number) };
};

beforeEach(async () => {
  userId = (await createUser()).id;
  searches.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    searches.push(new URL(url).searchParams.get("q")!);
    // Returns every fixture, so results also prove that the server checks labels itself.
    const items = FIXTURES.map((issue) => ({
      id: issue.number, number: issue.number, title: issue.title, body: null, html_url: "https://github.com/acme/app", state: "open", comments: 0,
      labels: issue.labels.map((name) => ({ name })), assignees: [], repository_url: "https://api.github.com/repos/acme/app", created_at: now, updated_at: now,
    }));
    return new Response(JSON.stringify({ total_count: items.length, items }));
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("program filter", () => {
  it.each([
    ["gsoc", [1], "label:gsoc"],
    ["swoc", [2], "label:swoc"],
    ["untagged", [3], "-label:gsoc -label:swoc"],
  ])("returns only %s issues", async (program, numbers, query) => {
    const result = await search({ tab: "explore", program });
    expect(result.numbers).toEqual(numbers);
    expect(searches[0]).toBe(`is:issue is:open ${query}`);
  });

  it("returns every issue with its programs when no program is chosen", async () => {
    const result = await search({ tab: "explore", sort: "updated" });
    expect(result.body.items.map((item: { programs: string[] }) => item.programs)).toEqual([["gsoc"], ["swoc"], []]);
    expect(searches[0]).not.toContain("label:");
  });

  it("combines with text, language, label, sort and page", async () => {
    await search({ tab: "explore", program: "swoc", query: "login", language: "Go", label: "bug", sort: "updated", page: "2" });
    expect(searches[0]).toBe('is:issue is:open language:"Go" label:"bug" label:swoc login');
    expect(vi.mocked(fetch).mock.calls[0]![0]).toMatch(/page=2.*sort=updated/);
  });

  it("does not reuse cached results for a different difficulty", async () => {
    expect((await search({ tab: "explore", program: "swoc", difficulty: "BEGINNER" })).numbers).toEqual([2]);
    expect((await search({ tab: "explore", program: "swoc", difficulty: "ADVANCED" })).numbers).toEqual([]);
  });

  it("filters saved issues before paging and keeps other users' issues out", async () => {
    const other = (await createUser()).id;
    const save = (owner: string, number: number, labels: string[]) => prisma.github_saved_issues.create({
      data: {
        user_id: owner, issue_key: `acme/app#${number}`, repository_owner: "acme", repository_name: "app", repository_full_name: "acme/app", number,
        title: `Issue ${number}`, html_url: "https://github.com/acme/app", labels: labels.map((name) => ({ name })), created_at: new Date(Date.UTC(2026, 0, number)),
      },
    });
    for (const [number, labels] of [[1, ["SWoC"]], [2, ["gsoc"]], [3, ["swoc"]], [4, []], [5, ["swoc"]]] as Array<[number, string[]]>) await save(userId, number, labels);
    await save(other, 9, ["swoc"]);

    const first = await search({ tab: "saved", program: "swoc", limit: "2" });
    expect(first.numbers).toEqual([5, 3]);
    expect(first.body.total).toBe(3);
    expect((await search({ tab: "saved", program: "swoc", limit: "2", page: "2" })).numbers).toEqual([1]);
    expect((await search({ tab: "saved", program: "untagged" })).numbers).toEqual([4]);
    expect((await search({ tab: "saved" })).body.total).toBe(5);
  });
});
