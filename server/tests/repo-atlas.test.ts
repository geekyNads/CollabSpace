import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "./setup.js";
import { addMember, createUser, createWorkspace, issueAccessToken } from "./factories.js";

async function repositoryFixture() {
  const maintainer = await createUser({ name: "Architecture Maintainer" });
  const member = await createUser({ name: "Architecture Contributor" });
  const nonmember = await createUser({ name: "Workspace-only Member" });
  const workspace = await createWorkspace(maintainer.id, "Architecture map tests");
  await addMember(member.id, workspace.id, "MEMBER");
  await addMember(nonmember.id, workspace.id, "MEMBER");
  const repository = await prisma.github_repositories.create({ data: {
    workspace_id: workspace.id,
    connected_by: maintainer.id,
    github_id: BigInt(970000000000 + Math.floor(Math.random() * 1000000)),
    owner_login: "repo-atlas-owner",
    name: "private-map-test",
    full_name: "repo-atlas-owner/private-map-test",
    visibility: "private",
    html_url: "https://github.com/repo-atlas-owner/private-map-test",
  } });
  await prisma.github_repository_members.create({ data: { repository_id: repository.id, user_id: maintainer.id, role: "MAINTAINER" } });
  return { maintainer, member, nonmember, workspace, repository, maintainerToken: issueAccessToken(maintainer.id), memberToken: issueAccessToken(member.id), nonmemberToken: issueAccessToken(nonmember.id) };
}

describe("RepoAtlas API access boundaries", () => {
  it("allows repository members and hides private architecture from other workspace members", async () => {
    const fixture = await repositoryFixture();
    await prisma.github_repository_members.create({ data: { repository_id: fixture.repository.id, user_id: fixture.member.id, role: "CONTRIBUTOR" } });
    const allowed = await request(app).get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`).set("Authorization", `Bearer ${fixture.memberToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.snapshot).toBeNull();

    const denied = await request(app).get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`).set("Authorization", `Bearer ${fixture.nonmemberToken}`);
    expect(denied.status).toBe(404);
  });

  it("hides a job from a user who has not joined its repository", async () => {
    const fixture = await repositoryFixture();
    const job = await prisma.repo_atlas_jobs.create({ data: { repository_id: fixture.repository.id, workspace_id: fixture.workspace.id, requested_by: fixture.maintainer.id, owner_login: fixture.repository.owner_login, repository_name: fixture.repository.name, status: "FAILED", stage: "FAILED" } });
    const denied = await request(app).get(`/api/workspaces/${fixture.workspace.id}/github/architecture/jobs/${job.id}`).set("Authorization", `Bearer ${fixture.memberToken}`);
    expect(denied.status).toBe(404);
  });

  it("serves only a stored public snapshot from the public route", async () => {
    const fixture = await repositoryFixture();
    const graph = { schemaVersion: 2, overview: "Fixture map", nodes: [], edges: [], externalDependencies: [], warnings: [], stats: { filesAnalyzed: 0, filesSkipped: 0, importCount: 0, truncated: false } };
    await prisma.repo_atlas_snapshots.create({ data: { owner_login: "public-owner", repository_name: "sample", commit_sha: "a".repeat(40), graph, warnings: [] } });
    const response = await request(app).get("/api/github/public/public-owner/sample/architecture").set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(response.status).toBe(200);
    expect(response.body.snapshot.graph.overview).toBe("Fixture map");
  });

  it("rejects malformed public repository names", async () => {
    const fixture = await repositoryFixture();
    const response = await request(app).get("/api/github/public/bad!owner/sample/architecture").set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(response.status).toBe(400);
  });

  it("persists issue-to-code links and rejects unsafe export paths", async () => {
    const fixture = await repositoryFixture();
    const issue = await prisma.github_issues.create({ data: { repository_id: fixture.repository.id, github_id: BigInt(990000000000 + Math.floor(Math.random() * 1000000)), number: 77, title: "Trace the API flow", state: "open", created_at: new Date(), updated_at: new Date(), html_url: "https://github.com/repo-atlas-owner/private-map-test/issues/77" } });
    const base = `/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}`;
    const saved = await request(app).put(`${base}/issues/${issue.number}/code-links`).set("Authorization", `Bearer ${fixture.maintainerToken}`).send({ links: [{ moduleId: "server/src", filePath: "server/src/index.ts" }] });
    expect(saved.status).toBe(200);
    expect(saved.body.links).toHaveLength(1);
    const read = await request(app).get(`${base}/issues/${issue.number}/code-links`).set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(read.body.links[0].file_path).toBe("server/src/index.ts");
    const unsafe = await request(app).post(`${base}/architecture/export`).set("Authorization", `Bearer ${fixture.maintainerToken}`).send({ paths: ["../.env"] });
    expect(unsafe.status).toBe(400);
    await prisma.github_repository_members.create({ data: { repository_id: fixture.repository.id, user_id: fixture.member.id, role: "CONTRIBUTOR" } });
    const privateExport = await request(app).post(`${base}/architecture/export`).set("Authorization", `Bearer ${fixture.memberToken}`).send({ paths: ["server/src/index.ts"] });
    expect(privateExport.status).toBe(403);
  });
});
