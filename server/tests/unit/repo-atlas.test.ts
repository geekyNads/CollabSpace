import { afterEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { analyzeRepository, filterRepositoryTree, MAX_ANALYZED_FILES } from "../../src/lib/repo-atlas/analyzer.js";
import type { SourceFile } from "../../src/lib/repo-atlas/analyzer.js";
import { enhanceArchitecture } from "../../src/lib/repo-atlas/enhance.js";
import { buildArchitectureDiagram } from "../../src/lib/repo-atlas/diagram.js";
import { GeminiApiError } from "../../src/services/gemini.service.js";
import { completedArchitectureStage, isReusableAiEnhancedSnapshot } from "../../src/lib/repo-atlas/cache.js";
import { ARCHITECTURE_SCHEMA_VERSION } from "../../src/lib/repo-atlas/types.js";
import { REPO_ATLAS_JOB_OPTIONS, REPO_ATLAS_QUEUE } from "../../src/queues/repo-atlas.queue.js";
import { decryptIntegrationCredentials, encryptIntegrationCredentials } from "../../src/lib/integration-crypto.js";
import { blockedPath } from "../../src/services/repo-atlas.service.js";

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
    expect(graph.schemaVersion).toBe(8);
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
    expect(graph.diagram.edges[0]).toMatchObject({ label: "imports", kind: "direct", evidence: { kind: "static-import", line: 1 } });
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
      label: "calls API", kind: "indirect", evidence: { kind: "http-contract", line: 2, contract: { method: "GET", path: "/api/workspaces/:id/tasks", targetLine: 2 } },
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

describe("RepoAtlas connection labels and kinds", () => {
  async function connection(source: string, content: string, target: string) {
    const files: SourceFile[] = [{ path: source, content }, { path: target, content: "export const value = 1;" }];
    const graph = await analyzeRepository({ files, totalTreeEntries: files.length });
    return graph.diagram.edges.find((item) => item.source === source && item.target === target);
  }
  const notTypes = expect.not.stringContaining("types");
  const schema = 'import { TaskSchema } from "../schemas/task.schema";\n';
  const run = 'import { run } from "./lib/run";\n';
  const typed = run + "export type R = typeof run;\n"; // A missed runtime read shows up as "uses types from".
  const model = 'import { T } from "./lib/run";\n';
  const service = (name: string, from: string, code: string) => ["src/services/task.service.ts", `import { ${name} } from "${from}";\n${code}`] as const;

  it.each([
    ["a schema passed to validateBody", "src/routes/tasks.routes.ts", schema + 'router.post("/", validateBody(TaskSchema), create);', "src/schemas/task.schema.ts", "validates with", "direct"],
    ["parse on a schema", "src/controllers/tasks.controller.ts", schema + "export const create = (body: unknown) => TaskSchema.parse(body);", "src/schemas/task.schema.ts", "validates with", "direct"],
    ["parse on a module that is not a schema", "src/controllers/tasks.controller.ts", 'import { dates } from "../lib/dates";\ndates.parse("2026-01-01");', "src/lib/dates.ts", "calls", "direct"],
    ["add on a queue", "src/services/mail.service.ts", 'import { mailQueue } from "../queues/mail";\nmailQueue.add("send", {});', "src/queues/mail.ts", "enqueues", "async"],
    ["an enqueue function", "src/services/invite.service.ts", 'import { enqueueInvite } from "../lib/mailer";\nenqueueInvite();', "src/lib/mailer.ts", "enqueues", "async"],
    ["a publish...Event function", "src/services/task.service.ts", 'import { publishTaskEvent } from "../lib/feed";\npublishTaskEvent();', "src/lib/feed.ts", "publishes events", "async"],
    ["a publish function that is not an event", "src/services/task.service.ts", 'import { publishPost } from "../lib/feed";\npublishPost();', "src/lib/feed.ts", "calls", "direct"],
    ["on() of an event module", "src/services/task.service.ts", 'import { bus } from "../lib/events";\nbus.on("saved", () => {});', "src/lib/events.ts", "subscribes to", "async"],
    ["on() of another module", "src/services/task.service.ts", 'import { stream } from "../lib/stream";\nstream.on("data", () => {});', "src/lib/stream.ts", "calls", "direct"],
    ["a hook from context/", "client/src/pages/Home.tsx", 'import { useWorkspace } from "../context/WorkspaceContext";\nexport const Home = () => useWorkspace();', "client/src/context/WorkspaceContext.tsx", "uses hook", "direct"],
    ["a plain call argument", "src/main.ts", 'import { options } from "./lib/options";\nstart(options);', "src/lib/options.ts", "uses", "direct"],
    ["a condition", "src/main.ts", 'import { flags } from "./lib/flags";\nif (flags) start();', "src/lib/flags.ts", "uses", "direct"],
    ["a template", "src/main.ts", 'import { base } from "./lib/urls";\nexport const url = `${base}/tasks`;', "src/lib/urls.ts", "uses", "direct"],
    ["createServer(app)", "src/index.ts", 'import app from "./app";\ncreateServer(app);', "src/app.ts", "serves", "direct"],
    ["a call", "src/main.ts", run + "run();", "src/lib/run.ts", "calls", "direct"],
    ["a dynamic import", "src/main.ts", 'export const load = () => import("./lib/run");', "src/lib/run.ts", "loads", "async"],
    ["import type", "src/main.ts", 'import type { T } from "./lib/run";\nexport const item: T = "";', "src/lib/run.ts", "uses types from", "type-only"],
    ["export type from", "src/main.ts", 'export type { T } from "./lib/run";', "src/lib/run.ts", "re-exports", "type-only"],
    ["a value re-export", "src/main.ts", 'export { run } from "./lib/run";', "src/lib/run.ts", "re-exports", "direct"],
    ["a value import used only as a type", "src/main.ts", 'import { T } from "./lib/run";\nexport const item: T = "";', "src/lib/run.ts", "uses types from", "type-only"],
    ["an import() type annotation", "src/main.ts", 'export const item: import("./lib/run").T = "";', "src/lib/run.ts", "uses types from", "type-only"],
    ["an inline type beside a value passed to a call", "src/main.ts", 'import { type T, run } from "./lib/run";\nexport const go = (item: T) => start(run, item);', "src/lib/run.ts", "uses", "direct"],
    ["an inline type beside a value in an array", "src/main.ts", 'import { type T, run } from "./lib/run";\nexport const list: T[] = [run];', "src/lib/run.ts", notTypes, "direct"],
    ["import type beside a value import", "src/main.ts", 'import type { T } from "./lib/run";\n' + run + "export const list: T[] = [run];", "src/lib/run.ts", notTypes, "direct"],
    ["import type before await import()", "src/main.ts", 'import type { T } from "./lib/run";\nexport const load = async (item: T) => (await import("./lib/run")).run(item);', "src/lib/run.ts", "loads", "async"],
    ["await import() before import type", "src/main.ts", 'export const load = async () => (await import("./lib/run")).run();\nimport type { T } from "./lib/run";', "src/lib/run.ts", "loads", "async"],
    ["a .js file with JSX", "src/view.js", run + "export const view = () => <br/>;\nrun();", "src/lib/run.ts", "calls", "direct"],
    ["a value spread", "src/main.ts", typed + "export const list = [...run];", "src/lib/run.ts", "uses", "direct"],
    ["a superclass", "src/main.ts", typed + "class A extends run {}", "src/lib/run.ts", "uses", "direct"],
    ["an arrow body", "src/main.ts", typed + "export const get = () => run;", "src/lib/run.ts", "uses", "direct"],
    ["a default parameter", "src/main.ts", typed + "function f(a = run) {}", "src/lib/run.ts", "uses", "direct"],
    ["a computed key", "src/main.ts", typed + "export const map = { [run]: 1 };", "src/lib/run.ts", "uses", "direct"],
    ["a shorthand property", "src/main.ts", typed + "export const map = { run };", "src/lib/run.ts", "uses", "direct"],
    ["a decorator", "src/main.ts", typed + "@run\nclass A {}", "src/lib/run.ts", "uses", "direct"],
    ["a local export", "src/main.ts", typed + "export { run };", "src/lib/run.ts", "uses", "direct"],
    ["an as expression", "src/main.ts", typed + "export const a = run as any;", "src/lib/run.ts", "uses", "direct"],
    ["a satisfies expression", "src/main.ts", typed + "start(run satisfies any);", "src/lib/run.ts", "uses", "direct"],
    ["a non-null assertion", "src/main.ts", typed + "start(run!);", "src/lib/run.ts", "uses", "direct"],
    ["an angle-bracket assertion", "src/main.ts", typed + "start(<any>run);", "src/lib/run.ts", "uses", "direct"],
    ["a generic call argument", "src/main.ts", typed + "start<string>(run);", "src/lib/run.ts", "uses", "direct"],
    ["typeof x", "src/main.ts", typed, "src/lib/run.ts", "uses types from", "type-only"],
    ["implements", "src/main.ts", model + "class A implements T {}", "src/lib/run.ts", "uses types from", "type-only"],
    ["interface extends", "src/main.ts", model + "export interface A extends T {}", "src/lib/run.ts", "uses types from", "type-only"],
    ["a qualified type name", "src/main.ts", 'import * as ns from "./lib/run";\nexport let a: ns.T;', "src/lib/run.ts", "uses types from", "type-only"],
    ["a type-level parameter name", "src/main.ts", run + "export type F = (run: string) => void;", "src/lib/run.ts", "imports", "direct"],
    ["an overload parameter name", "src/main.ts", run + "export function f(run: string): void;\nexport function f() {}", "src/lib/run.ts", "imports", "direct"],
    ["names that are not reads", "src/main.ts", run + 'export const map = { run: 1 };\nclass A { run() {} }\nother.run;\nexport { run as other } from "./other";\nexport type { run };', "src/lib/run.ts", "imports", "direct"],
    ["a call after a plain read", "src/main.ts", run + "export const list = [run];\nrun();", "src/lib/run.ts", "calls", "direct"],
    ["createServer(app) after a plain read", "src/index.ts", 'import app from "./app";\nexport const list = [app];\ncreateServer(app);', "src/app.ts", "serves", "direct"],
    ["a shadowed runtime name beside a type use", "src/main.ts", 'import { T, run } from "./lib/run";\nfunction f(run: () => void) { run(); }\nrun();\nexport let t: T;', "src/lib/run.ts", "imports", "direct"],
    ["a side-effect import beside a type use", "src/main.ts", 'import "./lib/run";\n' + model + "export let t: T;", "src/lib/run.ts", "imports", "direct"],
    ["a constructor type in a decorated class", "src/main.ts", model + "@Injectable()\nclass A { constructor(a: T) {} }", "src/lib/run.ts", "imports", "direct"],
    ["a validate function", ...service("validateTask", "../validators/task", "validateTask(input);"), "src/validators/task.ts", "validates with", "direct"],
    ["a schema passed to a near-miss name", "src/main.ts", 'import { TaskSchema } from "./schemas/task.schema";\nvalidated(TaskSchema);', "src/schemas/task.schema.ts", "uses", "direct"],
    ["add-like names on a queue", ...service("addition", "../queues/math", "addition();"), "src/queues/math.ts", "calls", "direct"],
    ["an emit function", ...service("emitTaskSaved", "../lib/feed", "emitTaskSaved();"), "src/lib/feed.ts", "publishes events", "async"],
    ["a send...Event function", ...service("sendAuditEvent", "../lib/feed", "sendAuditEvent();"), "src/lib/feed.ts", "publishes events", "async"],
    ["a name that only starts like emit", ...service("emitter", "../lib/feed", "emitter();"), "src/lib/feed.ts", "calls", "direct"],
    ["once() in an event directory", ...service("io", "../realtime/server", 'io.once("x", f);'), "src/realtime/server.ts", "subscribes to", "async"],
    ["on() of a camel-case event module", ...service("bus", "../lib/pubSub", 'bus.on("x", f);'), "src/lib/pubSub.ts", "subscribes to", "async"],
    ["on() of a module that only contains 'event'", ...service("guard", "../lib/prevents", 'guard.on("x", f);'), "src/lib/prevents.ts", "calls", "direct"],
    ["a name that only starts like a hook", ...service("user", "../lib/people", "user();"), "src/lib/people.ts", "calls", "direct"],
    ["load on a repository", ...service("loadTasks", "../repositories/tasks", "loadTasks();"), "src/repositories/tasks.ts", "reads from", "direct"],
    ["a name that only starts like load", ...service("loader", "../repositories/tasks", "loader();"), "src/repositories/tasks.ts", "calls", "direct"],
  ])("labels %s", async (_name, source, content, target, label, kind) => {
    expect(await connection(source, content, target)).toMatchObject({ label, kind });
  });

  it("keeps a type import in a .tsx file with a JSX closing tag", async () => {
    const content = '// view\n\nimport type { T } from "./lib/run";\nexport const View = ({ item }: { item: T }) => <p>{item}</p>;';
    expect(await connection("src/View.tsx", content, "src/lib/run.ts")).toMatchObject({ label: "uses types from", kind: "type-only", evidence: { kind: "static-import", line: 3 } });
  });

  it("reads every module reference form in a .tsx file that the lexer rejects", async () => {
    const content = [
      'import "./lib/effect";',
      'import { type T } from "./lib/inline";',
      'export * from "./lib/star";',
      'export type { T } from "./lib/typed";',
      'export const load = () => import(`./lib/lazy`);',
      'export const item: import("./lib/query").T = "";',
      "export const View = () => <p></p>;",
    ].join("\n");
    const targets = ["effect", "inline", "star", "typed", "lazy", "query"].map((name) => ({ path: `src/lib/${name}.ts`, content: "export const value = 1;" }));
    const graph = await analyzeRepository({ files: [{ path: "src/View.tsx", content }, ...targets], totalTreeEntries: 7 });
    expect(graph.diagram.edges.map(({ target, label, kind, evidence }) => [target, label, kind, evidence?.kind, evidence?.line])).toEqual([
      ["src/lib/effect.ts", "imports", "direct", "static-import", 1],
      ["src/lib/inline.ts", "uses types from", "type-only", "static-import", 2],
      ["src/lib/star.ts", "re-exports", "direct", "re-export", 3],
      ["src/lib/typed.ts", "re-exports", "type-only", "re-export", 4],
      ["src/lib/lazy.ts", "loads", "async", "dynamic-import", 5],
      ["src/lib/query.ts", "uses types from", "type-only", "dynamic-import", 6],
    ]);
  });

  it("falls back to esbuild when a file the lexer rejects also fails in Babel", async () => {
    // Babel rejects the undeclared export, so no usage is read and the call is labelled "imports".
    const content = 'export { Missing };\n\nimport { run } from "./lib/run";\nexport const View = () => <p>{run()}</p>;';
    expect(await connection("src/View.tsx", content, "src/lib/run.ts")).toMatchObject({ label: "imports", kind: "direct", evidence: { kind: "static-import", line: 3 } });
  });

  it("keeps the strongest kind of a repeated pair, in first-seen order", () => {
    const link = (target: string, kind: "direct" | "indirect" | "async" | "type-only") => ({ source: "src/a.ts", target, kind, label: kind });
    const diagram = buildArchitectureDiagram(["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"], [
      link("src/b.ts", "type-only"), link("src/c.ts", "async"), link("src/d.ts", "indirect"),
      link("src/b.ts", "async"), link("src/c.ts", "indirect"), link("src/d.ts", "direct"),
      link("src/d.ts", "type-only"),
    ]);
    expect(diagram.edges.map(({ target, kind, label }) => [target, kind, label])).toEqual([
      ["src/b.ts", "async", "async"], ["src/c.ts", "indirect", "indirect"], ["src/d.ts", "direct", "direct"],
    ]);
    expect(diagram.nodes.find((node) => node.id === "src/a.ts")?.metrics).toEqual({ incoming: 0, outgoing: 3 });
  });
});

describe("RepoAtlas CommonJS require()", () => {
  const analyze = (content: string, path = "src/a.js") => {
    const files = [{ path, content }, { path: "src/b.js", content: "exports.run = () => 1;" }, { path: "lib/index.js", content: "exports.y = 1;" }];
    return analyzeRepository({ files, totalTreeEntries: files.length });
  };
  const links = async (content: string, path?: string) =>
    (await analyze(content, path)).diagram.edges.map(({ target, label, kind, evidence }) => [target, label, kind, evidence?.kind, evidence?.line]);
  const requiresB = (line = 1) => [["src/b.js", "requires", "direct", "require", line]];

  it.each([
    ["an assigned module", "const b = require('./b');"],
    ["a destructured module", 'const { run } = require("./b");'],
    ["a file extension", "const b = require('./b.js');"],
    ["a template without values", "const b = require(`./b`);"],
    ["a chained call", "require('./b').run();"],
    ["a call inside a function", "function load() { return require('./b'); }"],
    ["a top-level return", "if (!process.env.READY) return;\nrequire('./b');", 2],
    ["a createRequire() variable", "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\nconst b = require('./b');", 3],
  ])("links %s", async (_name, content, line = 1) => {
    expect(await links(content)).toEqual(requiresB(line));
  });

  it.each([
    ["src/a.cjs", "const b = require('./b');"],
    ["src/a.ts", "const b = require('./b') as unknown;"],
    ["src/a.tsx", "const b = require('./b');\nexport const View = () => <p>{b.run()}</p>;"],
    ["src/a.js", "const b = require('./b');\nmodule.exports = () => <p>{b.run()}</p>;"],
  ])("links a call in %s: %s", async (path, content) => {
    expect(await links(content, path)).toEqual(requiresB());
  });

  it.each([
    ["a variable", "const name = './b'; require(name);"],
    ["a joined path", "require('./' + name);"],
    ["a template with a value", "require(`./${name}`);"],
    ["a comment", "// require('./b')"],
    ["a string", "const text = \"require('./b')\";"],
    ["another object's method", "loader.require('./b');"],
    ["require.resolve()", "require.resolve('./b');"],
    ["a require parameter", "define(function (require) { require('./b'); });"],
    ["a local require function", "function require(path) { return path; }\nrequire('./b');"],
    ["an imported require", "import { require } from 'loader';\nrequire('./b');"],
  ])("does not guess a link from %s", async (_name, content) => {
    const graph = await analyze(content);
    expect(graph.diagram.edges).toEqual([]);
    expect(graph.analysis?.unresolvedImports).toEqual([]);
  });

  it("resolves folders, lists packages and reports missing files", async () => {
    const graph = await analyze("require('../lib'); require('express'); require('@scope/tool/sub'); require('./missing');");
    expect(graph.diagram.edges.map((edge) => edge.target)).toEqual(["lib/index.js"]);
    expect(graph.edges).toEqual([expect.objectContaining({ source: "src", target: "lib" })]);
    expect(graph.externalDependencies).toEqual(["@scope/tool", "express"]);
    expect(graph.analysis?.unresolvedImports).toEqual([{ file: "src/a.js", specifier: "./missing" }]);
  });

  it("never links a path that leaves the repository to a file inside it", async () => {
    expect(await links("require('../../lib');\nrequire('../../../src/b');")).toEqual([]);
    expect(await links("import '../../lib';")).toEqual([]);
  });

  it("keeps ES module links in a file that also uses require()", async () => {
    expect(await links("import { run } from './b';\nrun();\nconst lib = require('../lib');")).toEqual([
      ["src/b.js", "calls", "direct", "static-import", 1],
      ["lib/index.js", "requires", "direct", "require", 3],
    ]);
  });

  it("reads TypeScript import assignments in a .tsx file that the lexer rejects", async () => {
    const content = "import b = require('./b');\nimport type lib = require('../lib');\nexport const View = () => <p>{b.run()}</p>;";
    expect((await links(content, "src/a.tsx")).map(([target, , kind, evidence]) => [target, kind, evidence])).toEqual([
      ["src/b.js", "direct", "static-import"],
      ["lib/index.js", "type-only", "static-import"],
    ]);
  });
});

describe("RepoAtlas blockedPath", () => {
  it.each([
    "credentials.json",
    "config/secrets.yaml",
    "secrets.yml",
    "secret.toml",
    "credentials.ini",
    "secrets.xml",
    "credentials.txt",
    "CREDENTIALS.JSON",
    "config/credentials/data.json",
    "config/secrets/foo.ts",
    ".env.local",
    "server.key",
    "certs/client.pem",
  ])("blocks sensitive path %s", (path) => {
    expect(blockedPath(path)).toBe(true);
  });

  it.each([
    "src/app.ts",
    "src/credentials.ts",
    "src/secrets.ts",
  ])("allows safe source path %s", (path) => {
    expect(blockedPath(path)).toBe(false);
  });
});
