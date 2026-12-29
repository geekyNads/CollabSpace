import { randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { encryptIntegrationCredentials } from "../../src/lib/integration-crypto.js";
import {
  addMember,
  addRepositoryMember,
  createGithubIssue,
  createGithubPullRequest,
  createGithubRepository,
  createIssueClaim,
  createUser,
  createWorkspace,
  issueAccessToken,
} from "../factories.js";
import { prisma } from "../setup.js";

const NOT_WORKSPACE_MEMBER = "You are not a member of this workspace";
const NO_PERMISSION = "You do not have permission to perform this action";
const NOT_MAINTAINER = "Only a repository maintainer can do that.";
const NO_REPOSITORY = "Repository not found or you have not joined it.";
const NO_TASK = "Task not found.";
const NO_CLAIM = "Pending task claim not found.";
const NO_PULL = "Pull request not found.";
const NO_CONTRIBUTOR = "Contributor not found.";
const NO_CODE_TASK = "Repository task not found or you have not joined its repository.";
const NO_JOB = "Architecture analysis job not found.";
const NEW_GITHUB_ID = 4242;
const GITHUB = "https://api.github.com";

type Actor = keyof Fixture["users"];
type Ids = Fixture["ids"];
type Fixture = Awaited<ReturnType<typeof createFixture>>;
type RouteCase = {
  name: string;
  method: "get" | "post" | "put" | "patch" | "delete";
  path: (ids: Ids) => string;
  body?: (ids: Ids) => object;
  // Absent for routes that name no resource: only workspace membership and role apply to those.
  denial?: [number, string];
  control: {
    actor?: Actor;
    status: number;
    calls?: (fx: Fixture) => string[];
    check: (body: any, fx: Fixture) => unknown;
  };
};

const ids = (items: Array<{ id: string }>) => items.map((item) => item.id);
const repoUrl = (fx: Fixture, suffix: string) => `${GITHUB}/repos/test-owner/${fx.repo.name}${suffix}`;
const syncCalls = (name: string) => ["contributors", "issues", "pulls"].map((part) => `GET ${GITHUB}/repos/test-owner/${name}/${part}`);
const repoPath = (i: Ids) => `/github/repositories/${i.repo}`;

const routes: RouteCase[] = [
  {
    name: "GET overview", method: "get", path: () => "/github/overview",
    control: { status: 200, check: (body, fx) => expect(ids(body.repositories).sort()).toEqual([fx.repo.id, fx.otherRepo.id].sort()) },
  },
  {
    name: "GET repositories/available", method: "get", path: () => "/github/repositories/available",
    control: { status: 200, calls: () => [`GET ${GITHUB}/user/repos`], check: (body) => expect(body.repositories[0].githubId).toBe(String(NEW_GITHUB_ID)) },
  },
  {
    name: "GET repositories", method: "get", path: () => "/github/repositories",
    control: { status: 200, check: (body, fx) => expect(ids(body.repositories).sort()).toEqual([fx.repo.id, fx.otherRepo.id].sort()) },
  },
  {
    name: "POST repositories", method: "post", path: () => "/github/repositories",
    body: () => ({ githubId: String(NEW_GITHUB_ID) }),
    control: {
      status: 201,
      calls: () => [`GET ${GITHUB}/user/repos`, ...syncCalls("new-repo")],
      check: async (body, fx) => expect(body.repository.workspace_id).toBe(fx.ids.ws),
    },
  },
  {
    name: "DELETE repository", method: "delete", path: repoPath, denial: [404, NO_REPOSITORY],
    control: { status: 204, check: async (_body, fx) => expect(await prisma.github_repositories.findUnique({ where: { id: fx.repo.id } })).toBeNull() },
  },
  {
    name: "POST repository sync", method: "post", path: (i) => `${repoPath(i)}/sync`, denial: [404, NO_REPOSITORY],
    control: { status: 200, calls: (fx) => syncCalls(fx.repo.name), check: (body, fx) => expect(body.sync.repositoryId).toBe(fx.repo.id) },
  },
  {
    name: "GET repository members", method: "get", path: (i) => `${repoPath(i)}/members`, denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body, fx) => expect(body.members.map((m: any) => m.user_id)).toContain(fx.ids.member) },
  },
  {
    name: "PATCH repository member", method: "patch", path: (i) => `${repoPath(i)}/members/${i.member}`,
    body: () => ({ canCreateIssues: true }), denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body) => expect(body.member.can_create_issues).toBe(true) },
  },
  {
    name: "DELETE repository member", method: "delete", path: (i) => `${repoPath(i)}/members/${i.member}`, denial: [404, NO_REPOSITORY],
    control: { status: 204, check: async (_body, fx) => expect(await prisma.github_repository_members.count({ where: { user_id: fx.ids.member } })).toBe(0) },
  },
  {
    name: "GET invite codes", method: "get", path: (i) => `${repoPath(i)}/invite-codes`, denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body, fx) => expect(ids(body.codes)).toEqual([fx.ids.code]) },
  },
  {
    name: "POST invite code", method: "post", path: (i) => `${repoPath(i)}/invite-codes`,
    body: () => ({ expiresInDays: 1, maxUses: 1 }), denial: [404, NO_REPOSITORY],
    control: { status: 201, check: async (_body, fx) => expect(await prisma.github_repository_invite_codes.count({ where: { repository_id: fx.repo.id } })).toBe(2) },
  },
  {
    name: "DELETE invite code", method: "delete", path: (i) => `${repoPath(i)}/invite-codes/${i.code}`, denial: [404, NO_REPOSITORY],
    control: { status: 204, check: async (_body, fx) => expect((await prisma.github_repository_invite_codes.findUnique({ where: { id: fx.ids.code } }))?.revoked_at).toBeInstanceOf(Date) },
  },
  {
    name: "GET issues", method: "get", path: () => "/github/issues",
    control: { status: 200, check: (body, fx) => expect(ids(body.items)).toContain(fx.ids.issue) },
  },
  {
    name: "GET issues?repositoryId", method: "get", path: (i) => `/github/issues?repositoryId=${i.repo}`, denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body) => expect(body.total).toBe(2) },
  },
  {
    name: "POST issue", method: "post", path: () => "/github/issues",
    body: (i) => ({ repositoryId: i.repo, title: "New task" }), denial: [404, NO_REPOSITORY],
    control: { status: 201, calls: (fx) => [`POST ${repoUrl(fx, "/issues")}`], check: (body, fx) => expect(body.issue.repository_id).toBe(fx.repo.id) },
  },
  {
    name: "GET issue", method: "get", path: (i) => `/github/issues/${i.issue}`, denial: [404, NO_TASK],
    control: { status: 200, check: (body, fx) => expect(body.issue.id).toBe(fx.ids.issue) },
  },
  {
    name: "POST issue comment", method: "post", path: (i) => `/github/issues/${i.issue}/comments`,
    body: () => ({ body: "A comment" }), denial: [404, NO_TASK],
    control: { status: 201, calls: (fx) => [`POST ${repoUrl(fx, "/issues/11/comments")}`], check: (body, fx) => expect(body.comment.issue_id).toBe(fx.ids.issue) },
  },
  {
    name: "GET issue claims", method: "get", path: (i) => `/github/issues/${i.issue}/claims`, denial: [404, NO_TASK],
    control: { status: 200, check: (body, fx) => expect(ids(body.claims)).toEqual([fx.ids.claim]) },
  },
  {
    name: "POST issue claim", method: "post", path: (i) => `/github/issues/${i.freeIssue}/claims`,
    body: () => ({}), denial: [404, NO_TASK],
    control: { actor: "contributor", status: 201, check: (body, fx) => expect(body.claim.issue_id).toBe(fx.ids.freeIssue) },
  },
  {
    name: "POST claim decision", method: "post", path: (i) => `/github/issues/${i.issue}/claims/${i.claim}/decision`,
    body: () => ({ decision: "APPROVE" }), denial: [404, NO_CLAIM],
    control: { status: 200, calls: (fx) => [`PATCH ${repoUrl(fx, "/issues/11")}`], check: (body) => expect(body.claim.status).toBe("APPROVED") },
  },
  {
    name: "POST issue resolve", method: "post", path: (i) => `/github/issues/${i.issue}/resolve`, denial: [404, NO_TASK],
    control: { status: 200, calls: (fx) => [`PATCH ${repoUrl(fx, "/issues/11")}`], check: (body, fx) => expect(body.issue.id).toBe(fx.ids.issue) },
  },
  {
    name: "GET pull-requests", method: "get", path: () => "/github/pull-requests",
    control: { status: 200, check: (body, fx) => expect(ids(body.items)).toEqual([fx.ids.pull]) },
  },
  {
    name: "GET pull-requests?repositoryId", method: "get", path: (i) => `/github/pull-requests?repositoryId=${i.repo}`, denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body, fx) => expect(ids(body.items)).toEqual([fx.ids.pull]) },
  },
  {
    name: "POST pull request merge", method: "post", path: (i) => `/github/pull-requests/${i.pull}/merge`,
    body: () => ({ method: "squash" }), denial: [404, NO_PULL],
    control: {
      status: 200,
      calls: (fx) => [`GET ${repoUrl(fx, "/pulls/31")}`, `PUT ${repoUrl(fx, "/pulls/31/merge")}`],
      check: (body, fx) => expect(body.pullRequest.id).toBe(fx.ids.pull),
    },
  },
  {
    name: "GET contributors", method: "get", path: () => "/github/contributors",
    control: { status: 200, check: (body, fx) => expect(ids(body.contributors)).toEqual([fx.ids.contributor]) },
  },
  {
    name: "GET contributors?repositoryId", method: "get", path: (i) => `/github/contributors?repositoryId=${i.repo}`, denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body, fx) => expect(ids(body.contributors)).toEqual([fx.ids.contributor]) },
  },
  {
    name: "GET contributor", method: "get", path: (i) => `/github/contributors/${i.contributor}`, denial: [404, NO_CONTRIBUTOR],
    control: { status: 200, check: (body, fx) => expect(body.contributor.id).toBe(fx.ids.contributor) },
  },
  {
    name: "GET activity", method: "get", path: () => "/github/activity",
    control: { status: 200, check: (body) => expect(body.items.map((e: any) => e.title)).toEqual(["B event"]) },
  },
  {
    name: "GET activity?repositoryId", method: "get", path: (i) => `/github/activity?repositoryId=${i.repo}`, denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body) => expect(body.total).toBe(1) },
  },
  {
    name: "GET architecture", method: "get", path: (i) => `${repoPath(i)}/architecture`, denial: [404, NO_REPOSITORY],
    control: { status: 200, check: (body, fx) => expect(body.repository.id).toBe(fx.repo.id) },
  },
  {
    // The queued job row shows the request got past the guards.
    name: "POST architecture generate", method: "post", path: (i) => `${repoPath(i)}/architecture/generate`, denial: [404, NO_REPOSITORY],
    control: {
      status: 202,
      check: async (body, fx) => {
        expect(body.reused).toBe(false);
        expect(await prisma.repo_atlas_jobs.count({ where: { repository_id: fx.repo.id, status: "QUEUED" } })).toBe(1);
      },
    },
  },
  {
    name: "POST architecture export", method: "post", path: (i) => `${repoPath(i)}/architecture/export`,
    body: () => ({ paths: ["src/a.ts"] }), denial: [404, NO_REPOSITORY],
    control: { status: 200, calls: (fx) => [`GET ${repoUrl(fx, "/contents/src/a.ts")}`], check: (body) => expect(body.files).toEqual([{ path: "src/a.ts", content: "export {};" }]) },
  },
  {
    name: "GET code links", method: "get", path: (i) => `${repoPath(i)}/issues/${i.number}/code-links`, denial: [404, NO_CODE_TASK],
    control: { status: 200, check: (body) => expect(body.links.map((l: any) => l.file_path)).toEqual(["src/linked.ts"]) },
  },
  {
    name: "PUT code links", method: "put", path: (i) => `${repoPath(i)}/issues/${i.number}/code-links`,
    body: () => ({ links: [{ moduleId: "src", filePath: "src/new.ts" }] }), denial: [404, NO_CODE_TASK],
    control: { status: 200, check: (body) => expect(body.links.map((l: any) => l.file_path)).toEqual(["src/new.ts"]) },
  },
  {
    name: "GET architecture job", method: "get", path: (i) => `/github/architecture/jobs/${i.job}`, denial: [404, NO_JOB],
    control: { status: 200, check: (body, fx) => expect(body.job.job.id).toBe(fx.ids.job) },
  },
  {
    // The fixture job is finished, so processing returns it without doing any work.
    name: "POST architecture job process", method: "post", path: (i) => `/github/architecture/jobs/${i.job}/process`, denial: [404, NO_JOB],
    control: { status: 202, check: (body, fx) => expect(body.job.id).toBe(fx.ids.job) },
  },
];

