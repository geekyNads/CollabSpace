import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import * as repoAtlasRepository from "../src/repositories/repo-atlas.repository.js";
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
    const githubFetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ private: false, default_branch: "main" }), { status: 200, headers: { "content-type": "application/json" } }));
    const graph = { schemaVersion: 2, overview: "Fixture map", nodes: [], edges: [], externalDependencies: [], warnings: [], stats: { filesAnalyzed: 0, filesSkipped: 0, importCount: 0, truncated: false } };
    try {
      await prisma.repo_atlas_snapshots.create({ data: { owner_login: "public-owner", repository_name: "sample", branch_name: "main", commit_sha: "a".repeat(40), graph, warnings: [] } });
      const response = await request(app).get("/api/github/public/public-owner/sample/architecture").set("Authorization", `Bearer ${fixture.maintainerToken}`);
      expect(response.status).toBe(200);
      expect(response.body.snapshot.graph.overview).toBe("Fixture map");
    } finally {
      githubFetch.mockRestore();
    }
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

  it("protects stale-looking POSTGRES QUEUED jobs waiting on next_retry_at from legacy cleanup", async () => {
    const fixture = await repositoryFixture();
    const oldDate = new Date(Date.now() - 10 * 60 * 1000);
    const futureRetryAt = new Date(Date.now() + 60 * 60 * 1000);
    const postgresJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        active_key: `connected:${fixture.repository.id}`,
        processing_mode: "POSTGRES",
        status: "QUEUED",
        stage: "RETRYING",
        next_retry_at: futureRetryAt,
        attempt_count: 1,
        retry_limit: 4,
        created_at: oldDate,
        updated_at: oldDate,
      },
    });

    const getRes = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.job.id).toBe(postgresJob.id);
    expect(getRes.body.job.status).toBe("QUEUED");
    expect(getRes.body.job.stage).toBe("RETRYING");

    const refreshed = await prisma.repo_atlas_jobs.findUnique({ where: { id: postgresJob.id } });
    expect(refreshed?.status).toBe("QUEUED");
    expect(refreshed?.active_key).toBe(`connected:${fixture.repository.id}`);
    expect(refreshed?.next_retry_at?.toISOString()).toBe(futureRetryAt.toISOString());
    expect(refreshed?.attempt_count).toBe(1);
  });

  it("expires stale LEGACY_REDIS QUEUED jobs so they are not returned or reused as active", async () => {
    const fixture = await repositoryFixture();
    const staleDate = new Date(Date.now() - 10 * 60 * 1000);
    const staleJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        active_key: `connected:${fixture.repository.id}`,
        processing_mode: "LEGACY_REDIS",
        status: "QUEUED",
        stage: "QUEUED",
        created_at: staleDate,
      },
    });

    const getRes = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.job.id).toBe(staleJob.id);
    expect(getRes.body.job.status).toBe("FAILED");
    expect(getRes.body.job.stage).toBe("WORKER_UNAVAILABLE");
    expect(getRes.body.job.finished_at).not.toBeNull();

    const refreshed = await prisma.repo_atlas_jobs.findUnique({ where: { id: staleJob.id } });
    expect(refreshed?.active_key).toBeNull();
  });

  it("recovers expired POSTGRES RUNNING leases without marking them WORKER_UNAVAILABLE", async () => {
    const fixture = await repositoryFixture();
    const expiredLease = new Date(Date.now() - 60 * 1000);
    const job = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        active_key: `connected:${fixture.repository.id}`,
        processing_mode: "POSTGRES",
        status: "RUNNING",
        stage: "ANALYZING_FILES",
        attempt_count: 1,
        retry_limit: 4,
        lease_owner: "test-worker",
        lease_expires_at: expiredLease,
        created_at: new Date(Date.now() - 10 * 60 * 1000),
      },
    });

    const getRes = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.job.id).toBe(job.id);
    expect(getRes.body.job.status).toBe("QUEUED");
    expect(getRes.body.job.stage).toBe("RETRYING");

    const refreshed = await prisma.repo_atlas_jobs.findUnique({ where: { id: job.id } });
    expect(refreshed?.lease_owner).toBeNull();
    expect(refreshed?.lease_expires_at).toBeNull();
    expect(refreshed?.next_retry_at).not.toBeNull();
  });

  it("protects public POSTGRES jobs and expires stale LEGACY_REDIS jobs in createPublicJobUnderLimit", async () => {
    const fixture = await repositoryFixture();
    const staleDate = new Date(Date.now() - 10 * 60 * 1000);
    const activeKey = "public:pg-owner/pg-repo:main";
    const postgresJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: null,
        requested_by: fixture.maintainer.id,
        owner_login: "pg-owner",
        repository_name: "pg-repo",
        branch_name: "main",
        active_key: activeKey,
        processing_mode: "POSTGRES",
        status: "QUEUED",
        stage: "RETRYING",
        next_retry_at: new Date(Date.now() + 60 * 60 * 1000),
        created_at: staleDate,
        updated_at: staleDate,
      },
    });

    const reusedResult = await repoAtlasRepository.createPublicJobUnderLimit({
      userId: fixture.maintainer.id,
      rateLimitKey: fixture.maintainer.id,
      owner: "pg-owner",
      name: "pg-repo",
      branch: "main",
      geminiConsent: false,
      since: new Date(Date.now() - 60 * 60 * 1000),
      limit: 5,
    });
    expect(reusedResult.reused).toBe(true);
    expect(reusedResult.job?.id).toBe(postgresJob.id);

    const legacyActiveKey = "public:legacy-owner/legacy-repo:main";
    const legacyJob = await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: null,
        requested_by: fixture.maintainer.id,
        owner_login: "legacy-owner",
        repository_name: "legacy-repo",
        branch_name: "main",
        active_key: legacyActiveKey,
        processing_mode: "LEGACY_REDIS",
        status: "QUEUED",
        stage: "QUEUED",
        created_at: staleDate,
      },
    });

    const replacedResult = await repoAtlasRepository.createPublicJobUnderLimit({
      userId: fixture.maintainer.id,
      rateLimitKey: fixture.maintainer.id,
      owner: "legacy-owner",
      name: "legacy-repo",
      branch: "main",
      geminiConsent: false,
      since: new Date(Date.now() - 60 * 60 * 1000),
      limit: 5,
    });
    expect(replacedResult.reused).toBe(false);
    expect(replacedResult.job?.processing_mode).toBe("POSTGRES");

    const expiredLegacy = await prisma.repo_atlas_jobs.findUnique({ where: { id: legacyJob.id } });
    expect(expiredLegacy?.status).toBe("FAILED");
    expect(expiredLegacy?.stage).toBe("WORKER_UNAVAILABLE");
    expect(expiredLegacy?.active_key).toBeNull();
  });

  it("allows retrying after a failed job by creating a new POSTGRES job", async () => {
    const fixture = await repositoryFixture();
    await prisma.repo_atlas_jobs.create({
      data: {
        repository_id: fixture.repository.id,
        workspace_id: fixture.workspace.id,
        requested_by: fixture.maintainer.id,
        owner_login: fixture.repository.owner_login,
        repository_name: fixture.repository.name,
        status: "FAILED",
        stage: "FAILED",
        error_message: "Temporary worker failure",
        finished_at: new Date(),
      },
    });

    const response = await request(app)
      .post(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/architecture/generate`)
      .set("Authorization", `Bearer ${fixture.maintainerToken}`)
      .send({ mode: "STATIC" });
    expect(response.status).toBe(202);
    expect(response.body.reused).toBe(false);
    expect(response.body.job.status).toBe("QUEUED");
    expect(response.body.job.processing_mode).toBe("POSTGRES");
  });
});
