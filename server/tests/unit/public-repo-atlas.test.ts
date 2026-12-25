import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { matchIssueToSnapshot, normalizeBranchName } from "../../src/services/repo-atlas.service.js";
import * as repoAtlasRepo from "../../src/repositories/repo-atlas.repository.js";

describe("matchIssueToSnapshot", () => {
  const sampleGraph = {
    overview: "API and UI modules",
    nodes: [
      {
        id: "mod-auth",
        label: "Auth Service",
        description: "Handles JWT and GitHub OAuth login",
        filePaths: ["server/src/services/auth.service.ts", "server/src/routes/auth.routes.ts"],
      },
      {
        id: "mod-atlas",
        label: "RepoAtlas Diagram",
        description: "Renders interactive architecture graph",
        filePaths: ["client/src/components/repo-atlas/RepoAtlasDiagram.tsx"],
      },
    ],
  };

  it("matches relevant modules and files from issue title, body, and labels", () => {
    const matches = matchIssueToSnapshot(
      {
        title: "Fix OAuth token refresh in auth.service.ts",
        body: "JWT refresh fails when rotating tokens.",
        labels: [{ name: "security" }],
      },
      sampleGraph,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.moduleId).toBe("mod-auth");
    expect(matches[0]?.relevantFiles).toContain("server/src/services/auth.service.ts");
  });

  it("returns empty array when no snapshot nodes or no matching terms exist", () => {
    expect(
      matchIssueToSnapshot({ title: "Unrelated CSS typo", body: null, labels: [] }, sampleGraph),
    ).toEqual([]);
    expect(matchIssueToSnapshot({ title: "Fix auth", body: null, labels: [] }, null)).toEqual([]);
  });
});

describe("normalizeBranchName", () => {
  it("accepts valid branch names and rejects path traversal or invalid characters", () => {
    expect(normalizeBranchName("main")).toBe("main");
    expect(normalizeBranchName("feat/my-branch_1.0")).toBe("feat/my-branch_1.0");
    expect(normalizeBranchName("")).toBeNull();
    expect(() => normalizeBranchName("../etc")).toThrow();
    expect(() => normalizeBranchName("/main")).toThrow();
    expect(() => normalizeBranchName("branch with spaces")).toThrow();
  });
});

describe("Public Architecture routes & auth isolation", () => {
  it("allows anonymous GET /api/github/public/:owner/:name/architecture without 401", async () => {
    const snapSpy = vi.spyOn(repoAtlasRepo, "latestPublicSnapshot").mockResolvedValue(null);
    const jobSpy = vi.spyOn(repoAtlasRepo, "latestPublicJob").mockResolvedValue(null);

    const res = await request(app).get("/api/github/public/facebook/react/architecture");

    expect(res.status).toBe(200);
    expect(res.body.repository.fullName).toBe("facebook/react");
    expect(res.body.snapshot).toBeNull();
    expect(snapSpy).toHaveBeenCalledWith("facebook", "react");

    snapSpy.mockRestore();
    jobSpy.mockRestore();
  });

  it("still requires auth on personalized /api/github/discovery/* and connected workspace routes", async () => {
    const discoveryRes = await request(app).get("/api/github/discovery/profile");
    expect(discoveryRes.status).toBe(401);

    const workspaceRes = await request(app).get("/api/workspaces/w1/github/repositories/r1/architecture");
    expect(workspaceRes.status).toBe(401);
  });
});
