import type { ArchitectureRole } from "./types.js";

const roleNames: Record<ArchitectureRole, string> = {
  entry: "Entry points", ui: "User interface", api: "API clients", requests: "Request handling",
  logic: "Application logic", jobs: "Background processing", data: "Data access",
  integration: "Integrations", shared: "Shared modules",
};
const ignored = new Set(("src source app main index server client web frontend backend api app page pages view views screen screens component components layout layouts ui hook hooks use context store state route routes router controller controllers handler handlers endpoint endpoints service services repository repositories model models schema database db prisma worker workers queue queues job jobs consumer consumers lib utils util utility utilities shared common core types type config configuration module modules index platform application logic data test tests spec file files integration integrations adapter adapters provider providers").split(" "));
const extensions: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", java: "Java", go: "Go", rs: "Rust", php: "PHP", cs: "C#",
};

export function isApplicationEntry(path: string) {
  return /(^|\/)(main|app|server|index)\.(tsx?|jsx?|mjs|cjs)$/i.test(path)
    && (path.split("/").length <= 3 || (path.split("/").length <= 5 && path.split("/").at(-2) === "src"))
    && !/(^|\/)(components|pages|routes|controllers|services|repositories|tests)\//i.test(path);
}

function roleFor(path: string): ArchitectureRole {
  const p = path.toLowerCase();
  if (isApplicationEntry(path)) return "entry";
  if (/(^|\/)(workers|queues|jobs|consumers)\//.test(p) || /\.(worker|queue)\./.test(p)) return "jobs";
  if (/(^|\/)(repositories|models|database|db|storage|prisma)\//.test(p) || /\.(repository|model)\./.test(p)) return "data";
  if (/(^|\/)(routes|controllers|handlers|endpoints)\//.test(p) || /\.(routes?|controller|handler)\./.test(p)) return "requests";
  if (/(^|\/)(integrations|adapters|connectors)\//.test(p)) return "integration";
  if (/(^|\/)(client|web|frontend)\/.*\/api\/|(^|\/)api\/.*\.(ts|js)$/.test(p)) return "api";
  if (/(^|\/)(services|hooks|context|domain|usecases|store|state)\//.test(p) || /\.service\./.test(p)) return "logic";
  if (/(^|\/)(components|pages|views|screens|layouts|ui)\//.test(p) || /\.(tsx|jsx)$/.test(p)) return "ui";
  return "shared";
}

function words(path: string) {
  const basename = (path.split("/").at(-1) ?? "").replace(/\.[^.]+$/, "");
  const parent = path.split("/").at(-2) ?? "";
  return [...new Set((basename + " " + parent).replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/)
    .map((word) => word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word)
    .filter((word) => word.length >= 3 && !ignored.has(word)))];
}

function display(word: string) {
  return ({ github: "GitHub", oauth: "OAuth", sql: "SQL", http: "HTTP" } as Record<string, string>)[word]
    ?? word.charAt(0).toUpperCase() + word.slice(1);
}

export function classifyFiles(paths: string[]) {
  const roles = new Map(paths.map((path) => [path, roleFor(path)]));
  const tokens = new Map(paths.map((path) => [path, words(path)]));
  const occurrences = new Map<string, { count: number; roles: Set<ArchitectureRole> }>();
  for (const path of paths) for (const word of tokens.get(path) ?? []) {
    const item = occurrences.get(word) ?? { count: 0, roles: new Set<ArchitectureRole>() };
    item.count++; item.roles.add(roles.get(path) ?? "shared"); occurrences.set(word, item);
  }
  return new Map(paths.map((path) => {
    const role = roles.get(path) ?? "shared";
    const candidates = (tokens.get(path) ?? []).filter((word) => {
      const item = occurrences.get(word);
      return item && (item.roles.size >= 2 || item.count >= 3);
    }).sort((a, b) => {
      const aa = occurrences.get(a), bb = occurrences.get(b);
      return (bb?.roles.size ?? 0) - (aa?.roles.size ?? 0) || (bb?.count ?? 0) - (aa?.count ?? 0);
    });
    const domain = role === "entry" ? undefined : candidates[0];
    const groupId = domain ? "domain:" + domain : "role:" + role;
    const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
    const language = extensions[extension];
    return [path, {
      role, groupId, groupLabel: domain ? display(domain) : roleNames[role], ...(language ? { language } : {}),
      classification: {
        method: "path-and-structure" as const,
        confidence: domain ? "medium" as const : role === "shared" ? "low" as const : "high" as const,
        evidence: [path, domain ? "Name shared across related files: " + domain : "Directory and filename conventions"] as string[],
      },
    }] as const;
  }));
}
