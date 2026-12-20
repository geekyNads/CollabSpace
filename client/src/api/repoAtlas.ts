import { apiFetch } from "../lib/api";

export type RepoAtlasNode = { id: string; label: string; kind: "APP" | "MODULE"; description: string; filePaths: string[]; language: string | null; framework: string | null; entryPoint: boolean; circularDependency: boolean };
export type RepoAtlasDiagram = {
  groups: Array<{ id: string; label: string }>;
  nodes: Array<{ id: string; title: string; path: string; groupId: string; entryPoint: boolean;
    role?: string; language?: string; description?: string; metrics?: { incoming: number; outgoing: number };
    classification?: { method: string; confidence: string; evidence: string[] } }>;
  edges: Array<{ id: string; source: string; target: string; label: string;
    evidence?: { kind: string; file: string; line?: number; usage?: { kind: string; line?: number; member?: string };
      contract?: { method: string; path: string; targetLine?: number } } }>;
  truncated: boolean;
};
export type RepoAtlasGraph = { schemaVersion: 1 | 2 | 3 | 4 | 5 | 6; overview: string; nodes: RepoAtlasNode[]; edges: Array<{ id: string; source: string; target: string; label: string; kind: "IMPORT" }>; externalDependencies: string[]; warnings: string[]; stats: { filesAnalyzed: number; filesSkipped: number; importCount: number; truncated: boolean }; diagram?: RepoAtlasDiagram; contextFiles?: string[];
  analysis?: { parserVersion: string; supportedLanguages: string[]; indexedFiles: number; unresolvedImports: Array<{ file: string; specifier: string }> } };
export type RepoAtlasJob = { id: string; status: string; stage: string; error_message: string | null; commit_sha: string | null; created_at: string; finished_at: string | null };
export type RepoAtlasSnapshot = { id: string; owner_login: string; repository_name: string; commit_sha: string; graph: RepoAtlasGraph; analysis_mode: string; created_at: string };
export type RepoAtlasResponse = { repository: { id?: string; owner?: string; name?: string; fullName: string; defaultBranch: string | null }; snapshot: RepoAtlasSnapshot | null; job: RepoAtlasJob | null };

const base = (workspaceId: string, repositoryId: string) => `/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/architecture`;
export const getRepoAtlas = (workspaceId: string, repositoryId: string) => apiFetch<RepoAtlasResponse>(base(workspaceId, repositoryId));
export const generateRepoAtlas = (workspaceId: string, repositoryId: string) => apiFetch<{ job: RepoAtlasJob; reused: boolean }>(`${base(workspaceId, repositoryId)}/generate`, { method: "POST" });
export const getPublicRepoAtlas = (owner: string, name: string) => apiFetch<RepoAtlasResponse>(`/api/github/public/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/architecture`);
export const generatePublicRepoAtlas = (owner: string, name: string) => apiFetch<{ job: RepoAtlasJob; reused: boolean }>(`/api/github/public/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/architecture/generate`, { method: "POST" });
export type RepoAtlasCodeLink = { id?: string; module_id: string; file_path: string };
export const getTaskCodeLinks = (workspaceId: string, repositoryId: string, issueNumber: number) => apiFetch<{ links: RepoAtlasCodeLink[] }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/issues/${issueNumber}/code-links`).then((result) => result.links);
export const saveTaskCodeLinks = (workspaceId: string, repositoryId: string, issueNumber: number, links: Array<{ moduleId: string; filePath: string }>) => apiFetch<{ links: RepoAtlasCodeLink[] }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/issues/${issueNumber}/code-links`, { method: "PUT", body: JSON.stringify({ links }) }).then((result) => result.links);
export const exportRepositoryContext = (workspaceId: string, repositoryId: string, paths: string[]) => apiFetch<{ repository: string; commit: string; totalBytes: number; files: Array<{ path: string; content: string }> }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/github/repositories/${encodeURIComponent(repositoryId)}/architecture/export`, { method: "POST", body: JSON.stringify({ paths }) });