const route = (name: string) => {
  const found = routes.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`Unknown route ${name}`);
  return found;
};

async function createActor(memberships: Array<[string, "OWNER" | "ADMIN" | "MEMBER" | "VIEWER"]>) {
  const user = await createUser();
  const githubUserId = BigInt(randomBytes(5).readUIntBE(0, 5));
  await prisma.users.update({ where: { id: user.id }, data: { github_username: `gh-${githubUserId}` } });
  // Every actor has a GitHub token, so a missing guard would reach the fetch stub.
  await prisma.github_accounts.create({ data: { user_id: user.id, github_user_id: githubUserId, access_token_encrypted: encryptIntegrationCredentials({ accessToken: "test-token" }) } });
  for (const [workspaceId, role] of memberships) {
    if (role !== "OWNER") await addMember(user.id, workspaceId, role);
  }
  return user;
}

async function createTenant(label: string) {
  const owner = await createActor([]);
  const workspace = await createWorkspace(owner.id, `Workspace ${label}`);
  const repo = await createGithubRepository(workspace.id, owner.id, `${label.toLowerCase()}-repo`);
  await addRepositoryMember(repo.id, owner.id, "MAINTAINER");
  return { owner, workspace, repo };
}

async function createRepositoryContent(workspaceId: string, repositoryId: string, label: string) {
  const issue = await createGithubIssue(repositoryId, 11);
  const pull = await createGithubPullRequest(repositoryId, 31);
  const contributor = await prisma.github_contributors.create({ data: { github_user_id: BigInt(randomBytes(5).readUIntBE(0, 5)), login: `${label}-dev`, profile_url: "https://github.com/dev" } });
  await prisma.github_repository_contributors.create({ data: { repository_id: repositoryId, contributor_id: contributor.id } });
  await prisma.github_activity_events.create({ data: { workspace_id: workspaceId, repository_id: repositoryId, actor_contributor_id: contributor.id, delivery_id: randomUUID(), event_type: "issues", title: `${label} event`, occurred_at: new Date() } });
  return { issue, pull, contributor };
}

