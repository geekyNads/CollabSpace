import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { subscribeToWorkspace, type RealtimeStatus } from "../lib/realtime";

export function useWorkspaceRealtime(workspaceId: string | null): RealtimeStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>("connecting");

  useEffect(() => {
    if (!workspaceId) return;
    return subscribeToWorkspace(workspaceId, queryClient, setStatus);
  }, [workspaceId, queryClient]);

  return status;
}
