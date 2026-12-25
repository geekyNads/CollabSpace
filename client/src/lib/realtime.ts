import type { QueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { API_BASE_URL } from "./api";
import { getAccessToken } from "./authSession";

export type RealtimeStatus = "connecting" | "live" | "reconnecting";

const REFRESH_DELAY_MS = 500;
const RETRY_DELAY_MS = 30_000;

// GitHub-wide discovery is left out because every refetch uses the GitHub search quota.
const LIVE_QUERIES = [
  "github-activity",
  "github-tasks",
  "github-task",
  "github-overview",
  "github-pull-requests",
  "github-contributors",
  "github-repositories",
];

/** Refreshes a workspace's cached GitHub data when the server reports a change. Returns a cleanup function. */
export function subscribeToWorkspace(workspaceId: string, queryClient: QueryClient, onStatus: (status: RealtimeStatus) => void) {
  // The token is read on every attempt, so a reconnect uses the latest one.
  const socket = io(API_BASE_URL || window.location.origin, {
    auth: (send) => send({ token: getAccessToken() }),
    reconnectionDelayMax: RETRY_DELAY_MS,
  });
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let mayHaveMissedEvents = false;
  onStatus("connecting");

  // One refresh covers a burst of webhooks.
  const scheduleRefresh = () => {
    refreshTimer ??= setTimeout(() => {
      refreshTimer = undefined;
      for (const key of LIVE_QUERIES) void queryClient.invalidateQueries({ queryKey: [key, workspaceId] });
    }, REFRESH_DELAY_MS);
  };

  const handleOffline = () => {
    mayHaveMissedEvents = true;
    onStatus("reconnecting");
    // Socket.IO does not retry after the server refuses or closes a connection, such as for an expired token.
    if (!socket.active) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => socket.connect(), RETRY_DELAY_MS);
    }
  };

  socket.on("connect", () => {
    socket.emit("workspace:join", { workspaceId }, (result: { ok: boolean }) => {
      if (!result.ok) {
        socket.disconnect();
        return;
      }
      onStatus("live");
      if (mayHaveMissedEvents) scheduleRefresh();
      mayHaveMissedEvents = false;
    });
  });
  socket.on("execution:event", scheduleRefresh);
  socket.on("disconnect", handleOffline);
  socket.on("connect_error", handleOffline);

  return () => {
    clearTimeout(refreshTimer);
    clearTimeout(retryTimer);
    socket.off();
    socket.disconnect();
  };
}