async function createFixture() {
  const a = await createTenant("A");
  const b = await createTenant("B");
  const A = a.workspace.id;
  const B = b.workspace.id;
  const otherRepo = await createGithubRepository(B, b.owner.id, "b-other-repo");
  await addRepositoryMember(otherRepo.id, b.owner.id, "MAINTAINER");

  const users = {
    outsider: a.owner,
    ownerB: b.owner,
    dual: await createActor([[A, "ADMIN"], [B, "ADMIN"]]),
    unjoined: await createActor([[B, "ADMIN"]]),
    contributor: await createActor([[B, "MEMBER"]]),
    adminContributor: await createActor([[B, "ADMIN"]]),
    memberMaintainer: await createActor([[B, "MEMBER"]]),
    viewer: await createActor([[B, "VIEWER"]]),
  };
  await addRepositoryMember(a.repo.id, users.dual.id, "MAINTAINER");
  await addRepositoryMember(b.repo.id, users.dual.id, "MAINTAINER");
  await addRepositoryMember(b.repo.id, users.contributor.id);
  await addRepositoryMember(b.repo.id, users.adminContributor.id);
  await addRepositoryMember(b.repo.id, users.memberMaintainer.id, "MAINTAINER");
  await addRepositoryMember(b.repo.id, users.viewer.id, "MAINTAINER");

  const own = await createRepositoryContent(A, a.repo.id, "A");
  const content = await createRepositoryContent(B, b.repo.id, "B");
  const freeIssue = await createGithubIssue(b.repo.id, 12);
  const claim = await createIssueClaim(content.issue.id, users.contributor.id);
  await prisma.repo_atlas_task_links.create({ data: { issue_id: content.issue.id, created_by: b.owner.id, module_id: "src", file_path: "src/linked.ts" } });
  const code = await prisma.github_repository_invite_codes.create({ data: { repository_id: b.repo.id, created_by: b.owner.id, code_hash: randomBytes(32).toString("hex") } });
  const job = await prisma.repo_atlas_jobs.create({ data: { repository_id: b.repo.id, workspace_id: B, requested_by: b.owner.id, owner_login: "test-owner", repository_name: b.repo.name, status: "FAILED", stage: "FAILED" } });

  return {
    A,
    users,
    repo: b.repo,
    otherRepo,
    issueGithubId: Number(content.issue.github_id),
    pullGithubId: Number(content.pull.github_id),
    own: { repo: a.repo.id, issue: own.issue.id, pull: own.pull.id, contributor: own.contributor.id },
    ids: {
      ws: B,
      repo: b.repo.id,
      issue: content.issue.id,
      freeIssue: freeIssue.id,
      number: content.issue.number,
      claim: claim.id,
      pull: content.pull.id,
      contributor: content.contributor.id,
      code: code.id,
      member: users.adminContributor.id,
      job: job.id,
    },
  };
}

