export type SourceFile = { path: string; content: string };

const EXTENSION_LANGUAGES: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  mjs: "js",
  cjs: "js",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  rb: "ruby",
  php: "php",
  cs: "csharp",
  json: "json",
  yml: "yaml",
  yaml: "yaml",
  md: "markdown",
  css: "css",
  scss: "scss",
  html: "html",
  sql: "sql",
  prisma: "prisma",
  sh: "bash",
  ps1: "powershell",
  toml: "toml",
};

export const DEFAULT_NOISE_PATTERNS =
  "**/package-lock.json, **/yarn.lock, **/pnpm-lock.yaml, **/*.test.*, **/*.spec.*, **/*.map";

export function languageForPath(filePath: string): string {
  const ext = filePath.split(".").at(-1)?.toLowerCase() ?? "";
  return EXTENSION_LANGUAGES[ext] ?? "";
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

export function matchesGlobPatterns(filePath: string, patterns: string): boolean {
  const list = patterns
    .split(/[,\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  return list.some((pattern) => {
    let expression = "^";
    for (let i = 0; i < pattern.length; i++) {
      const char = pattern[i] ?? "";
      if (char === "*" && pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          expression += "(?:.*/)?";
          i += 2;
        } else {
          expression += ".*";
          i++;
        }
      } else if (char === "*") {
        expression += "[^/]*";
      } else if (char === "?") {
        expression += "[^/]";
      } else {
        expression += ".+?^$()[]{}|\\".includes(char) ? "\\" + char : char;
      }
    }
    return new RegExp(expression + "$", "i").test(filePath);
  });
}

type TreeNode = {
  name: string;
  isDir: boolean;
  children: Map<string, TreeNode>;
};

export function formatAsciiTree(paths: string[], rootName = "repository"): string {
  const root: TreeNode = { name: rootName, isDir: true, children: new Map() };

  for (const rawPath of [...new Set(paths)].sort()) {
    const parts = rawPath.split("/").filter(Boolean);
    let current = root;
    parts.forEach((part, index) => {
      const isDir = index < parts.length - 1;
      let child = current.children.get(part);
      if (!child) {
        child = { name: part, isDir, children: new Map() };
        current.children.set(part, child);
      } else if (isDir) {
        child.isDir = true;
      }
      current = child;
    });
  }

  const lines = [`└── ${root.name}/`];

  const walk = (node: TreeNode, prefix: string) => {
    const entries = [...node.children.values()].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    entries.forEach((entry, index) => {
      const isLast = index === entries.length - 1;
      const connector = isLast ? "└── " : "├── ";
      lines.push(`${prefix}${connector}${entry.name}${entry.isDir ? "/" : ""}`);
      if (entry.isDir && entry.children.size > 0) {
        walk(entry, prefix + (isLast ? "    " : "│   "));
      }
    });
  };

  walk(root, "    ");
  return lines.join("\n");
}

export function formatGitingestContext(params: {
  repository: string;
  commit: string;
  overview: string;
  files: SourceFile[];
}): { text: string; estimatedTokens: number; formattedTokens: string } {
  const { repository, commit, overview, files } = params;
  const tick = String.fromCharCode(96);
  const fenceFor = (content: string) => {
    const runs = content.match(new RegExp(tick + "+", "g")) ?? [];
    return tick.repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
  };

  const repoSlug = repository.split("/").at(-1) || repository;
  const tree = formatAsciiTree(
    files.map((file) => file.path),
    repoSlug,
  );

  const fileBlocks = files.flatMap(({ path, content }) => {
    const fence = fenceFor(content);
    const lang = languageForPath(path);
    return [
      "",
      "================================================",
      `FILE: ${path}`,
      "================================================",
      `${fence}${lang}`,
      content,
      fence,
    ];
  });

  const body = [
    "Directory structure:",
    tree,
    "",
    "Architecture summary (inferred):",
    overview,
    ...fileBlocks,
  ].join("\n");

  const estimatedTokens = estimateTokenCount(body);
  const formattedTokens = formatTokenCount(estimatedTokens);

  const header = [
    `Repository: ${repository}`,
    `Commit: ${commit}`,
    `Files analyzed: ${files.length}`,
    `Estimated tokens: ~${formattedTokens}`,
    "",
  ].join("\n");

  return {
    text: `${header}${body}`,
    estimatedTokens,
    formattedTokens,
  };
}
