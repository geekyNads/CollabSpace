import { init, parse } from "es-module-lexer";
import { build, transform } from "esbuild";
import { SourceMap } from "node:module";
import type { FileImport } from "./diagram.js";
import { validateDiagram } from "./graph-validation.js";
import { buildArchitectureDiagram } from "./diagram.js";
import { classifyFiles } from "./classification.js";
import { describeRelationship, importedUsages } from "./relationship-labels.js";
import { httpRelationships } from "./http-relationships.js";
import { ARCHITECTURE_SCHEMA_VERSION, type ArchitectureEdge, type ArchitectureGraph, type ArchitectureNode } from "./types.js";

export const MAX_TREE_ENTRIES = 8000;
export const MAX_ANALYZED_FILES = 250;
export const MAX_SOURCE_BYTES = 40_000;
const excludedSegments = new Set(["node_modules", "dist", "build", "coverage", "vendor", "generated", ".git", ".next", ".turbo", "target", "out"]);
const ignoredExtensions = new Set([".lock", ".map", ".min.js", ".min.css", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".pdf", ".zip", ".woff", ".woff2", ".ttf", ".mp4", ".csv", ".sql"]);
const importExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const sourceExtensions = new Set([...importExtensions, ".py", ".go", ".rs", ".java", ".kt", ".php", ".rb", ".cs", ".vue", ".svelte"]);
const manifests = new Set(["package.json", "pnpm-workspace.yaml", "turbo.json", "nx.json", "tsconfig.json", "docker-compose.yml", "dockerfile", "schema.prisma", "pyproject.toml", "requirements.txt", "go.mod", "cargo.toml", "pom.xml", "build.gradle", "composer.json"]);

export type SourceFile = { path: string; content: string; size?: number };
export type TreeFile = { path: string; size?: number; type: "blob" | "tree" };