function randomIds(ws: string): Ids {
  return { ws, repo: randomUUID(), issue: randomUUID(), freeIssue: randomUUID(), number: 999999, claim: randomUUID(), pull: randomUUID(), contributor: randomUUID(), code: randomUUID(), member: randomUUID(), job: randomUUID() };
}

async function tenantRows() {
  return Promise.all([
    prisma.github_repositories.findMany({ orderBy: { id: "asc" } }),
    prisma.github_repository_members.findMany({ orderBy: [{ repository_id: "asc" }, { user_id: "asc" }] }),
    prisma.github_repository_invite_codes.findMany({ orderBy: { id: "asc" } }),
    prisma.github_issues.findMany({ orderBy: { id: "asc" } }),
    prisma.github_issue_comments.findMany({ orderBy: { id: "asc" } }),
    prisma.github_issue_claims.findMany({ orderBy: { id: "asc" } }),
    prisma.github_pull_requests.findMany({ orderBy: { id: "asc" } }),
    prisma.repo_atlas_jobs.findMany({ orderBy: { id: "asc" } }),
    prisma.repo_atlas_task_links.findMany({ orderBy: { id: "asc" } }),
    prisma.github_notifications.findMany({ orderBy: { id: "asc" } }),
    prisma.audit_log.findMany({ orderBy: { id: "asc" } }),
  ]);
}

