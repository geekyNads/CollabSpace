import { afterEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { analyzeRepository, filterRepositoryTree, MAX_ANALYZED_FILES } from "../../src/lib/repo-atlas/analyzer.js";
import type { SourceFile } from "../../src/lib/repo-atlas/analyzer.js";
import { enhanceArchitecture } from "../../src/lib/repo-atlas/enhance.js";
import { GeminiApiError } from "../../src/services/gemini.service.js";
import { completedArchitectureStage, isReusableAiEnhancedSnapshot } from "../../src/lib/repo-atlas/cache.js";
import { ARCHITECTURE_SCHEMA_VERSION } from "../../src/lib/repo-atlas/types.js";
import { REPO_ATLAS_JOB_OPTIONS, REPO_ATLAS_QUEUE } from "../../src/queues/repo-atlas.queue.js";
import { decryptIntegrationCredentials, encryptIntegrationCredentials } from "../../src/lib/integration-crypto.js";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

type FixtureExpectation = { modules: string[]; edges: string[][]; externalDependencies: string[]; excludedPaths: string[]; framework?: string };
async function loadFixture(name: string, paths: string[]) {
  const root = new URL(`../fixtures/repo-atlas/${name}/`, import.meta.url);
  const [expectedText, ...contents] = await Promise.all([readFile(new URL("expected.json", root), "utf8"), ...paths.map((path) => readFile(new URL(path, root), "utf8"))]);
  const expected = JSON.parse(expectedText) as FixtureExpectation;
  const files: SourceFile[] = paths.map((path, index) => ({ path, content: contents[index] ?? "" }));
  return { expected, files };
}

describe("RepoAtlas deterministic analysis", () => {
  it("encrypts a per-run Gemini key with the existing integration encryption setup", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "architecture-byok-test-encryption-key");
    const key = "user-provided-gemini-key";
    const ciphertext = encryptIntegrationCredentials({ apiKey: key });
    expect(ciphertext).not.toContain(key);
    expect(decryptIntegrationCredentials<{ apiKey: string }>(ciphertext)).toEqual({ apiKey: key });
  });

  it("keeps CollabSpace web pages and server service domains distinct in the architecture graph", async () => {
    const files: SourceFile[] = [
      { path: "client/src/App.tsx", content: 'import "./pages/TasksPage"; import "./pages/GithubTasksPage"; import "./api/githubPlatform";' },
      { path: "client/src/pages/TasksPage.tsx", content: 'import "../components/Button";' },
      { path: "client/src/pages/GithubTasksPage.tsx", content: 'import "../api/githubPlatform";' },
      { path: "client/src/components/Button.tsx", content: "export const Button = () => null;" },
      { path: "client/src/api/githubPlatform.ts", content: "export const github = true;" },
      { path: "server/src/routes/github.routes.ts", content: 'import "../services/github-api.service";' },
      { path: "server/src/services/github-api.service.ts", content: 'import "../repositories/github.repository";' },
      { path: "server/src/services/execution.service.ts", content: 'import "../repositories/tasks";' },
      { path: "server/src/services/task.service.ts", content: 'import "../repositories/tasks";' },
      { path: "server/src/repositories/tasks.ts", content: "export const tasks = [];" },
      { path: "server/src/repositories/github.repository.ts", content: "export const githubRepository = {};" },
    ];
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    const moduleIds = graph.nodes.map((node) => node.id);
    expect(moduleIds).toEqual(expect.arrayContaining([
      "client/src",
      "client/src/pages/core",
      "client/src/pages/github",
      "client/src/components",
      "client/src/api/github",
      "server/src/routes",
      "server/src/services/github",
      "server/src/services/delivery",
      "server/src/services/core",
      "server/src/repositories",
    ]));
    expect(graph.edges.map(({ source, target }) => [source, target])).toEqual(expect.arrayContaining([
      ["client/src", "client/src/pages/core"],
      ["client/src", "client/src/pages/github"],
      ["server/src/routes", "server/src/services/github"],
      ["server/src/services/github", "server/src/repositories"],
      ["server/src/services/delivery", "server/src/repositories"],
    ]));
    expect(graph.schemaVersion).toBe(6);
  });

  it("filters generated, vendored, lock and oversized files", () => {
    const result = filterRepositoryTree([
      { path: "src/App.tsx", type: "blob", size: 40 },
      { path: "node_modules/react/index.js", type: "blob", size: 10 },
      { path: "dist/bundle.min.js", type: "blob", size: 20 },
      { path: "package-lock.json", type: "blob", size: 30 },
      { path: "assets/huge.ts", type: "blob", size: 100_000 },
      { path: "src", type: "tree" },
    ]);
    expect(result.files.map((file) => file.path)).toEqual(["src/App.tsx"]);
    expect(result.skipped).toBe(5);
  });

  it("bounds large repository trees and reports truncation", () => {
    const result = filterRepositoryTree(Array.from({ length: MAX_ANALYZED_FILES + 50 }, (_value, index) => ({ path: `src/module-${index}.ts`, type: "blob" as const, size: 10 })));
    expect(result.files).toHaveLength(MAX_ANALYZED_FILES);
    expect(result.truncated).toBe(true);
    expect(result.skipped).toBe(50);
  });

  it("labels connections from actual source usage and retains evidence", async () => {
    const files: SourceFile[] = [
      { path: "src/app.ts", content: 'import tasks from "./routes/tasks.routes";\napp.use("/tasks", tasks);' },
      { path: "src/routes/tasks.routes.ts", content: 'import { list } from "../controllers/tasks.controller";\nimport { context } from "../middleware/context";\nrouter.get("/", context, list); export default router;' },
      { path: "src/middleware/context.ts", content: 'export const context = () => {}; ' },
      { path: "src/controllers/tasks.controller.ts", content: 'import { getTasks } from "../services/tasks.service";\nexport const list = () => getTasks();' },
      { path: "src/services/tasks.service.ts", content: 'import { db } from "../db/client";\nexport const getTasks = () => db.task.findMany();' },
      { path: "src/db/client.ts", content: 'export const db = {}; ' },
      { path: "src/pages/TasksPage.tsx", content: 'import Card from "../components/Card";\nimport { getTasks } from "../api/tasks";\nexport const Page = () => <Card>{getTasks()}</Card>;' },
      { path: "src/components/Card.tsx", content: 'export default function Card() { return null; }' },
      { path: "src/api/tasks.ts", content: 'export const getTasks = () => []; ' },
    ];
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    const edge = (source: string, target: string) => graph.diagram.edges.find((item) => item.source === source && item.target === target);
    expect(edge("src/app.ts", "src/routes/tasks.routes.ts")).toMatchObject({ label: "mounts routes", evidence: { usage: { kind: "route", line: 2 } } });
    expect(edge("src/routes/tasks.routes.ts", "src/controllers/tasks.controller.ts")?.label).toBe("routes to");
    expect(edge("src/routes/tasks.routes.ts", "src/middleware/context.ts")?.label).toBe("uses middleware");
    expect(edge("src/controllers/tasks.controller.ts", "src/services/tasks.service.ts")?.label).toBe("delegates to");
    expect(edge("src/services/tasks.service.ts", "src/db/client.ts")).toMatchObject({ label: "reads from", evidence: { usage: { member: "findMany", line: 2 } } });
    expect(edge("src/pages/TasksPage.tsx", "src/components/Card.tsx")?.label).toBe("renders");
    expect(edge("src/pages/TasksPage.tsx", "src/api/tasks.ts")?.label).toBe("requests data");
  });

  it("keeps import labels when a binding is unused or shadowed", async () => {
    const files: SourceFile[] = [
      { path: "src/main.ts", content: 'import { run } from "./service";\nfunction example(run: () => void) { run(); }' },
      { path: "src/service.ts", content: 'export const run = () => {}; ' },
    ];
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    expect(graph.diagram.edges[0]).toMatchObject({ label: "imports", evidence: { kind: "static-import", line: 1 } });
    expect(graph.diagram.edges[0]?.evidence?.usage).toBeUndefined();
  });

  it("links matching client requests to mounted route files and skips ambiguous paths", async () => {
    const files: SourceFile[] = [
      { path: "client/src/api/tasks.ts", content: 'const root = (id: string) => `/api/workspaces/${encodeURIComponent(id)}`;\nexport const list = (id: string) => apiFetch(`${root(id)}/tasks`);' },
      { path: "server/src/app.ts", content: 'import tasks from "./routes/tasks.routes";\napp.use("/api", tasks);' },
      { path: "server/src/routes/tasks.routes.ts", content: 'const base = "/workspaces/:id";\nrouter.get(`${base}/tasks`, list); export default router;' },
    ];
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    expect(graph.diagram.edges.find((edge) => edge.source === files[0]?.path && edge.target === files[2]?.path)).toMatchObject({
      label: "calls API", evidence: { kind: "http-contract", line: 2, contract: { method: "GET", path: "/api/workspaces/:id/tasks", targetLine: 2 } },
    });
    const ambiguous = [...files,
      { path: "server/src/routes/other.routes.ts", content: 'router.get("/workspaces/:id/tasks", list); export default router;' },
    ];
    ambiguous[1] = { path: "server/src/app.ts", content: 'import tasks from "./routes/tasks.routes"; import other from "./routes/other.routes"; app.use("/api", tasks); app.use("/api", other);' };
    const result = await analyzeRepository({ files: ambiguous, totalTreeEntries: ambiguous.length });
    expect(result.diagram.edges.some((edge) => edge.evidence?.kind === "http-contract")).toBe(false);
  });

  it("maps the React fixture and resolves its local import", async () => {
    const { expected, files } = await loadFixture("react-app", ["package.json", "src/main.tsx", "src/App.tsx", "src/components/Navigation.tsx"]);
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    expect(graph.nodes.map((node) => node.id)).toEqual(expected.modules);
    expect(graph.nodes.find((node) => node.id === "src")?.framework).toBe(expected.framework);
    expect(graph.edges.map((edge) => [edge.source, edge.target])).toEqual(expected.edges);
    expect(graph.externalDependencies).toEqual(expected.externalDependencies);
    expect(graph.stats.importCount).toBe(2);
    const tree = filterRepositoryTree([...files.map((file) => ({ path: file.path, type: "blob" as const, size: file.content.length })), ...expected.excludedPaths.map((path) => ({ path, type: "blob" as const, size: 20 }))]);
    expect(tree.files.map((file) => file.path)).toEqual(files.map((file) => file.path));
    expect(tree.skipped).toBe(expected.excludedPaths.length);
  });

  it("maps the Express fixture's route-to-service dependencies", async () => {
    const { expected, files } = await loadFixture("express-api", ["package.json", "src/index.ts", "src/routes/index.ts", "src/services/users.ts"]);
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    expect(graph.nodes.map((node) => node.id)).toEqual(expected.modules);
    expect(graph.nodes.find((node) => node.id === "src")?.framework).toBe(expected.framework);
    expect(graph.edges.map((edge) => [edge.source, edge.target])).toEqual(expected.edges);
    expect(graph.externalDependencies).toEqual(expected.externalDependencies);
    expect(filterRepositoryTree([...files.map((file) => ({ path: file.path, type: "blob" as const, size: file.content.length })), ...expected.excludedPaths.map((path) => ({ path, type: "blob" as const, size: 20 }))]).skipped).toBe(expected.excludedPaths.length);
  });

  it("resolves configured TypeScript aliases in the monorepo fixture", async () => {
    const { expected, files } = await loadFixture("typescript-monorepo", ["tsconfig.json", "packages/web/src/index.ts", "packages/api/src/client.ts", "packages/api/src/shared/format.ts"]);
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    expect(graph.nodes.map((node) => node.id)).toEqual(expected.modules);
    expect(graph.edges.map((edge) => [edge.source, edge.target])).toEqual(expected.edges);
    expect(graph.externalDependencies).toEqual(expected.externalDependencies);
    expect(filterRepositoryTree([...files.map((file) => ({ path: file.path, type: "blob" as const, size: file.content.length })), ...expected.excludedPaths.map((path) => ({ path, type: "blob" as const, size: 20 }))]).skipped).toBe(expected.excludedPaths.length);
  });

  it("flags circular module imports and never invents paths or edges", async () => {
    const files: SourceFile[] = [
      { path: "src/alpha/index.ts", content: 'import "../beta/index";' },
      { path: "src/beta/index.ts", content: 'import "../alpha/index";' },
      { path: "src/unrelated.ts", content: "export const ok = true;" },
    ];
    const graph = await analyzeRepository({ files, totalTreeEntries: 8 });
    expect(graph.nodes.filter((node) => node.circularDependency).map((node) => node.id)).toEqual(["src/alpha", "src/beta"]);
    expect(graph.edges).toHaveLength(2);
    expect(graph.nodes.flatMap((node) => node.filePaths)).toEqual(expect.arrayContaining(files.map((file) => file.path)));
    expect(graph.stats.filesSkipped).toBe(5);
    expect(graph.overview).toContain("Static structure map");
  });

  const geminiResponse = (data: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }] }), { status: 200 });

  it("routes Architecture through the centralized Gemini service and keeps its key server-side", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    vi.stubEnv("GEMINI_API_KEY", "architecture-secret");
    const fetchMock = vi.fn(async () => geminiResponse({ overview: "A small source module.", modules: [{ id: "src", description: "Main source module." }] }));
    vi.stubGlobal("fetch", fetchMock);
    const graph = await analyzeRepository({ files: [{ path: "src/index.ts", content: "export const ok = true;" }], totalTreeEntries: 1 });
    const result = await enhanceArchitecture(graph, { manifests: [] });
    expect(result.mode).toBe("AI_ENHANCED");
    expect(result.graph.overview).toBe("A small source module.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test-flash:generateContent");
    expect(new Headers(options.headers).get("x-goog-api-key")).toBe("architecture-secret");
    const request = JSON.parse(String(options.body)) as { generationConfig: { responseMimeType: string }; contents: Array<{ parts: Array<{ text: string }> }> };
    expect(request.generationConfig.responseMimeType).toBe("application/json");
    expect(request.contents[0]?.parts[0]?.text).toContain("Verified graph");
    expect(JSON.stringify(request)).not.toContain("architecture-secret");
  });

  it("uses a per-run user Gemini key when the application key is missing", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    vi.stubEnv("GEMINI_API_KEY", "");
    const fetchMock = vi.fn(async () => geminiResponse({ overview: "Enhanced with a user key.", modules: [{ id: "src", description: "Verified module." }] }));
    vi.stubGlobal("fetch", fetchMock);
    const graph = await analyzeRepository({ files: [{ path: "src/index.ts", content: "export const ok = true;" }], totalTreeEntries: 1 });
    const result = await enhanceArchitecture(graph, { manifests: [] }, { apiKey: "user-provided-gemini-key" });
    expect(result.mode).toBe("AI_ENHANCED");
    const [, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(options.headers).get("x-goog-api-key")).toBe("user-provided-gemini-key");
  });

  it("rejects Gemini module ids that are not present in the verified graph", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key"); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    vi.stubGlobal("fetch", vi.fn(async () => geminiResponse({ overview: "Added mystery module", modules: [{ id: "hallucinated", description: "new code" }] })));
    const graph = await analyzeRepository({ files: [{ path: "src/index.ts", content: "export const ok = true;" }], totalTreeEntries: 1 });
    const result = await enhanceArchitecture(graph, { manifests: [] });
    expect(result.mode).toBe("STATIC_FALLBACK");
    expect(result.graph.nodes.map((node) => node.id)).toEqual(["src"]);
    expect(result.graph.edges).toEqual([]);
    expect(result.graph.warnings[0]).toContain("Gemini returned Architecture data that failed validation");
  });

  it.each(["STATIC", "STATIC_FALLBACK"] as const)("does not reuse a %s snapshot after valid Gemini configuration", async (analysisMode) => {
    const previousSnapshot = {
      analysis_mode: analysisMode,
      graph: { schemaVersion: ARCHITECTURE_SCHEMA_VERSION },
    };
    expect(isReusableAiEnhancedSnapshot(previousSnapshot)).toBe(false);

    vi.stubEnv("GEMINI_MODEL", "gemini-test-flash"); vi.stubEnv("GEMINI_API_KEY", "configured-key");
    const fetchMock = vi.fn(async () => geminiResponse({ overview: "Enhanced after retry.", modules: [{ id: "src", description: "Enhanced source." }] }));
    vi.stubGlobal("fetch", fetchMock);
    const graph = await analyzeRepository({ files: [{ path: "src/index.ts", content: "export const ok = true;" }], totalTreeEntries: 1 });

    const result = await enhanceArchitecture(graph, { manifests: [] });

    expect(result.mode).toBe("AI_ENHANCED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reuses only a current-schema AI-enhanced snapshot for the same commit", () => {
    expect(isReusableAiEnhancedSnapshot({
      analysis_mode: "AI_ENHANCED",
      graph: { schemaVersion: ARCHITECTURE_SCHEMA_VERSION },
    })).toBe(true);
    expect(isReusableAiEnhancedSnapshot({
      analysis_mode: "AI_ENHANCED",
      graph: { schemaVersion: ARCHITECTURE_SCHEMA_VERSION - 1 },
    })).toBe(false);
    expect(completedArchitectureStage("AI_ENHANCED")).toBe("READY_AI_ENHANCED");
    expect(completedArchitectureStage("STATIC_FALLBACK")).toBe("READY_STATIC_FALLBACK");
  });

  it("marks missing Architecture credentials as an explicit static fallback and does not call a provider", async () => {
    vi.stubEnv("GEMINI_API_KEY", ""); vi.stubEnv("GEMINI_MODEL", "gemini-test-flash");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const graph = await analyzeRepository({ files: [{ path: "src/index.ts", content: "export const ok = true;" }], totalTreeEntries: 1 });
    const result = await enhanceArchitecture(graph, { manifests: [] });
    expect(result.mode).toBe("STATIC_FALLBACK");
    expect(result.graph.warnings.join(" ")).toContain("GEMINI_API_KEY is missing");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces Gemini API failures to the PostgreSQL retry path without a static fallback", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-test-flash"); vi.stubEnv("GEMINI_API_KEY", "test-key");
    const fetchMock = vi.fn(async () => new Response("provider unavailable", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const graph = await analyzeRepository({ files: [{ path: "src/index.ts", content: "export const ok = true;" }], totalTreeEntries: 1 });
    const result = enhanceArchitecture(graph, { manifests: [] });
    await expect(result).rejects.toMatchObject({ status: 503, retryable: true });
    await expect(result).rejects.toBeInstanceOf(GeminiApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces Gemini quota exhaustion for bounded PostgreSQL retry/backoff", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-test-flash"); vi.stubEnv("GEMINI_API_KEY", "test-key");
    const fetchMock = vi.fn(async () => new Response("quota exhausted", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const graph = await analyzeRepository({ files: [{ path: "src/index.ts", content: "export const ok = true;" }], totalTreeEntries: 1 });
    await expect(enhanceArchitecture(graph, { manifests: [] })).rejects.toMatchObject({ status: 429, retryable: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps BullMQ retry configuration available for already queued legacy Architecture jobs", () => {
    expect(REPO_ATLAS_QUEUE).toBe("repo-atlas-analysis");
    expect(REPO_ATLAS_JOB_OPTIONS).toMatchObject({ attempts: 3, backoff: { type: "exponential", delay: 3_000 } });
  });
});
