import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { io as createClient, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removePresence, touchPresence } from "../../src/realtime/presence.js";
import { configureRealtimeAuth, publishExecutionEvent, setRealtimeServer } from "../../src/realtime/server.js";
import { addMember, createUser, createWorkspace, issueAccessToken } from "../factories.js";

// Presence needs Redis. This stand-in records each call and reports the caller as present.
vi.mock("../../src/realtime/presence.js", () => ({
  touchPresence: vi.fn(async (_workspaceId: string, userId: string) => [userId]),
  removePresence: vi.fn(async () => []),
}));

const DENIED = { ok: false, message: "Workspace access denied" };
const INVALID = { ok: false, message: "Invalid workspace" };

type Client = { socket: Socket; received: Array<[string, any]> };

let server: Server;
let url: string;
let clients: Client[];
let A: string;
let B: string;
let users: Record<"outsider" | "ownerB" | "both", string>;

function open(auth: object) {
  const socket = createClient(url, { auth, transports: ["websocket"], reconnection: false, forceNew: true });
  const client: Client = { socket, received: [] };
  clients.push(client);
  socket.onAny((event: string, payload: unknown) => client.received.push([event, payload]));
  return new Promise<{ client: Client; error: string | null }>((resolve) => {
    socket.once("connect", () => resolve({ client, error: null }));
    socket.once("connect_error", (error) => resolve({ client, error: error.message }));
  });
}

async function signIn(userId: string) {
  const { client, error } = await open({ token: issueAccessToken(userId) });
  expect(error).toBeNull();
  return client;
}

const join = (client: Client, payload: unknown) => client.socket.timeout(5_000).emitWithAck("workspace:join", payload);

// The server handles one socket's messages in order, so this ack shows that earlier ones were handled.
const settled = async (client: Client) => expect(await join(client, null)).toEqual(INVALID);

async function joined(userId: string, ...workspaceIds: string[]) {
  const client = await signIn(userId);
  for (const workspaceId of workspaceIds) {
    expect(await join(client, { workspaceId })).toMatchObject({ ok: true });
  }
  client.received.length = 0;
  return client;
}

const delivered = (client: Client, id: string) =>
  new Promise<void>((resolve) => client.socket.on("execution:event", (event) => event.id === id && resolve()));

// Publishes to one workspace and then another, and waits until each listed client has its marker.
async function publish(events: Array<[string, string]>, waitFor: Array<[Client, string]>) {
  const arrivals = waitFor.map(([client, id]) => delivered(client, id));
  for (const [workspaceId, id] of events) await publishExecutionEvent(workspaceId, "task", "updated", id);
  await Promise.all(arrivals);
}

const executionEvent = (id: string) => ["execution:event", { sequence: expect.any(Number), resource: "task", action: "updated", id }];
const presenceCalls = (userId: string) =>
  [...vi.mocked(touchPresence).mock.calls, ...vi.mocked(removePresence).mock.calls]
    .filter((call) => call[1] === userId)
    .map((call) => call[0]);

beforeEach(async () => {
  vi.clearAllMocks();
  clients = [];
  const [outsider, ownerB, both] = await Promise.all([createUser(), createUser(), createUser()]);
  users = { outsider: outsider.id, ownerB: ownerB.id, both: both.id };
  A = (await createWorkspace(outsider.id)).id;
  B = (await createWorkspace(ownerB.id)).id;
  await addMember(both.id, A);
  await addMember(both.id, B);

  const http = createServer();
  server = new Server(http);
  setRealtimeServer(server);
  configureRealtimeAuth(server);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const { socket } of clients) socket.close();
  await server.close();
});

