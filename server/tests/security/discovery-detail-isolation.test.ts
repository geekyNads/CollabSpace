import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { addMember, createUser, createWorkspace, issueAccessToken } from "../factories.js";
import { prisma } from "../setup.js";

const DETAIL = "/api/github/discovery/issues/test-owner/shared-repo/7";
const LIST = "/api/github/discovery/issues";
const REPOSITORY_PATH = "/repos/test-owner/shared-repo";
const AT = "2026-01-01T00:00:00Z";
const issue = {
  id: 7,
  number: 7,
  title: "Shared issue",
  body: "Details",
  state: "open",
  comments: 0,
  labels: [],
  assignees: [],
  user: { login: "dev", avatar_url: "" },
  html_url: "https://github.com/test-owner/shared-repo/issues/7",
  repository_url: `https://api.github.com${REPOSITORY_PATH}`,
  created_at: AT,
  updated_at: AT,
};
const notConnected = { collabSpaceRepositoryId: null, isCollabSpaceConnected: false, userIsMember: false };

function fakeGithub(input: string | URL) {
  const { pathname } = new URL(String(input));
  const bodies: Record<string, unknown> = {
    [REPOSITORY_PATH]: { language: "TypeScript" },
    [`${REPOSITORY_PATH}/issues/7`]: issue,
    [`${REPOSITORY_PATH}/issues/7/comments`]: [],
    "/search/issues": { total_count: 1, items: [issue] },
    "/user/repos": [],
  };
  return Promise.resolve(pathname in bodies ? Response.json(bodies[pathname]) : new Response(null, { status: 404 }));
}

async function createTenant() {
  const owner = await createUser();
  const workspace = await createWorkspace(owner.id);
  return { owner, workspace };
}

// The same GitHub repository, connected to one tenant and joined by its owner.
function connect({ owner, workspace }: Awaited<ReturnType<typeof createTenant>>) {
  return prisma.github_repositories.create({
    data: {
      workspace_id: workspace.id,
      connected_by: owner.id,
      github_id: 7001n,
      owner_login: "test-owner",
      name: "shared-repo",
      full_name: "test-owner/shared-repo",
      html_url: "https://github.com/test-owner/shared-repo",
      members: { create: { user_id: owner.id, role: "MAINTAINER" } },
    },
  });
}

async function get(path: string, userId: string) {
  const response = await request(app).get(path).set("Authorization", `Bearer ${issueAccessToken(userId)}`);
  const { requestId: _requestId, ...body } = response.body;
  expect(response.status, `GET ${path}: ${JSON.stringify(body)}`).toBe(200);
  return body;
}

beforeEach(() => {
  vi.stubEnv("REDIS_URL", "");
  vi.stubGlobal("fetch", vi.fn(fakeGithub));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("issue detail for a repository connected to another tenant", () => {
  it("answers the same as for a repository connected nowhere", async () => {
    const [tenantA, tenantB] = [await createTenant(), await createTenant()];
    const before = await get(DETAIL, tenantA.owner.id);
    await connect(tenantB);
    const after = await get(DETAIL, tenantA.owner.id);

    expect(before.issue.repository).toMatchObject(notConnected);
    expect(after).toEqual(before);
  });

  it("gives a member their own repository ID when another tenant connected it first", async () => {
    const [tenantA, tenantB] = [await createTenant(), await createTenant()];
    await connect(tenantB);
    const own = await connect(tenantA);

    const body = await get(DETAIL, tenantA.owner.id);

    expect(body.issue.repository).toMatchObject({ collabSpaceRepositoryId: own.id, isCollabSpaceConnected: true, userIsMember: true });
  });

  it("gives a repository member the connection", async () => {
    const tenant = await createTenant();
    const repository = await connect(tenant);

    const body = await get(DETAIL, tenant.owner.id);

    expect(body.issue.repository).toMatchObject({ collabSpaceRepositoryId: repository.id, isCollabSpaceConnected: true, userIsMember: true });
  });

  it("gives a workspace member who has not joined the repository no connection", async () => {
    const tenant = await createTenant();
    await connect(tenant);
    const colleague = await createUser();
    await addMember(colleague.id, tenant.workspace.id, "MEMBER");

    const body = await get(DETAIL, colleague.id);

    expect(body.issue.repository).toMatchObject(notConnected);
  });
});

describe("issue list for a repository connected to another tenant", () => {
  it("labels it the same as a repository connected nowhere", async () => {
    // Two users, because the list is cached per user.
    const before = await get(LIST, (await createUser()).id);
    await connect(await createTenant());
    const after = await get(LIST, (await createUser()).id);

    expect(before.items).toMatchObject([{ repositoryRelationship: "EXTERNAL" }]);
    expect(after.items).toEqual(before.items);
  });
});
