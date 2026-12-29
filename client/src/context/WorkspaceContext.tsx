import { createContext, useContext } from "react";
import type { RealtimeStatus } from "../lib/realtime";
import type { Workspace } from "../types/workspace";

interface WorkspaceContextValue {
  currentWorkspace: Workspace | null;
  setCurrentWorkspace: React.Dispatch<React.SetStateAction<Workspace | null>>;
  workspaces: Workspace[];
  realtimeStatus: RealtimeStatus;
}

const FALLBACK_WORKSPACE_CONTEXT: WorkspaceContextValue = {
  currentWorkspace: null,
  setCurrentWorkspace: () => {},
  workspaces: [],
  realtimeStatus: "connecting",
};

export const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(
  undefined,
);

export function useWorkspace() {
  return useContext(WorkspaceContext) ?? FALLBACK_WORKSPACE_CONTEXT;
}
