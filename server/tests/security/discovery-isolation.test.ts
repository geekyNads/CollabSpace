import { createHash, randomBytes, randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { encryptIntegrationCredentials } from "../../src/lib/integration-crypto.js";
import { createGithubRepository, createUser, createWorkspace, issueAccessToken } from "../factories.js";
import { prisma } from "../setup.js";

const ISSUE_KEY = "test-owner/open-repo#5";
const BRANCH_SHA = "b".repeat(40);
const GITHUB = "https://api.github.com";

const savedIssue = {
  issue_key: ISSUE_KEY,
  repository_owner: "test-owner",
  repository_name: "open-repo",
  repository_full_name: "test-owner/open-repo",
  number: 5,
  title: "Alice's saved issue",
  html_url: "https://github.com/test-owner/open-repo/issues/5",
};
const profileInput = (technologies: string[]) => ({
  technologies,
  topics: [],
  experience_level: "BEGINNER",
  learning_goals: [],
  preferred_issue_types: [],
});

function fakeGithub(input: string | URL) {
  const { pathname } = new URL(String(input));
  const now = new Date().toISOString();
  const issue = { id: 5, number: 5, title: "Open issue", body: "Details", state: "open", comments: 0, labels: [], assignees: [], user: { login: "dev", avatar_url: "" }, html_url: savedIssue.html_url, repository_url: `${GITHUB}/repos/test-owner/open-repo`, created_at: now, updated_at: now };
  const reply = (body: unknown) => Promise.resolve(Response.json(body));

  if (pathname === "/search/issues") return reply({ total_count: 1, items: [issue] });
  if (pathname === "/user/repos") return reply([{ language: "Rust", topics: [] }]);
  if (pathname.endsWith("/comments")) return reply([]);
  if (pathname.endsWith("/issues/5")) return reply(issue);
  if (pathname.endsWith("/branches/main")) return reply({ commit: { sha: BRANCH_SHA } });
  return reply({ private: false, default_branch: "main", language: "TypeScript" });
}

const fetchStub = vi.fn(fakeGithub);
const githubCalls = () => fetchStub.mock.calls.map(([url]) => `${new URL(String(url)).origin}${new URL(String(url)).pathname}`);

async function createGithubUser() {
  const user = await createUser();
  const githubUserId = BigInt(randomBytes(5).readUIntBE(0, 5));
  await prisma.users.update({ where: { id: user.id }, data: { github_username: `gh-${githubUserId}` } });
  await prisma.github_accounts.create({ data: { user_id: user.id, github_user_id: githubUserId, access_token_encrypted: encryptIntegrationCredentials({ accessToken: "test-token" }) } });
  return user;
}

type User = Awaited<ReturnType<typeof createGithubUser>>;
let alice: User;
let bob: User;

async function send(method: "get" | "post" | "put" | "patch" | "delete", path: string, user?: User, body?: object) {
  let pending = request(app)[method](`/api${path}`);
  if (user) pending = pending.set("Authorization", `Bearer ${issueAccessToken(user.id)}`);
  const response = await (body ? pending.send(body) : pending);
  // requestId is new for every request, so it is left out of comparisons.
  const { requestId: _requestId, ...rest } = response.body;
  return { status: response.status, body: rest };
}

// A user without a stored profile gets one built from GitHub on first use, hence /user/repos.
const discoveryRoutes: Array<{
  name: string;
  method: "get" | "post" | "put" | "delete";
  path: string;
  body?: object;
  status: number;
  calls?: string[];
  check: (body: any) => unknown;
}> = [
  { name: "GET discovery/issues", method: "get", path: "/github/discovery/issues", status: 200, calls: [`${GITHUB}/search/issues`, `${GITHUB}/user/repos`], check: (body) => expect(body.items).toHaveLength(1) },
  { name: "GET discovery/profile", method: "get", path: "/github/discovery/profile", status: 200, calls: [`${GITHUB}/user/repos`], check: (body) => expect(body.profile.userId).toBe(alice.id) },
  { name: "PUT discovery/profile", method: "put", path: "/github/discovery/profile", body: profileInput(["Haskell"]), status: 200, check: (body) => expect(body.profile.technologies).toEqual(["Haskell"]) },
  { name: "POST discovery/profile/sync", method: "post", path: "/github/discovery/profile/sync", status: 200, calls: [`${GITHUB}/user/repos`], check: (body) => expect(body.profile.technologies).toEqual(["Rust"]) },
  {
    name: "GET discovery/issues/:owner/:repo/:number", method: "get", path: "/github/discovery/issues/test-owner/open-repo/5", status: 200,
    calls: ["/issues/5", "/issues/5/comments", ""].map((suffix) => `${GITHUB}/repos/test-owner/open-repo${suffix}`),
    check: (body) => expect(body.issue.title).toBe("Open issue"),
  },
  { name: "GET discovery/saved", method: "get", path: "/github/discovery/saved", status: 200, check: (body) => expect(body.total).toBe(0) },
  { name: "POST discovery/saved", method: "post", path: "/github/discovery/saved", body: savedIssue, status: 201, check: (body) => expect(body.saved.user_id).toBe(alice.id) },
  { name: "DELETE discovery/saved/:issueKey", method: "delete", path: `/github/discovery/saved/${encodeURIComponent(ISSUE_KEY)}`, status: 204, check: (body) => expect(body).toEqual({}) },
  { name: "POST discovery/feedback", method: "post", path: "/github/discovery/feedback", body: { issue_key: ISSUE_KEY, feedback_type: "THUMBS_UP" }, status: 201, check: (body) => expect(body.feedback.user_id).toBe(alice.id) },
];

async function discoveryRows() {
  return Promise.all([
    prisma.github_saved_issues.findMany(),
    prisma.github_issue_feedback.findMany(),
    prisma.github_user_contributor_profiles.findMany(),
  ]);
}

beforeEach(async () => {
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "test-integration-key-of-32-characters");
  vi.stubEnv("REDIS_URL", "");
  vi.stubGlobal("fetch", fetchStub);
  fetchStub.mockClear();
  alice = await createGithubUser();
  bob = await createGithubUser();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each(discoveryRoutes)("$name access", (route) => {
  it("rejects anonymous callers", async () => {
    const before = await discoveryRows();
    const response = await send(route.method, route.path, undefined, route.body);
    expect(response, `${route.name} as anonymous`).toEqual({ status: 401, body: { message: "Authentication required" } });
    expect(githubCalls(), `${route.name} as anonymous`).toEqual([]);
    expect(await discoveryRows(), `${route.name} as anonymous`).toEqual(before);
  });

  it("serves a signed-in user", async () => {
    const label = `${route.name} as alice`;
    const response = await send(route.method, route.path, alice, route.body);
    expect(response.status, `${label}: ${JSON.stringify(response.body)}`).toBe(route.status);
    expect(githubCalls().sort(), label).toEqual([...(route.calls ?? [])].sort());
    await route.check(response.body);
  });
});

describe("per-user discovery data", () => {
  it("keeps saved issues private to the user who saved them", async () => {
    expect((await send("post", "/github/discovery/saved", alice, savedIssue)).status).toBe(201);
    expect((await send("get", "/github/discovery/saved", alice)).body.total).toBe(1);

    for (const path of ["/github/discovery/saved", "/github/discovery/saved?search=saved"]) {
      const list = await send("get", path, bob);
      expect(list.body, `GET ${path} as bob`).toMatchObject({ items: [], total: 0 });
    }

    await send("delete", `/github/discovery/saved/${encodeURIComponent(ISSUE_KEY)}`, bob);
    await send("post", "/github/discovery/saved", bob, { ...savedIssue, title: "Bob's copy", user_id: alice.id });

    const rows = await prisma.github_saved_issues.findMany({ where: { user_id: alice.id } });
    expect(rows.map((row) => row.title)).toEqual(["Alice's saved issue"]);
  });

  it("applies feedback only to the user who gave it", async () => {
    const feedback = await send("post", "/github/discovery/feedback", bob, { issue_key: ISSUE_KEY, feedback_type: "NOT_RELEVANT", user_id: alice.id });
    expect(feedback.body.feedback.user_id).toBe(bob.id);

    expect((await send("get", "/github/discovery/issues", bob)).body.items).toEqual([]);
    expect((await send("get", "/github/discovery/issues", alice)).body.items).toHaveLength(1);
  });

  it("reads and writes only the caller's contributor profile", async () => {
    await send("put", "/github/discovery/profile", alice, profileInput(["Haskell"]));

    const bobsView = await send("get", "/github/discovery/profile", bob);
    expect(bobsView.body.profile.userId).toBe(bob.id);
    expect(bobsView.body.profile.technologies).not.toContain("Haskell");

    await send("put", "/github/discovery/profile", bob, { ...profileInput(["COBOL"]), user_id: alice.id, userId: alice.id });
    await send("post", "/github/discovery/profile/sync", bob);

    expect((await send("get", "/github/discovery/profile", alice)).body.profile.technologies).toEqual(["Haskell"]);
  });
});

describe("per-user notifications", () => {
  const notify = (userId: string) => prisma.github_notifications.create({ data: { user_id: userId, type: "TASK_ASSIGNED", title: "Assigned", metadata: {} } });
  const readAt = async (id: string) => (await prisma.github_notifications.findUnique({ where: { id } }))?.read_at;

  it("lists and marks only the caller's notifications", async () => {
    const alices = await notify(alice.id);
    const bobs = await notify(bob.id);

    const list = await send("get", "/github/notifications", bob);
    expect(list.body.items.map((item: any) => item.id)).toEqual([bobs.id]);
    expect(list.body.unread).toBe(1);

    const other = await send("patch", `/github/notifications/${alices.id}/read`, bob);
    expect(other).toEqual({ status: 404, body: { message: "Notification not found." } });
    expect(await send("patch", `/github/notifications/${randomUUID()}/read`, bob)).toEqual(other);

    expect((await send("post", "/github/notifications/read-all", bob)).status).toBe(204);
    expect(await readAt(bobs.id)).toBeInstanceOf(Date);
    expect(await readAt(alices.id)).toBeNull();

    expect((await send("patch", `/github/notifications/${alices.id}/read`, alice)).status).toBe(204);
    expect(await readAt(alices.id)).toBeInstanceOf(Date);
  });
});

describe("contributor codes", () => {
  const INVALID = "This contributor code is invalid, expired, or no longer active.";

  async function createCode(data: { revoked_at?: Date; expires_at?: Date; uses?: number; max_uses?: number } = {}) {
    const workspace = await createWorkspace(alice.id);
    const repository = await createGithubRepository(workspace.id, alice.id);
    const code = `CS-${randomBytes(6).toString("hex").toUpperCase()}`;
    const row = await prisma.github_repository_invite_codes.create({ data: { repository_id: repository.id, created_by: alice.id, code_hash: createHash("sha256").update(code).digest("hex"), ...data } });
    return { code, row, workspace, repository };
  }

  const bobsMemberships = async () => [
    await prisma.workspace_members.count({ where: { user_id: bob.id } }),
    await prisma.github_repository_members.count({ where: { user_id: bob.id } }),
  ];

  it.each([
    ["revoked", { revoked_at: new Date() }, INVALID],
    ["expired", { expires_at: new Date(0) }, INVALID],
    ["used-up", { uses: 1, max_uses: 1 }, "This contributor code has reached its use limit."],
  ])("creates no membership for a %s code", async (_state, data, message) => {
    const { code, row } = await createCode(data);
    const response = await send("post", "/github/join", bob, { code });
    expect(response).toEqual({ status: 400, body: { message } });
    expect(await bobsMemberships()).toEqual([0, 0]);
    expect(await prisma.github_repository_invite_codes.findUnique({ where: { id: row.id } })).toEqual(row);
  });

  it("creates no membership for an unknown code", async () => {
    await createCode();
    const response = await send("post", "/github/join", bob, { code: "CS-ZZZZZZZZZZZZ" });
    expect(response).toEqual({ status: 400, body: { message: INVALID } });
    expect(await bobsMemberships()).toEqual([0, 0]);
  });

  it("joins the code's repository with a valid code", async () => {
    const { code, repository, workspace } = await createCode();
    const response = await send("post", "/github/join", bob, { code });
    expect(response.body).toMatchObject({ workspaceId: workspace.id, repository: { id: repository.id }, role: "CONTRIBUTOR" });
    expect(await bobsMemberships()).toEqual([1, 1]);
  });
});

describe("public RepoAtlas and connected repositories", () => {
  const paths = (name: string) => ({
    latest: `/github/public/test-owner/${name}/architecture`,
    branch: `/github/public/test-owner/${name}/architecture?branch=main`,
    issue: `/github/public/test-owner/${name}/issues/5`,
  });
  const graph = (overview: string) => ({ schemaVersion: 2, overview, nodes: [{ id: "n", label: "open issue", filePaths: ["src/issue.ts"] }], edges: [] });

  // Same owner, name, branch and commit for both rows: only repository_id tells them apart.
  async function createSnapshotAndJob(owner: { repositoryId: string; workspaceId: string } | null, name: string, label: string) {
    const scope = { repository_id: owner?.repositoryId ?? null, workspace_id: owner?.workspaceId ?? null, owner_login: "test-owner", repository_name: name, branch_name: "main", commit_sha: BRANCH_SHA };
    const snapshot = await prisma.repo_atlas_snapshots.create({ data: { ...scope, graph: graph(`${label} snapshot`), warnings: [] } });
    const job = await prisma.repo_atlas_jobs.create({ data: { ...scope, status: "FAILED", stage: "FAILED", error_message: `${label} error` } });
    return { snapshot, job };
  }

  async function createConnectedRepository() {
    const workspace = await createWorkspace(alice.id);
    const repository = await createGithubRepository(workspace.id, alice.id);
    return { repository, scope: { repositoryId: repository.id, workspaceId: workspace.id } };
  }

  it("returns no snapshot, job, error or commit of a connected repository", async () => {
    const { repository, scope } = await createConnectedRepository();
    await createSnapshotAndJob(scope, repository.name, "Connected");
    const path = paths(repository.name);

    for (const target of [path.latest, path.branch]) {
      const response = await send("get", target);
      expect(response.status, target).toBe(200);
      expect(response.body, target).toMatchObject({ snapshot: null, job: null });
      expect(JSON.stringify(response.body), target).not.toMatch(new RegExp(`Connected|${BRANCH_SHA}`));
    }

    const issue = await send("get", path.issue);
    expect(issue.status).toBe(200);
    expect(issue.body.architecture).toEqual({ hasSnapshot: false, commitSha: null, overview: null, suggestedModules: [] });
    expect(githubCalls()).toContain(`${GITHUB}/repos/test-owner/${repository.name}/issues/5`);
  });

  it("returns the public snapshot and job even when connected ones are newer", async () => {
    const { repository, scope } = await createConnectedRepository();
    const published = await createSnapshotAndJob(null, repository.name, "Public");
    await createSnapshotAndJob(scope, repository.name, "Connected");
    const path = paths(repository.name);

    for (const target of [path.latest, path.branch]) {
      const response = await send("get", target);
      expect(response.body.snapshot?.id, target).toBe(published.snapshot.id);
      expect(response.body.job?.id, target).toBe(published.job.id);
      expect(JSON.stringify(response.body), target).not.toContain("Connected");
    }

    const issue = await send("get", path.issue);
    expect(issue.body.architecture).toMatchObject({ hasSnapshot: true, overview: "Public snapshot" });
  });

  it("processes a public job but not a connected one", async () => {
    const { repository, scope } = await createConnectedRepository();
    const published = await createSnapshotAndJob(null, repository.name, "Public");
    const connected = await createSnapshotAndJob(scope, repository.name, "Connected");
    const process = (jobId: string) => send("post", `/github/public/architecture/jobs/${jobId}/process`);

    const denied = await process(connected.job.id);
    expect(denied).toEqual({ status: 404, body: { message: "Public Architecture analysis job not found." } });
    expect(await process(randomUUID())).toEqual(denied);
    expect(await prisma.repo_atlas_jobs.findUnique({ where: { id: connected.job.id } })).toEqual(connected.job);

    const served = await process(published.job.id);
    expect([served.status, served.body.job?.id]).toEqual([202, published.job.id]);
    expect(githubCalls()).toEqual([]);
  });

  it("starts a separate public job while a connected one is running", async () => {
    const { repository, scope } = await createConnectedRepository();
    const connected = await prisma.repo_atlas_jobs.create({ data: { active_key: `connected:${repository.id}`, repository_id: repository.id, workspace_id: scope.workspaceId, owner_login: "test-owner", repository_name: repository.name, status: "RUNNING" } });

    const response = await send("post", `/github/public/test-owner/${repository.name}/architecture/generate`);

    expect(response.status).toBe(202);
    expect(response.body.reused).toBe(false);
    expect(response.body.job.id).not.toBe(connected.id);
    expect(await prisma.repo_atlas_jobs.findUnique({ where: { id: connected.id } })).toEqual(connected);
    expect(await prisma.repo_atlas_jobs.findMany({ where: { id: { not: connected.id } } })).toMatchObject([{ repository_id: null, workspace_id: null }]);
  });
});
