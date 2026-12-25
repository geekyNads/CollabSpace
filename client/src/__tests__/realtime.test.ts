import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { subscribeToWorkspace } from "../lib/realtime";

type Handler = () => void;

const { socket, io } = vi.hoisted(() => {
  const handlers = new Map<string, Handler>();
  const socket = {
    active: true,
    joinResult: { ok: true },
    handlers,
    on: vi.fn((event: string, handler: Handler) => { handlers.set(event, handler); }),
    off: vi.fn(() => handlers.clear()),
    emit: vi.fn((_event: string, _payload: unknown, acknowledge: (result: { ok: boolean }) => void) => acknowledge(socket.joinResult)),
    connect: vi.fn(),
    disconnect: vi.fn(() => { socket.active = false; handlers.get("disconnect")?.(); }),
  };
  return { socket, io: vi.fn<(url: string, options: { auth: (send: (data: unknown) => void) => void }) => typeof socket>(() => socket) };
});
vi.mock("socket.io-client", () => ({ io }));

const receive = (event: string) => socket.handlers.get(event)?.();

describe("workspace realtime subscription", () => {
  let queryClient: QueryClient;
  const onStatus = vi.fn();
  const isStale = (key: unknown[]) => queryClient.getQueryState(key)?.isInvalidated;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    socket.handlers.clear();
    socket.active = true;
    socket.joinResult = { ok: true };
    queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    for (const key of [["github-activity", "ws-1", "", "all"], ["github-tasks", "ws-1", ""], ["github-overview", "ws-1"], ["github-activity", "ws-2"], ["github-discovery-issues", "for-you"]]) {
      queryClient.setQueryData(key, []);
    }
  });
  afterEach(() => vi.useRealTimers());

  it("joins the workspace and refreshes only its cached GitHub data on an event", () => {
    subscribeToWorkspace("ws-1", queryClient, onStatus);
    receive("connect");
    expect(socket.emit).toHaveBeenCalledWith("workspace:join", { workspaceId: "ws-1" }, expect.any(Function));
    expect(onStatus).toHaveBeenLastCalledWith("live");

    receive("execution:event");
    vi.runAllTimers();
    expect(isStale(["github-activity", "ws-1", "", "all"])).toBe(true);
    expect(isStale(["github-tasks", "ws-1", ""])).toBe(true);
    expect(isStale(["github-overview", "ws-1"])).toBe(true);
    expect(isStale(["github-activity", "ws-2"])).toBe(false);
    expect(isStale(["github-discovery-issues", "for-you"])).toBe(false);
  });

  it("groups a burst of events into one refresh", () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    subscribeToWorkspace("ws-1", queryClient, onStatus);
    receive("connect");
    for (let i = 0; i < 20; i++) receive("execution:event");
    vi.runAllTimers();
    expect(invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === "github-activity")).toHaveLength(1);
  });

  it("refreshes after a reconnect but not after the first connection", () => {
    subscribeToWorkspace("ws-1", queryClient, onStatus);
    receive("connect");
    vi.runAllTimers();
    expect(isStale(["github-activity", "ws-1", "", "all"])).toBe(false);

    receive("disconnect");
    expect(onStatus).toHaveBeenLastCalledWith("reconnecting");
    receive("connect");
    vi.runAllTimers();
    expect(onStatus).toHaveBeenLastCalledWith("live");
    expect(isStale(["github-activity", "ws-1", "", "all"])).toBe(true);
  });

  it("retries with the latest token after the server refuses the connection", () => {
    localStorage.setItem("accessToken", "expired");
    subscribeToWorkspace("ws-1", queryClient, onStatus);
    socket.active = false;
    receive("connect_error");
    expect(socket.connect).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(socket.connect).toHaveBeenCalledTimes(1);

    localStorage.setItem("accessToken", "fresh");
    const send = vi.fn();
    io.mock.calls[0][1].auth(send);
    expect(send).toHaveBeenCalledWith({ token: "fresh" });
    localStorage.removeItem("accessToken");
  });

  it("does not report live when the server denies the workspace", () => {
    socket.joinResult = { ok: false };
    subscribeToWorkspace("ws-1", queryClient, onStatus);
    receive("connect");
    expect(onStatus).not.toHaveBeenCalledWith("live");
    expect(onStatus).toHaveBeenLastCalledWith("reconnecting");
  });

  it("removes listeners, closes the socket and cancels pending work on cleanup", () => {
    const cleanup = subscribeToWorkspace("ws-1", queryClient, onStatus);
    receive("connect");
    receive("execution:event");
    onStatus.mockClear();
    cleanup();
    vi.runAllTimers();
    expect(socket.off).toHaveBeenCalledWith();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(socket.connect).not.toHaveBeenCalled();
    expect(onStatus).not.toHaveBeenCalled();
    expect(isStale(["github-activity", "ws-1", "", "all"])).toBe(false);
  });
});