let fx: Fixture;

function fakeGithub(input: string | URL, init?: RequestInit) {
  const { pathname } = new URL(String(input));
  const method = init?.method ?? "GET";
  const now = new Date().toISOString();
  const issue = { id: fx.issueGithubId, number: 11, title: "Issue 11", body: null, user: {}, assignees: [], labels: [], state: "open", created_at: now, updated_at: now, closed_at: null, html_url: "https://github.com/test-owner/b-repo/issues/11" };
  const reply = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));

  if (pathname === "/user/repos") return reply([{ id: NEW_GITHUB_ID, name: "new-repo", full_name: "test-owner/new-repo", owner: { login: "test-owner" }, description: null, default_branch: "main", private: false, html_url: "https://github.com/test-owner/new-repo" }]);
  if (pathname.endsWith("/comments")) return reply({ id: 1, body: "A comment", user: {}, html_url: issue.html_url, created_at: now, updated_at: now });
  if (pathname.endsWith("/merge")) return reply({ merged: true, message: "merged" });
  if (pathname.endsWith("/pulls/31")) return reply({ ...issue, id: fx.pullGithubId, number: 31, head: { ref: "feature" }, base: { ref: "main" }, draft: false, merged: true, merged_at: now, requested_reviewers: [] });
  if (pathname.endsWith("/issues/11")) return reply(issue);
  if (pathname.endsWith("/issues") && method === "POST") return reply({ ...issue, id: 1, number: 99 }, 201);
  if (pathname.includes("/contents/")) return reply({ type: "file", encoding: "base64", size: 10, content: Buffer.from("export {};").toString("base64") });
  if (/\/(issues|pulls|contributors)$/.test(pathname)) return reply([]);
  return reply({ message: "unexpected request" }, 404);
}

