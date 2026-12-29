export type ArchitectureNodeKind = "APP" | "MODULE";
export const ARCHITECTURE_SCHEMA_VERSION = 7 as const;
export type ArchitectureNode = {
  id: string;
  label: string;
  kind: ArchitectureNodeKind;
  description: string;
  filePaths: string[];
  language: string | null;
  framework: string | null;
  entryPoint: boolean;
  circularDependency: boolean;
};
export type ArchitectureEdge = { id: string; source: string; target: string; label: string; kind: "IMPORT" };
export type ArchitectureRole = "entry" | "ui" | "api" | "requests" | "logic" | "jobs" | "data" | "integration" | "shared";
export type RelationEvidence = {
  kind: "static-import" | "dynamic-import" | "re-export" | "require" | "http-contract";
  file: string; line?: number;
  usage?: { kind: "call" | "render" | "route" | "middleware" | "type" | "reference"; line?: number; member?: string };
  contract?: { method: string; path: string; targetLine?: number };
};
export type DiagramNode = {
  id: string; title: string; path: string; groupId: string; entryPoint: boolean;
  role?: ArchitectureRole; language?: string; description?: string;
  metrics?: { incoming: number; outgoing: number };
  classification?: { method: "path-and-structure"; confidence: "high" | "medium" | "low"; evidence: string[] };
};
export type DiagramGroup = { id: string; label: string };
export type EdgeKind = "direct" | "indirect" | "async" | "type-only";
export type DiagramEdge = { id: string; source: string; target: string; label: string; kind: EdgeKind; evidence?: RelationEvidence };
export type ArchitectureDiagram = { groups: DiagramGroup[]; nodes: DiagramNode[]; edges: DiagramEdge[]; truncated: boolean };
export type ArchitectureGraph = {
  schemaVersion: typeof ARCHITECTURE_SCHEMA_VERSION;
  overview: string;
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  externalDependencies: string[];
  warnings: string[];
  stats: { filesAnalyzed: number; filesSkipped: number; importCount: number; truncated: boolean };
  diagram: ArchitectureDiagram;
  contextFiles?: string[];
  analysis?: {
    parserVersion: string; supportedLanguages: string[]; indexedFiles: number;
    unresolvedImports: Array<{ file: string; specifier: string }>;
  };
};