describe("socket handshake", () => {
  const secret = () => process.env.JWT_SECRET!;
  const tampered = () => {
    const [header, , signature] = issueAccessToken(users.outsider).split(".");
    const payload = Buffer.from(JSON.stringify({ sub: users.ownerB })).toString("base64url");
    return `${header}.${payload}.${signature}`;
  };

  it.each([
    ["no token", () => ({}), "Authentication required"],
    ["a non-string token", () => ({ token: 5 }), "Authentication required"],
    ["a malformed token", () => ({ token: "not-a-token" }), "Invalid or expired token"],
    ["a tampered token", () => ({ token: tampered() }), "Invalid or expired token"],
    ["a token signed with another secret", () => ({ token: jwt.sign({ sub: users.ownerB }, "some-other-secret-of-sufficient-length") }), "Invalid or expired token"],
    ["an unsigned token", () => ({ token: jwt.sign({ sub: users.ownerB }, "", { algorithm: "none" }) }), "Invalid or expired token"],
    ["an expired token", () => ({ token: issueAccessToken(users.ownerB, -10) }), "Invalid or expired token"],
    ["a token without a subject", () => ({ token: jwt.sign({ user: users.ownerB }, secret()) }), "Invalid token"],
  ])("rejects %s", async (_case, auth, message) => {
    const { client, error } = await open(auth());
    expect(error).toBe(message);
    expect(client.socket.connected).toBe(false);
  });
});

describe("workspace rooms", () => {
  it("answers a join of another tenant's workspace like a join of an unknown one", async () => {
    const outsider = await signIn(users.outsider);
    const foreign = await join(outsider, { workspaceId: B });
    expect(foreign).toEqual(DENIED);
    expect(await join(outsider, { workspaceId: randomUUID() })).toEqual(foreign);
    expect(presenceCalls(users.outsider)).toEqual([]);
  });

  it.each([
    ["a non-UUID string", { workspaceId: "not-a-uuid" }],
    ["a number", { workspaceId: 5 }],
    ["an array", { workspaceId: ["00000000-0000-4000-8000-000000000000"] }],
    ["no payload", null],
  ])("rejects a join with %s", async (_case, payload) => {
    const outsider = await signIn(users.outsider);
    expect(await join(outsider, payload)).toEqual(INVALID);
    expect(presenceCalls(users.outsider)).toEqual([]);
  });

  it("lets a member join and see who is present", async () => {
    const owner = await signIn(users.ownerB);
    expect(await join(owner, { workspaceId: B })).toEqual({ ok: true, sequence: 0 });
    expect(owner.received).toEqual([["workspace:presence", { workspaceId: B, userIds: [users.ownerB] }]]);
  });

  it("delivers no event or presence update to a socket that was refused", async () => {
    const owner = await joined(users.ownerB, B);
    const outsider = await joined(users.outsider, A);
    expect(await join(outsider, { workspaceId: B })).toEqual(DENIED);

    owner.socket.emit("presence:heartbeat", { workspaceId: B });
    await settled(owner);
    await publish([[B, "b-event"], [A, "a-event"]], [[owner, "b-event"], [outsider, "a-event"]]);

    // B was published first, so anything sent to this socket from B would be ahead of A's event.
    expect(outsider.received).toEqual([executionEvent("a-event")]);
    expect(owner.received).toEqual([["workspace:presence", { workspaceId: B, userIds: [users.ownerB] }], executionEvent("b-event")]);
  });

  it("ignores heartbeat and leave for a workspace the socket did not join", async () => {
    const owner = await joined(users.ownerB, B);
    const outsider = await joined(users.outsider, A);
    expect(await join(outsider, { workspaceId: B })).toEqual(DENIED);

    outsider.socket.emit("presence:heartbeat", { workspaceId: B });
    outsider.socket.emit("workspace:leave", { workspaceId: B });
    await settled(outsider);

    expect(presenceCalls(users.outsider)).toEqual([A]);
    await publish([[B, "b-event"]], [[owner, "b-event"]]);
    expect(owner.received).toEqual([executionEvent("b-event")]);

    outsider.socket.close();
    await vi.waitFor(() => expect(removePresence).toHaveBeenCalled());
    expect(presenceCalls(users.outsider)).toEqual([A, A]);
  });

  it("stops delivering a workspace's events after leaving it, and keeps the others", async () => {
    const client = await joined(users.both, A, B);
    await publish([[B, "before-leave"]], [[client, "before-leave"]]);

    client.socket.emit("workspace:leave", { workspaceId: B });
    await settled(client);
    client.received.length = 0;
    await publish([[B, "b-event"], [A, "a-event"]], [[client, "a-event"]]);

    expect(client.received).toEqual([executionEvent("a-event")]);
    expect(vi.mocked(removePresence).mock.calls.map((call) => call[0])).toEqual([B]);
  });
});