export function filterRepositoryTree(entries: TreeFile[]) {
  const files = entries.filter((entry) => {
    if (entry.type !== "blob" || !entry.path || entry.path.length > 500) return false;
    const segments = entry.path.split("/");
    if (segments.some((segment) => excludedSegments.has(segment.toLowerCase()))) return false;
    const lower = entry.path.toLowerCase();
    const name = segments.at(-1) ?? "";
    if (name.startsWith(".") && ![".github", ".gitlab"].includes(name.toLowerCase())) return false;
    if (["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "composer.lock", "poetry.lock", "cargo.lock"].includes(name.toLowerCase())) return false;
    if ([...ignoredExtensions].some((ext) => lower.endsWith(ext))) return false;
    if ((entry.size ?? 0) > MAX_SOURCE_BYTES) return false;
    return true;
  });
  return { files: files.slice(0, MAX_ANALYZED_FILES), skipped: Math.max(0, entries.length - Math.min(files.length, MAX_ANALYZED_FILES)), truncated: entries.length > MAX_TREE_ENTRIES || files.length > MAX_ANALYZED_FILES };
}

function languageFor(path: string): string | null {
  const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
  const names: Record<string, string> = { ".ts": "TypeScript", ".tsx": "TypeScript", ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".py": "Python", ".go": "Go", ".rs": "Rust", ".java": "Java", ".kt": "Kotlin", ".php": "PHP", ".rb": "Ruby", ".cs": "C#", ".vue": "Vue", ".svelte": "Svelte" };
  return names[ext] ?? null;
}

function frameworkFor(manifest: string | undefined): string | null {
  if (!manifest) return null;
  const candidates: Array<[RegExp, string]> = [[/"next"\s*:/, "Next.js"], [/"react"\s*:/, "React"], [/"vue"\s*:/, "Vue"], [/"svelte"\s*:/, "Svelte"], [/"@angular\/core"\s*:/, "Angular"], [/"express"\s*:/, "Express"], [/"fastify"\s*:/, "Fastify"], [/"nestjs"|"@nestjs\//, "NestJS"]];
  return candidates.find(([pattern]) => pattern.test(manifest))?.[1] ?? null;
}

function moduleFor(path: string) {
  const parts = path.split("/");
  if (parts.length === 1) return "Root";
  const root = parts[0] ?? "Root";
  const rootLower = root.toLowerCase();
  if ((rootLower === "client" || rootLower === "server") && parts[1]?.toLowerCase() === "src") {
    if (parts.length <= 3) return `${root}/src`;
    const section = parts[2] ?? "src";
    const fileName = parts.at(-1) ?? "";
    const isFile = /\.[a-z0-9]+$/i.test(fileName);
    const fileSlug = fileName.replace(/\.[^.]+$/, "").replace(/\.(service|controller|repository)$/i, "").toLowerCase();
    if (rootLower === "server" && section === "services" && isFile) {
      if (/github|repo-atlas|issue/.test(fileSlug)) return "server/src/services/github";
      if (/execution|analytics|scenario|recovery|delivery|knowledge|agent/.test(fileSlug)) return "server/src/services/delivery";
      return "server/src/services/core";
    }
    if (rootLower === "client" && section === "pages" && isFile) {
      if (/github|repository|repo|issue|contributor|pullrequest|activity/.test(fileSlug)) return "client/src/pages/github";
      if (/execution|delivery|scenario|analytics|recovery|health/.test(fileSlug)) return "client/src/pages/delivery";
      return "client/src/pages/core";
    }
    if (rootLower === "client" && section === "components" && parts.length > 4) {
      return parts[3]?.toLowerCase() === "github" ? "client/src/components/github" : `${root}/src/components/${parts[3]}`;
    }
    if (rootLower === "client" && section === "api" && isFile) return /github|repository|repo|issue/.test(fileSlug) ? "client/src/api/github" : "client/src/api/core";
    return `${root}/src/${section}`;
  }
  if (["src", "app", "packages", "apps", "server", "client", "web", "api", "lib"].includes(root.toLowerCase())) {
    return parts.length > 2 ? `${root}/${parts[1]}` : root;
  }
  return root;
}

function moduleLabel(id: string) {
  if (id === "Root") return "Application entry points";
  if (id === "client/src") return "Web application";
  if (id === "server/src") return "Server application";
  const curated: Record<string, string> = {
    "client/src/pages/core": "Workspace and project pages",
    "client/src/pages/github": "Repository contribution pages",
    "client/src/pages/delivery": "Delivery and execution pages",
    "client/src/components/github": "GitHub interface components",
    "client/src/api/github": "GitHub client API",
    "client/src/api/core": "Application API",
    "server/src/services/github": "GitHub integration services",
    "server/src/services/delivery": "Delivery intelligence services",
    "server/src/services/core": "Workspace and task services",
    "server/src/routes": "API routes",
    "server/src/controllers": "Request controllers",
    "server/src/repositories": "Data repositories",
    "server/src/realtime": "Realtime collaboration",
    "server/src/workers": "Background workers",
    "server/src/queues": "Background job queues",
    "server/src/policy": "Access policies",
  };
  if (curated[id]) return curated[id];
  const leaf = id.split("/").at(-1) ?? id;
  const label = leaf
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._-]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((word) => ({ github: "GitHub", api: "API", oauth: "OAuth", prisma: "Prisma", ui: "UI" }[word.toLowerCase()] ?? `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`))
    .join(" ");
  return `${label}${id.includes("/services/") ? " service" : ""}`;
}

function resolveImport(importPath: string, sourcePath: string, knownPaths: Set<string>, aliases: Array<{ prefix: string; target: string }>) {
  if (!importPath.startsWith(".") && !aliases.some(({ prefix }) => importPath === prefix || importPath.startsWith(`${prefix}/`))) return null;
  const aliased = aliases.find(({ prefix }) => importPath === prefix || importPath.startsWith(`${prefix}/`));
  const base = aliased
    ? `${aliased.target}/${importPath.slice(aliased.prefix.length).replace(/^\//, "")}`
    : `${sourcePath.split("/").slice(0, -1).join("/")}/${importPath}`;
  const normalized: string[] = [];
  for (const part of base.split("/")) {
    if (part === "..") normalized.pop();
    else if (part !== "." && part) normalized.push(part);
  }
  const candidate = normalized.join("/");
  const sourceCandidate = candidate.replace(/\.(js|jsx|mjs|cjs)$/i, "");
  for (const variant of [candidate, ...[".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"].map((ext) => `${sourceCandidate}${ext}`), ...["index.ts", "index.tsx", "index.js", "index.jsx"].map((name) => `${candidate}/${name}`)]) {
    if (knownPaths.has(variant)) return variant;
  }
  return null;
}

function aliasesFromConfig(content: string | undefined) {
  if (!content) return [];
  try {
    const parsed: unknown = JSON.parse(content);
    if (!parsed || typeof parsed !== "object") return [];
    const compiler = (parsed as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } }).compilerOptions;
    if (!compiler?.paths) return [];
    return Object.entries(compiler.paths).flatMap(([pattern, targets]) => {
      const prefix = pattern.replace(/\*$/, "").replace(/\/$/, "");
      const target = targets[0]?.replace(/\*$/, "").replace(/\/$/, "");
      return target ? [{ prefix, target: `${compiler.baseUrl ?? ""}/${target}`.replace(/^\//, "") }] : [];
    });
  } catch { return []; }
}

function cycleNodes(edges: ArchitectureEdge[]) {
  const bySource = new Map<string, string[]>();
  for (const edge of edges) bySource.set(edge.source, [...(bySource.get(edge.source) ?? []), edge.target]);
  const active = new Set<string>();
  const visited = new Set<string>();
  const cycles = new Set<string>();
  const visit = (node: string, path: string[]) => {
    if (active.has(node)) {
      const start = path.indexOf(node);
      path.slice(Math.max(0, start)).forEach((id) => cycles.add(id));
      return;
    }
    if (visited.has(node)) return;
    active.add(node);
    for (const next of bySource.get(node) ?? []) visit(next, [...path, node]);
    active.delete(node);
    visited.add(node);
  };
  bySource.forEach((_targets, node) => visit(node, []));
  return cycles;
}

export async function analyzeRepository(input: { files: SourceFile[]; totalTreeEntries: number; treeTruncated?: boolean }): Promise<ArchitectureGraph> {
  await init;
  const usable = input.files.filter((file) => file.path.length <= 500 && file.content.length <= MAX_SOURCE_BYTES);
  const byPath = new Map(usable.map((file) => [file.path, file]));
  const manifest = byPath.get("package.json")?.content;
  const framework = frameworkFor(manifest);
  const aliases = aliasesFromConfig(byPath.get("tsconfig.json")?.content);
  const codeFiles = usable.filter((file) => sourceExtensions.has(file.path.slice(file.path.lastIndexOf(".")).toLowerCase()));
  const classifications = classifyFiles(codeFiles.map((file) => file.path));
  const moduleFiles = new Map<string, SourceFile[]>();
  for (const file of codeFiles) {
    const module = moduleFor(file.path);
    moduleFiles.set(module, [...(moduleFiles.get(module) ?? []), file]);
  }
  const pathToModule = new Map<string, string>();
  for (const [module, files] of moduleFiles) for (const file of files) pathToModule.set(file.path, module);
  const edgeSet = new Map<string, ArchitectureEdge>();
  const fileImports: FileImport[] = [];
  const unresolvedImports: Array<{ file: string; specifier: string }> = [];
  const knownPaths = new Set(byPath.keys());
  const externalDependencies = new Set<string>();
  let importCount = 0;
  const entryModules = new Set<string>();
  for (const file of codeFiles) {
    if (/(^|\/)(main|index|app|server)\.(tsx?|jsx?|mjs|cjs)$/.test(file.path)) entryModules.add(pathToModule.get(file.path) ?? "");
    if (!importExtensions.has(file.path.slice(file.path.lastIndexOf(".")).toLowerCase())) continue;
    const { usages, references: parsed } = importedUsages(file.path, file.content);
    const typeOnlyStarts = new Set(parsed?.filter((item) => item.typeOnly).map((item) => item.start));
    let lexed: Awaited<ReturnType<typeof parse>>[0] | undefined;
    let importSource = file.content;
    let sourceMap: SourceMap | undefined;
    try {
      [lexed] = parse(file.content);
    } catch {
      // The lexer rejects JSX closing tags. The esbuild output drops type-only imports, so it is the last resort.
      if (!parsed) {
        const extension = file.path.slice(file.path.lastIndexOf(".")).toLowerCase();
        const loader = extension === ".tsx" ? "tsx" : extension === ".jsx" ? "jsx" : extension === ".ts" ? "ts" : null;
        if (!loader) continue;
        try {
          const compiled = await transform(file.content, {
            loader, sourcefile: file.path, jsx: "transform", format: "esm", logLevel: "silent", sourcemap: "external",
            tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
          });
          importSource = compiled.code;
          if (compiled.map) sourceMap = new SourceMap(JSON.parse(compiled.map) as ConstructorParameters<typeof SourceMap>[0]);
          [lexed] = parse(compiled.code);
        } catch { continue; }
      }
    }
    const sourceModule = pathToModule.get(file.path);
    if (!sourceModule) continue;
    const references: Array<{ specifier: string; typeOnly?: boolean; evidence: NonNullable<FileImport["evidence"]> }> = lexed ? []
      : (parsed ?? []).map(({ specifier, kind, line, typeOnly }) => ({ specifier, typeOnly, evidence: { kind, file: file.path, line } }));
    for (const imported of lexed ?? []) {
      if (typeof imported.specifier !== "string") continue;
      const statement = importSource.slice(imported.importStart, imported.importEnd).trimStart();
      const reexport = imported.type === "reexport-star" || /^export\b/.test(statement);
      const kind = imported.type === "dynamic" ? "dynamic-import" : reexport ? "re-export" : "static-import";
      const prefix = importSource.slice(0, imported.importStart);
      const line = prefix.split("\n").length;
      const column = imported.importStart - (prefix.lastIndexOf("\n") + 1);
      const mapped = sourceMap?.findEntry(line - 1, column);
      const originalLine = mapped && "originalLine" in mapped ? mapped.originalLine + 1 : sourceMap ? undefined : line;
      references.push({ specifier: imported.specifier, typeOnly: typeOnlyStarts.has(imported.importStart),
        evidence: { kind, file: file.path, ...(originalLine ? { line: originalLine } : {}) } });
    }
    if (/\brequire\s*\(/.test(file.content)) {
      const ext = file.path.slice(file.path.lastIndexOf(".")).toLowerCase();
      const loader = ext === ".tsx" ? "tsx" : ext === ".ts" ? "ts" : ext === ".jsx" ? "jsx" : "js";
      try {
        const result = await build({ stdin: { contents: file.content, sourcefile: file.path, loader }, bundle: false,
          write: false, metafile: true, logLevel: "silent" });
        for (const input of Object.values(result.metafile?.inputs ?? {})) for (const item of input.imports) {
          if (item.kind === "require-call") references.push({ specifier: item.path, evidence: { kind: "require", file: file.path } });
        }
      } catch { /* The ESM results remain available when a file cannot be parsed. */ }
    }
    for (const { specifier, evidence, typeOnly } of references) {
      if (typeof specifier !== "string") continue;
      const isAlias = aliases.some(({ prefix }) => specifier === prefix || specifier.startsWith(`${prefix}/`));
      if (!specifier.startsWith(".") && !isAlias) {
        const parts = specifier.split("/");
        const packageName = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
        if (packageName) externalDependencies.add(packageName);
      }
      const resolved = resolveImport(specifier, file.path, knownPaths, aliases);
      if (!resolved) {
        if ((specifier.startsWith(".") || isAlias) && unresolvedImports.length < 100) unresolvedImports.push({ file: file.path, specifier });
        continue;
      }
      if (pathToModule.has(resolved)) {
        const usage = typeOnly ? { kind: "type" as const } : evidence.kind === "static-import" ? usages.get(specifier) : undefined;
        const relationship = describeRelationship(file.path, resolved, classifications.get(resolved)?.role, evidence, usage);
        fileImports.push({ source: file.path, target: resolved, ...relationship });
      }
      const targetModule = pathToModule.get(resolved);
      if (!targetModule) continue;
      importCount++;
      if (sourceModule === targetModule) continue;
      const id = `${sourceModule}->${targetModule}`;
      edgeSet.set(id, { id, source: sourceModule, target: targetModule, label: "imports", kind: "IMPORT" });
    }
  }
  const edges = [...edgeSet.values()];
  const cycleIds = cycleNodes(edges);
  const nodes: ArchitectureNode[] = [...moduleFiles.entries()].map(([label, files]) => {
    const moduleLanguages = [...new Set(files.map((file) => languageFor(file.path)).filter((value): value is string => value !== null))];
    return {
      id: label,
      label: moduleLabel(label),
      kind: label === "Root" ? "APP" as const : "MODULE" as const,
      description: `${files.length} source ${files.length === 1 ? "file" : "files"}${moduleLanguages.length ? ` · ${moduleLanguages.join(", ")}` : ""}${framework && label.toLowerCase().includes("client") ? ` · ${framework}` : ""}.`,
      filePaths: files.map((file) => file.path).sort().slice(0, 80),
      language: moduleLanguages[0] ?? null,
      framework: /(^|\/)(src|client|web|app)$/i.test(label) ? framework : null,
      entryPoint: entryModules.has(label),
      circularDependency: cycleIds.has(label),
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
  const hasModules = nodes.length > 0;
  const contracts = httpRelationships(codeFiles, (specifier, source) => resolveImport(specifier, source, knownPaths, aliases));
  const diagram = buildArchitectureDiagram(codeFiles.map((file) => file.path), [...contracts, ...fileImports]);
  validateDiagram(diagram);
  return {
    schemaVersion: ARCHITECTURE_SCHEMA_VERSION,
    overview: hasModules ? `Static structure map for ${nodes.length} code modules, grounded in ${codeFiles.length} source files, ${importCount} resolved local imports, and ${externalDependencies.size} external packages.` : "No supported source files were found in the analyzed repository tree.",
    nodes,
    edges,
    externalDependencies: [...externalDependencies].sort(),
    warnings: [input.treeTruncated ? "Repository analysis reached its file or archive size limits. This map contains a selection of available files." : "", usable.some((file) => file.path.toLowerCase() === "tsconfig.json") && aliases.length === 0 ? "No TypeScript path aliases were resolved from tsconfig.json." : ""].filter(Boolean),
    stats: { filesAnalyzed: usable.length, filesSkipped: Math.max(0, input.totalTreeEntries - usable.length), importCount, truncated: Boolean(input.treeTruncated || input.totalTreeEntries > MAX_ANALYZED_FILES) },
    diagram,
    contextFiles: codeFiles.map((file) => file.path).sort(),
    analysis: { parserVersion: "esm-lexer-esbuild-babel-4", supportedLanguages: ["TypeScript", "JavaScript"], indexedFiles: codeFiles.length, unresolvedImports },
  };
}

export function suggestedArchitectureAreas(graph: ArchitectureGraph, text: string, potentialAreas: string[] = []) {
  const terms = `${text} ${potentialAreas.join(" ")}`.toLowerCase().split(/[^a-z0-9_./-]+/).filter((term) => term.length > 2);
  const uniqueTerms = [...new Set(terms)];
  return graph.nodes.map((node) => {
    const matchedFiles = node.filePaths.filter((path) => uniqueTerms.some((term) => path.toLowerCase().includes(term)));
    const matchedNames = uniqueTerms.filter((term) => node.label.toLowerCase().includes(term));
    const score = matchedFiles.length * 2 + matchedNames.length;
    return { node, score, reason: matchedFiles.length ? `Matching words appear in ${matchedFiles.length} file path${matchedFiles.length === 1 ? "" : "s"}.` : "Module name matches the issue text." };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 4).map(({ node, reason }) => ({ id: node.id, label: node.label, reason, filePaths: node.filePaths.slice(0, 3) }));
}

