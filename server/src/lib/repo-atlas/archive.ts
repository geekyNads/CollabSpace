import { entries } from "tar";
import { filterRepositoryTree, MAX_ANALYZED_FILES, MAX_SOURCE_BYTES, MAX_TREE_ENTRIES, type SourceFile } from "./analyzer.js";

const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const sourceOrManifest = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|php|rb|cs|vue|svelte)$/i;
const manifests = new Set(["package.json", "tsconfig.json", "pnpm-workspace.yaml", "turbo.json", "nx.json", "docker-compose.yml", "dockerfile", "schema.prisma", "pyproject.toml", "requirements.txt", "go.mod", "cargo.toml", "pom.xml", "build.gradle", "composer.json", "readme.md"]);

// Read the GitHub archive as a stream. Nothing is written to the filesystem.
export async function readRepositoryArchive(body: ReadableStream<Uint8Array>) {
  const buckets = new Map<string, SourceFile[]>();
  let fileCount = 0;
  let candidateCount = 0;
  let totalEntries = 0;
  let totalBytes = 0;
  let truncated = false;

  for await (const entry of entries(body)) {
    const separator = entry.path.indexOf("/");
    if (separator < 0) continue;
    const path = entry.path.slice(separator + 1);
    if (!path) continue;
    totalEntries++;
    totalBytes += entry.size;
    if (totalEntries > MAX_TREE_ENTRIES || totalBytes > MAX_ARCHIVE_BYTES) {
      truncated = true;
      break;
    }
    if (entry.type !== "File" || entry.size > MAX_SOURCE_BYTES) continue;
    if (!filterRepositoryTree([{ path, size: entry.size, type: "blob" }]).files.length) continue;
    const name = path.split("/").at(-1)?.toLowerCase() ?? "";
    if (!sourceOrManifest.test(path) && !manifests.has(name)) continue;
    candidateCount++;
    const root = path.includes("/") ? path.split("/")[0] ?? "root" : "root";
    const bucket = buckets.get(root) ?? [];
    if (fileCount >= MAX_ANALYZED_FILES) {
      const largest = [...buckets.values()].reduce<SourceFile[]>((best, current) => current.length > best.length ? current : best, []);
      if (bucket.length >= largest.length || !largest.length) continue;
      largest.pop();
      fileCount--;
    }
    const content = await entry.text();
    if (content.length > MAX_SOURCE_BYTES) continue;
    bucket.push({ path, content, size: entry.size });
    buckets.set(root, bucket);
    fileCount++;
  }
  return { files: [...buckets.values()].flat(), totalEntries, truncated: truncated || candidateCount > MAX_ANALYZED_FILES };
}
