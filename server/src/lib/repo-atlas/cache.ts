import { ARCHITECTURE_SCHEMA_VERSION } from "./types.js";

export type ArchitectureAnalysisMode = "AI_ENHANCED" | "STATIC_FALLBACK" | "STATIC";

export function isReusableAiEnhancedSnapshot(
  snapshot: { graph: unknown; analysis_mode: string | null } | null,
): boolean {
  if (!snapshot || snapshot.analysis_mode !== "AI_ENHANCED") return false;
  if (!snapshot.graph || typeof snapshot.graph !== "object" || Array.isArray(snapshot.graph)) return false;
  return (snapshot.graph as { schemaVersion?: unknown }).schemaVersion === ARCHITECTURE_SCHEMA_VERSION;
}

export function completedArchitectureStage(mode: ArchitectureAnalysisMode): string {
  switch (mode) {
    case "AI_ENHANCED":
      return "READY_AI_ENHANCED";
    case "STATIC_FALLBACK":
      return "READY_STATIC_FALLBACK";
    case "STATIC":
      return "READY_STATIC";
  }
}
