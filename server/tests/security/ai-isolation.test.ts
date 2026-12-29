import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { addMember, createProject, createTask, createUser, createWorkspace, issueAccessToken } from "../factories.js";
import { prisma } from "../setup.js";

const NOT_WORKSPACE_MEMBER = "You are not a member of this workspace";
const NO_PERMISSION = "You do not have permission to perform this action";
const NO_PROJECT = "Project not found";
const NO_PROPOSAL = "Proposal is missing or has already been decided";
const NO_EVIDENCE = "A cited evidence item is not available in this project";
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
type Actor = keyof Fixture["users"];
type Ids = { ws: string; project: string; proposal: string };
type RouteCase = {
  name: string;
  method: "get" | "post";
  path: (ids: Ids) => string;
  body?: object;
  // What a member of workspace A gets for another workspace's project through A's path.
  foreign: { status: number; body: object };
  control: { status: number; calls?: string[]; check: (body: any, fx: Fixture) => unknown };
};

const proposalInput = (evidenceIds: string[] = []) => ({ kind: "CREATE_TASK", title: "Follow up", rationale: "Because", evidenceIds });

const routes: RouteCase[] = [
  {
    name: "POST analysis", method: "post", path: () => "/analysis", body: {},
    foreign: { status: 400, body: { message: NO_PROJECT } },
    control: {
      status: 200,
      calls: [`POST ${GEMINI}`],
      check: (body) => {
        expect(body.analysis.basis).toMatchObject({ taskCount: 1, evidenceCount: 1 });
        // Only this project's state is sent to the provider.
        const sent = String(fetchStub.mock.calls[0]?.[1]?.body);
        expect(sent).toContain("B evidence");
        expect(sent).not.toMatch(/A evidence|B2 evidence/);
      },
    },
  },
  {
    name: "GET proposals", method: "get", path: () => "/proposals",
    foreign: { status: 200, body: { proposals: [] } },
    control: { status: 200, check: (body, fx) => expect(body.proposals.map((p: any) => p.id)).toEqual([fx.ids.proposal]) },
  },
  {
    name: "POST proposal", method: "post", path: () => "/proposals", body: proposalInput(),
    foreign: { status: 400, body: { message: NO_PROJECT } },
    control: { status: 201, check: async (body, fx) => expect((await prisma.ai_proposals.findUnique({ where: { id: body.proposal.id } }))?.project_id).toBe(fx.ids.project) },
  },
  {
    name: "POST proposal decision", method: "post", path: (i) => `/proposals/${i.proposal}/decision`, body: { decision: "APPROVE" },
    foreign: { status: 409, body: { message: NO_PROPOSAL } },
    control: { status: 200, check: async (body, fx) => expect((await prisma.tasks.findUnique({ where: { id: body.task.id } }))?.project_id).toBe(fx.ids.project) },
  },
];

async function createEvidence(workspaceId: string, projectId: string, userId: string, explanation: string) {
  const task = await createTask(projectId, workspaceId);
  const scope = { workspace_id: workspaceId, project_id: projectId };
  const integration = await prisma.github_integrations.create({ data: { ...scope, repository: `test-owner/${randomUUID()}`, created_by: userId } });
  const event = await prisma.execution_events.create({ data: { ...scope, task_id: task.id, integration_id: integration.id, source: "GITHUB", external_id: randomUUID(), event_type: "push", title: "Push", occurred_at: new Date(), metadata: {} } });
  return prisma.task_evidence.create({ data: { ...scope, task_id: task.id, event_id: event.id, evidence_type: "COMMIT", observed_status: "IN_PROGRESS", confidence: 0.5, explanation, provenance: {}, captured_at: new Date() } });
}

async function createFixture() {
  const [ownerA, ownerB, dual, viewer] = await Promise.all([createUser(), createUser(), createUser(), createUser()]);
  const A = (await createWorkspace(ownerA.id)).id;
  const B = (await createWorkspace(ownerB.id)).id;
  await addMember(dual.id, A, "ADMIN");
  await addMember(dual.id, B, "ADMIN");
  await addMember(viewer.id, B, "VIEWER");

  const projectA = await createProject(A);
  const projectB = await createProject(B);
  const otherProjectB = await createProject(B);
  await createEvidence(A, projectA.id, ownerA.id, "A evidence");
  const evidence = await createEvidence(B, projectB.id, ownerB.id, "B evidence");
  const otherEvidence = await createEvidence(B, otherProjectB.id, ownerB.id, "B2 evidence");
  const proposal = await prisma.ai_proposals.create({ data: { workspace_id: B, project_id: projectB.id, created_by: ownerB.id, kind: "CREATE_TASK", payload: proposalInput() } });

  return {
    A,
    users: { ownerA, ownerB, dual, viewer },
    projectA: projectA.id,
    otherProject: otherProjectB.id,
    evidence: evidence.id,
    otherEvidence: otherEvidence.id,
    ids: { ws: B, project: projectB.id, proposal: proposal.id },
  };
}