const fetchStub = vi.fn(fakeGithub);
const githubCalls = () => fetchStub.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${new URL(String(url)).origin}${new URL(String(url)).pathname}`);

async function send(target: RouteCase, actor: Actor, targetIds: Ids) {
  const pending = request(app)
    [target.method](`/api/workspaces/${targetIds.ws}${target.path(targetIds)}`)
    .set("Authorization", `Bearer ${issueAccessToken(fx.users[actor].id)}`);
  const response = await (target.body ? pending.send(target.body(targetIds)) : pending);
  // requestId is new for every request, so it is left out of comparisons.
  const { requestId: _requestId, ...body } = response.body;
  return { status: response.status, body };
}

async function expectDenied(target: RouteCase, actor: Actor, targetIds: Ids, [status, message]: [number, string]) {
  const label = `${target.name} as ${actor}`;
  const before = await tenantRows();
  const response = await send(target, actor, targetIds);
  expect(response, label).toEqual({ status, body: { message } });
  expect(githubCalls(), label).toEqual([]);
  expect(await tenantRows(), label).toEqual(before);
  return response;
}

beforeEach(async () => {
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "test-integration-key-of-32-characters");
  vi.stubEnv("REDIS_URL", "");
  vi.stubGlobal("fetch", fetchStub);
  fetchStub.mockClear();
  fx = await createFixture();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each(routes)("$name isolation", (target) => {
  it("rejects an outsider the same way for a real and an unknown workspace", async () => {
    const denied = await expectDenied(target, "outsider", fx.ids, [403, NOT_WORKSPACE_MEMBER]);
    const unknown = await expectDenied(target, "outsider", randomIds(randomUUID()), [403, NOT_WORKSPACE_MEMBER]);
    expect(unknown, `${target.name} as outsider`).toEqual(denied);
  });

  const { denial } = target;
  if (denial) {
    it("hides another tenant's resource from a maintainer of both tenants", async () => {
      const denied = await expectDenied(target, "dual", { ...fx.ids, ws: fx.A }, denial);
      const unknown = await expectDenied(target, "dual", randomIds(fx.A), denial);
      expect(unknown, `${target.name} as dual`).toEqual(denied);
    });

    it("hides the repository from a workspace admin who has not joined it", async () => {
      const denied = await expectDenied(target, "unjoined", fx.ids, denial);
      const unknown = await expectDenied(target, "unjoined", randomIds(fx.ids.ws), denial);
      expect(unknown, `${target.name} as unjoined`).toEqual(denied);
    });
  }

  it("lets an authorized actor through", async () => {
    const actor = target.control.actor ?? "ownerB";
    const label = `${target.name} as ${actor}`;
    const response = await send(target, actor, fx.ids);
    expect(response.status, `${label}: ${JSON.stringify(response.body)}`).toBe(target.control.status);
    expect(githubCalls().sort(), label).toEqual((target.control.calls?.(fx) ?? []).sort());
    await target.control.check(response.body, fx);
  });
});

describe("unfiltered lists", () => {
  const read = async (actor: Actor, workspaceId: string, name: string) => {
    const response = await send(route(name), actor, { ...fx.ids, ws: workspaceId });
    expect(response.status, `${name} as ${actor}`).toBe(200);
    return response.body;
  };

  it("are empty, with zero totals, for a workspace admin who has joined no repository", async () => {
    const B = fx.ids.ws;
    expect(await read("unjoined", B, "GET overview")).toEqual({
      repositories: [],
      metrics: { openIssues: 0, closedIssues: 0, openPullRequests: 0, mergedPullRequests: 0, awaitingReview: 0, contributors: 0 },
      activity: [],
    });
    expect(await read("unjoined", B, "GET repositories")).toEqual({ repositories: [] });
    expect(await read("unjoined", B, "GET issues")).toMatchObject({ items: [], total: 0 });
    expect(await read("unjoined", B, "GET pull-requests")).toMatchObject({ items: [], total: 0 });
    expect(await read("unjoined", B, "GET contributors")).toEqual({ contributors: [] });
    expect(await read("unjoined", B, "GET activity")).toMatchObject({ items: [], total: 0 });
  });

  it("contain only the path workspace's rows for a maintainer of both tenants", async () => {
    const A = fx.A;
    const overview = await read("dual", A, "GET overview");
    expect(ids(overview.repositories)).toEqual([fx.own.repo]);
    expect(overview.metrics).toMatchObject({ openIssues: 1, openPullRequests: 1, contributors: 1 });
    expect(overview.activity.map((event: any) => event.title)).toEqual(["A event"]);
    expect(ids((await read("dual", A, "GET repositories")).repositories)).toEqual([fx.own.repo]);
    const issues = await read("dual", A, "GET issues");
    expect([ids(issues.items), issues.total]).toEqual([[fx.own.issue], 1]);
    const pulls = await read("dual", A, "GET pull-requests");
    expect([ids(pulls.items), pulls.total]).toEqual([[fx.own.pull], 1]);
    expect(ids((await read("dual", A, "GET contributors")).contributors)).toEqual([fx.own.contributor]);
    const activity = await read("dual", A, "GET activity");
    expect([activity.items.map((event: any) => event.title), activity.total]).toEqual([["A event"], 1]);
  });

  it("show a shared contributor's work only in the path workspace's joined repositories", async () => {
    // The actor joined fx.repo in B and fx.own.repo in A, but not fx.otherRepo in B.
    for (const [workspace_id, repository_id] of [[fx.A, fx.own.repo], [fx.ids.ws, fx.otherRepo.id]] as const) {
      await prisma.github_repository_contributors.create({ data: { repository_id, contributor_id: fx.ids.contributor, contribution_count: 50 } });
      await prisma.github_activity_events.create({ data: { workspace_id, repository_id, actor_contributor_id: fx.ids.contributor, delivery_id: randomUUID(), event_type: "issues", title: "Hidden event", occurred_at: new Date() } });
    }
    const repositoryIds = (contributor: any) => contributor.repositories.map((row: any) => row.repository_id);

    const list = await read("dual", fx.ids.ws, "GET contributors");
    expect(list.contributors.map(repositoryIds)).toEqual([[fx.repo.id]]);
    const profile = await read("dual", fx.ids.ws, "GET contributor");
    expect(repositoryIds(profile.contributor)).toEqual([fx.repo.id]);
    expect(profile.totals.contributions).toBe(0);
    expect(profile.activity.map((event: any) => event.title)).toEqual(["B event"]);
  });
});

const roleDenials: Array<[Actor, string, number, string]> = [
  ["contributor", "DELETE repository", 403, NO_PERMISSION],
  ["contributor", "POST repository sync", 403, NO_PERMISSION],
  ["contributor", "GET repository members", 403, NOT_MAINTAINER],
  ["contributor", "PATCH repository member", 403, NOT_MAINTAINER],
  ["contributor", "DELETE repository member", 403, NOT_MAINTAINER],
  ["contributor", "GET invite codes", 403, NOT_MAINTAINER],
  ["contributor", "POST invite code", 403, NOT_MAINTAINER],
  ["contributor", "DELETE invite code", 403, NOT_MAINTAINER],
  ["contributor", "POST claim decision", 404, NO_CLAIM],
  ["memberMaintainer", "POST repositories", 403, NO_PERMISSION],
  ["memberMaintainer", "DELETE repository", 403, NO_PERMISSION],
  ["memberMaintainer", "POST repository sync", 403, NO_PERMISSION],
  ["memberMaintainer", "POST issue resolve", 403, NO_PERMISSION],
  ["memberMaintainer", "POST pull request merge", 403, NO_PERMISSION],
  ["adminContributor", "DELETE repository", 403, NOT_MAINTAINER],
  ["adminContributor", "POST repository sync", 403, NOT_MAINTAINER],
  ["adminContributor", "POST issue resolve", 404, NO_TASK],
  ["adminContributor", "POST pull request merge", 404, NO_PULL],
  ["viewer", "POST repositories", 403, NO_PERMISSION],
  ["viewer", "DELETE repository", 403, NO_PERMISSION],
  ["viewer", "POST repository sync", 403, NO_PERMISSION],
  ["viewer", "POST issue", 403, NO_PERMISSION],
  ["viewer", "POST issue comment", 403, NO_PERMISSION],
  ["viewer", "POST issue resolve", 403, NO_PERMISSION],
  ["viewer", "POST pull request merge", 403, NO_PERMISSION],
];

describe("insufficient role", () => {
  it.each(roleDenials)("%s cannot call %s", async (actor, name, status, message) => {
    await expectDenied(route(name), actor, fx.ids, [status, message]);
  });
});

// The actor maintains both repositories, so only the parent-child check can reject these.
const mixedParents: Array<[string, string, (ids: Ids) => Partial<Ids>, keyof Ids, number, string]> = [
  ["a claim through another issue of the same repository", "POST claim decision", () => ({ issue: fx.ids.freeIssue }), "claim", 404, NO_CLAIM],
  ["an invite code through another repository", "DELETE invite code", () => ({ repo: fx.otherRepo.id }), "code", 404, "Active contributor code not found."],
  ["a member update through another repository", "PATCH repository member", () => ({ repo: fx.otherRepo.id }), "member", 404, "Repository member not found."],
  ["a member removal through another repository", "DELETE repository member", () => ({ repo: fx.otherRepo.id }), "member", 404, "Repository member not found."],
  ["an issue number's links read through another repository", "GET code links", () => ({ repo: fx.otherRepo.id }), "number", 404, NO_CODE_TASK],
  ["an issue number's links written through another repository", "PUT code links", () => ({ repo: fx.otherRepo.id }), "number", 404, NO_CODE_TASK],
];

describe("mixed parent and child identifiers", () => {
  it.each(mixedParents)("rejects %s", async (_case, name, otherParent, child, status, message) => {
    const target = route(name);
    const mixed = { ...fx.ids, ...otherParent(fx.ids) };
    const denied = await expectDenied(target, "ownerB", mixed, [status, message]);
    const unknown = await expectDenied(target, "ownerB", { ...mixed, [child]: randomIds(fx.ids.ws)[child] }, [status, message]);
    expect(unknown, `${name} as ownerB`).toEqual(denied);
  });

  it("rejects a claim through an issue of another repository", async () => {
    const issue = await createGithubIssue(fx.otherRepo.id, 22);
    await expectDenied(route("POST claim decision"), "ownerB", { ...fx.ids, issue: issue.id }, [404, NO_CLAIM]);
  });
});
