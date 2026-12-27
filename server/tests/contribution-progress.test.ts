import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "./setup.js";
import { addMember, createUser, createWorkspace, issueAccessToken } from "./factories.js";

const LOGIN = "octo-dev";
let githubId = 1000n;
let userId: string;
let ownerId: string;
let repositoryId: string;

async function addRepository(workspaceId: string, members: string[], externalId = githubId++) {
  const name = `app-${externalId}`;
  const repository = await prisma.github_repositories.create({
    data: { workspace_id: workspaceId, connected_by: ownerId, github_id: externalId, owner_login: "acme", name, full_name: `acme/${name}`, html_url: `https://github.com/acme/${name}` },
  });
  await prisma.github_repository_members.createMany({ data: members.map((user_id) => ({ repository_id: repository.id, user_id })) });
  return repository.id;
}

function addIssue(number: number, input: { assignees?: string[]; state?: string; repository?: string; externalId?: bigint } = {}) {
  const now = new Date();
  return prisma.github_issues.create({
    data: { repository_id: input.repository ?? repositoryId, github_id: input.externalId ?? githubId++, number, title: `Issue ${number}`, state: input.state ?? "open", assignees: (input.assignees ?? [LOGIN]).map((login) => ({ id: 1, login, avatarUrl: null })), created_at: now, updated_at: now, closed_at: input.state === "closed" ? now : null, html_url: `https://github.com/acme/app/issues/${number}` },
  });
}

function addPull(number: number, issue: number, input: { state?: string; merged?: boolean; review?: string; author?: string } = {}) {
  const now = new Date();
  return prisma.github_pull_requests.create({
    data: { repository_id: repositoryId, github_id: githubId++, number, title: `PR ${number}`, author_login: input.author ?? LOGIN, head_branch: "work", base_branch: "develop", state: input.state ?? "open", is_merged: input.merged ?? false, review_status: input.review ?? "NONE", linked_issues: [issue], created_at: now, updated_at: now, html_url: `https://github.com/acme/app/pull/${number}` },
  });
}

async function progress(id = userId) {
  const response = await request(app).get("/api/github/discovery/progress").set("Authorization", `Bearer ${issueAccessToken(id)}`);
  expect(response.status).toBe(200);
  return response.body;
}
const stages = (body: { items: Array<{ number: number; stage: string }> }) => Object.fromEntries(body.items.map((item) => [item.number, item.stage]));

describe("contribution progress", () => {
  beforeEach(async () => {
    const [user, owner] = await Promise.all([createUser(), createUser()]);
    userId = user.id;
    ownerId = owner.id;
    await prisma.users.update({ where: { id: userId }, data: { github_username: LOGIN } });
    const workspace = await createWorkspace(ownerId);
    await addMember(userId, workspace.id);
    repositoryId = await addRepository(workspace.id, [userId, ownerId]);
  });

  it("requires a signed-in user", async () => {
    expect((await request(app).get("/api/github/discovery/progress")).status).toBe(401);
  });

  it("suggests requesting an issue when nothing is assigned", async () => {
    await addIssue(1, { assignees: [] });
    expect(await progress()).toEqual({ githubLogin: LOGIN, assignedCount: 0, limit: 2, nextStep: "REQUEST_ISSUE", items: [] });
  });

  it("separates a pending request from an assignment", async () => {
    const issue = await addIssue(1, { assignees: [] });
    await prisma.github_issue_claims.create({ data: { issue_id: issue.id, requester_id: userId } });
    const body = await progress();
    expect(stages(body)).toEqual({ 1: "REQUESTED" });
    expect(body).toMatchObject({ assignedCount: 0, nextStep: "WAIT_FOR_ASSIGNMENT" });
  });

  it("asks for a pull request when one issue is assigned", async () => {
    await addIssue(1);
    const body = await progress();
    expect(stages(body)).toEqual({ 1: "ASSIGNED" });
    expect(body).toMatchObject({ assignedCount: 1, nextStep: "OPEN_PR" });
  });

  it("reaches the limit at exactly two open assigned issues", async () => {
    await Promise.all([addIssue(1), addIssue(2), addIssue(3, { state: "closed" })]);
    const body = await progress();
    expect(body).toMatchObject({ assignedCount: 2, nextStep: "LIMIT_REACHED" });
    expect(stages(body)).toEqual({ 1: "ASSIGNED", 2: "ASSIGNED", 3: "CLOSED" });
  });

  it("lists open work first, most recently updated first", async () => {
    await addIssue(1, { state: "closed" });
    const older = await addIssue(2);
    await addIssue(3);
    await prisma.github_issues.update({ where: { id: older.id }, data: { updated_at: new Date("2026-01-01") } });
    expect((await progress()).items.map((item: { number: number }) => item.number)).toEqual([3, 2, 1]);
  });

  it("follows a linked pull request from review to merge", async () => {
    await addIssue(1);
    await addPull(9, 1, { author: "someone-else" });
    expect(stages(await progress())).toEqual({ 1: "ASSIGNED" });

    const pull = await addPull(10, 1);
    let body = await progress();
    expect(body).toMatchObject({ nextStep: "WAIT_FOR_REVIEW", items: [{ stage: "PR_OPEN", pullRequest: { number: 10 } }] });

    await prisma.github_pull_requests.update({ where: { id: pull.id }, data: { review_status: "CHANGES_REQUESTED" } });
    await addIssue(2);
    expect(await progress()).toMatchObject({ assignedCount: 2, nextStep: "ADDRESS_REVIEW" });

    await prisma.github_pull_requests.update({ where: { id: pull.id }, data: { state: "closed", is_merged: true } });
    body = await progress();
    expect(stages(body)).toEqual({ 1: "MERGED", 2: "ASSIGNED" });
  });

  it("returns to assigned when a pull request is closed without merging", async () => {
    await addIssue(1);
    await addPull(10, 1, { state: "closed" });
    expect(stages(await progress())).toEqual({ 1: "ASSIGNED" });
  });

  it("counts an issue once when its repository is connected to two workspaces", async () => {
    const issue = await addIssue(1);
    const second = await createWorkspace(userId);
    const copy = await addRepository(second.id, [userId]);
    await addIssue(1, { repository: copy, externalId: issue.github_id });
    expect((await progress()).assignedCount).toBe(1);
  });

  it("never returns another user's work or repositories the user cannot access", async () => {
    await addIssue(1, { assignees: ["someone-else"] });
    const requested = await addIssue(2, { assignees: [] });
    await prisma.github_issue_claims.create({ data: { issue_id: requested.id, requester_id: ownerId } });
    const other = await createWorkspace(ownerId);
    const notJoined = await addRepository(other.id, [ownerId]);
    const leftWorkspace = await addRepository(other.id, [ownerId, userId]);
    await addIssue(3, { repository: notJoined });
    await addIssue(4, { repository: leftWorkspace });
    expect((await progress()).items).toEqual([]);
  });

  it("explains a missing GitHub account and missing repositories", async () => {
    expect((await progress(ownerId)).nextStep).toBe("CONNECT_GITHUB");
    const newcomer = await createUser();
    await prisma.users.update({ where: { id: newcomer.id }, data: { github_username: "newcomer" } });
    expect((await progress(newcomer.id)).nextStep).toBe("NO_REPOSITORIES");
  });
});