const unknownIds = (ws: string): Ids => ({ ws, project: randomUUID(), proposal: randomUUID() });

let fx: Fixture;

const fetchStub = vi.fn((_url: string | URL, _init?: RequestInit) =>
  Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: "ok", risks: [], recommendations: [] }) }] } }] })),
);
const providerCalls = () => fetchStub.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${String(url)}`);

async function send(route: RouteCase, actor: Actor, ids: Ids, body = route.body) {
  const pending = request(app)
    [route.method](`/api/workspaces/${ids.ws}/projects/${ids.project}/ai${route.path(ids)}`)
    .set("Authorization", `Bearer ${issueAccessToken(fx.users[actor].id)}`);
  const response = await (body ? pending.send(body) : pending);
  // requestId is new for every request, so it is left out of comparisons.
  const { requestId: _requestId, ...rest } = response.body;
  return { status: response.status, body: rest };
}

async function writtenRows() {
  return Promise.all([
    prisma.ai_proposals.findMany({ orderBy: { id: "asc" } }),
    prisma.tasks.findMany({ orderBy: { id: "asc" } }),
    prisma.audit_log.findMany({ orderBy: { id: "asc" } }),
    prisma.workspace_event_counters.findMany({ orderBy: { workspace_id: "asc" } }),
  ]);
}

// Sends a request that must change nothing and must not reach the AI provider.
async function expectNoEffect(route: RouteCase, actor: Actor, ids: Ids, expected: { status: number; body: object }, body = route.body) {
  const label = `${route.name} as ${actor}`;
  const before = await writtenRows();
  const response = await send(route, actor, ids, body);
  expect(response, label).toEqual(expected);
  expect(providerCalls(), label).toEqual([]);
  expect(await writtenRows(), label).toEqual(before);
  return response;
}

const route = (name: string) => {
  const found = routes.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`Unknown route ${name}`);
  return found;
};

beforeEach(async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GEMINI_MODEL", "test-model");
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
    const expected = { status: 403, body: { message: NOT_WORKSPACE_MEMBER } };
    const denied = await expectNoEffect(target, "ownerA", fx.ids, expected);
    const unknown = await expectNoEffect(target, "ownerA", unknownIds(randomUUID()), expected);
    expect(unknown, `${target.name} as ownerA`).toEqual(denied);
  });

  it("treats another workspace's project like an unknown one", async () => {
    const foreign = await expectNoEffect(target, "dual", { ...fx.ids, ws: fx.A }, target.foreign);
    const unknown = await expectNoEffect(target, "dual", unknownIds(fx.A), target.foreign);
    expect(unknown, `${target.name} as dual`).toEqual(foreign);
  });

  it("serves the project's owner", async () => {
    const label = `${target.name} as ownerB`;
    const response = await send(target, "ownerB", fx.ids);
    expect(response.status, `${label}: ${JSON.stringify(response.body)}`).toBe(target.control.status);
    expect(providerCalls(), label).toEqual(target.control.calls ?? []);
    await target.control.check(response.body, fx);
  });
});

describe("proposal and evidence scope", () => {
  it("rejects a proposal decided through another project of the same workspace", async () => {
    const decision = route("POST proposal decision");
    const expected = { status: 409, body: { message: NO_PROPOSAL } };
    const mixed = { ...fx.ids, project: fx.otherProject };
    const denied = await expectNoEffect(decision, "ownerB", mixed, expected);
    const unknown = await expectNoEffect(decision, "ownerB", { ...mixed, proposal: randomUUID() }, expected);
    expect(unknown).toEqual(denied);
  });

  it.each([
    ["another workspace", "dual", () => ({ ...fx.ids, ws: fx.A, project: fx.projectA }), () => fx.evidence],
    ["another project", "ownerB", () => fx.ids, () => fx.otherEvidence],
  ] as const)("rejects evidence from %s like unknown evidence", async (_from, actor, ids, evidenceId) => {
    const create = route("POST proposal");
    const expected = { status: 400, body: { message: NO_EVIDENCE } };
    const denied = await expectNoEffect(create, actor, ids(), expected, proposalInput([evidenceId()]));
    const unknown = await expectNoEffect(create, actor, ids(), expected, proposalInput([randomUUID()]));
    expect(unknown).toEqual(denied);
  });

  it("accepts evidence from the project itself", async () => {
    const response = await send(route("POST proposal"), "ownerB", fx.ids, proposalInput([fx.evidence]));
    expect(response.status).toBe(201);
    expect(response.body.proposal.payload.evidenceIds).toEqual([fx.evidence]);
  });

  it.each(["APPROVE", "REJECT"])("does not let a VIEWER %s a proposal", async (decision) => {
    await expectNoEffect(route("POST proposal decision"), "viewer", fx.ids, { status: 403, body: { message: NO_PERMISSION } }, { decision });
  });
});
