import { apiFetch } from "../lib/api";

export type RepoAtlasNode = { id: string; label: string; kind: "APP" | "MODULE"; description: string; filePaths: string[]; language: string | null; framework: string | null; entryPoint: boolean; circularDependency: boolean };
export type RepoAtlasEdgeKind = "direct" | "indirect" | "async" | "type-only";
export type RepoAtlasDiagram = {
  groups: Array<{ id: string; label: string }>;
  nodes: Array<{ id: string; title: string; path: string; groupId: string; entryPoint: boolean;
    role?: string; language?: string; description?: string; metrics?: { incoming: number; outgoing: number };
    classification?: { method: string; confidence: string; evidence: string[] } }>;
  edges: Array<{ id: string; source: string; target: string; label: string; kind?: RepoAtlasEdgeKind;
    evidence?: { kind: string; file: string; line?: number; usage?: { kind: string; line?: number; member?: string };
      contract?: { method: string; path: string; targetLine?: number } } }>;
  truncated: boolean;
};
export type RepoAtlasGraph = { schemaVersion: 1 | 2 | 3 | 4 | 5 | 6 | 7; overview: string; nodes: RepoAtlasNode[]; edges: Array<{ id: string; source: string; target: string; label: string; kind: "IMPORT" }>; externalDependencies: string[]; warnings: string[]; stats: { filesAnalyzed: number; filesSkipped: number; importCount: number; truncated: boolean }; diagram?: RepoAtlasDiagram; contextFiles?: string[];
  analysis?: { parserVersion: string; supportedLanguages: string[]; indexedFiles: number; unresolvedImports: Array<{ file: string; specifier: string }> } };
export type RepoAtlasJob = { id: string; status: string; stage: string; error_message: string | null; commit_sha: string | null; created_at: string; finished_at: string | null; processing_mode?: "POSTGRES" | "LEGACY_REDIS"; gemini_consent?: boolean; next_retry_at?: string };
export type RepoAtlasSnapshot = { id: string; owner_login: string; repository_name: string; branch_name?: string | null; commit_sha: string; graph: RepoAtlasGraph; analysis_mode: string; created_at: string };
export type RepoAtlasResponse = { repository: { id?: string; owner?: string; name?: string; fullName: string; defaultBranch: string | null; branch?: string; visibility?: string }; snapshot: RepoAtlasSnapshot | null; job: RepoAtlasJob | null };

const base = (workspaceId: string, repositoryId: string) => `/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/architecture`;
export const getRepoAtlas = (workspaceId: string, repositoryId: string) => apiFetch<RepoAtlasResponse>(base(workspaceId, repositoryId));
export const generateRepoAtlas = (workspaceId: string, repositoryId: string, options: { mode?: "STATIC" | "AI_ENHANCED"; allowGemini?: boolean; idempotencyKey?: string } = {}) => apiFetch<{ job: RepoAtlasJob; reused: boolean }>(`${base(workspaceId, repositoryId)}/generate`, { method: "POST", ...(options.idempotencyKey ? { headers: { "Idempotency-Key": options.idempotencyKey } } : {}), body: JSON.stringify({ mode: options.mode, allowGemini: options.allowGemini === true }) });
export const advanceRepoAtlas = (workspaceId: string, jobId: string, geminiApiKey?: string) => apiFetch<{ job: RepoAtlasJob }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/github/architecture/jobs/${encodeURIComponent(jobId)}/process`, { method: "POST", body: JSON.stringify(geminiApiKey ? { geminiApiKey } : {}) });
export const getPublicRepoAtlas = (owner: string, name: string, branch?: string) => {
  const qs = branch ? `?branch=${encodeURIComponent(branch)}` : "";
  return apiFetch<RepoAtlasResponse>(`/api/github/public/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/architecture${qs}`);
};
export const generatePublicRepoAtlas = (owner: string, name: string, branch?: string, idempotencyKey?: string, options: { mode?: "STATIC" | "AI_ENHANCED" } = {}) =>
  apiFetch<{ job: RepoAtlasJob; reused: boolean }>(
    `/api/github/public/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/architecture/generate`,
    { method: "POST", body: JSON.stringify({ ...(branch ? { branch } : {}), mode: options.mode }), ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}) },
  );
export const advancePublicRepoAtlas = (jobId: string, geminiApiKey?: string) => apiFetch<{ job: RepoAtlasJob }>(`/api/github/public/architecture/jobs/${encodeURIComponent(jobId)}/process`, { method: "POST", body: JSON.stringify(geminiApiKey ? { geminiApiKey } : {}) });
export type RepoAtlasCodeLink = { id?: string; module_id: string; file_path: string };
export const getTaskCodeLinks = (workspaceId: string, repositoryId: string, issueNumber: number) => apiFetch<{ links: RepoAtlasCodeLink[] }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/issues/${issueNumber}/code-links`).then((result) => result.links);
export const saveTaskCodeLinks = (workspaceId: string, repositoryId: string, issueNumber: number, links: Array<{ moduleId: string; filePath: string }>) => apiFetch<{ links: RepoAtlasCodeLink[] }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/issues/${issueNumber}/code-links`, { method: "PUT", body: JSON.stringify({ links }) }).then((result) => result.links);
export const exportRepositoryContext = (workspaceId: string, repositoryId: string, paths: string[]) => apiFetch<{ repository: string; commit: string; totalBytes: number; files: Array<{ path: string; content: string }> }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/architecture/export`, { method: "POST", body: JSON.stringify({ paths }) });

export type PublicIssueContextResponse = {
  repository: {
    owner: string;
    name: string;
    fullName: string;
    htmlUrl: string;
    description: string | null;
    language: string | null;
    defaultBranch: string | null;
  };
  issue: {
    number: number;
    title: string;
    body: string | null;
    state: string;
    htmlUrl: string;
    labels: Array<{ name: string; color: string | null }>;
    author: { login: string; avatarUrl: string | null } | null;
    commentsCount: number;
    createdAt: string;
    updatedAt: string;
  };
  architecture: {
    hasSnapshot: boolean;
    commitSha: string | null;
    overview: string | null;
    suggestedModules: Array<{
      moduleId: string;
      label: string;
      description: string;
      matchedTerms: string[];
      relevantFiles: string[];
      score: number;
    }>;
  };
};

export const getPublicIssueContext = (owner: string, name: string, issueNumber: number) =>
  apiFetch<PublicIssueContextResponse>(
    `/api/github/public/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues/${issueNumber}`,
  );
