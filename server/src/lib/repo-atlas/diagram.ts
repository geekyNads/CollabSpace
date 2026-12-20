import { classifyFiles, isApplicationEntry } from "./classification.js";
import type { ArchitectureDiagram, DiagramNode, RelationEvidence } from "./types.js";

export type FileImport = { source: string; target: string; label?: string; evidence?: RelationEvidence };
const MAX_DIAGRAM_EDGES = 12000;

function titleFor(path: string) {
  const file = (path.split("/").at(-1) ?? path).replace(/\.[^.]+$/, "");
  const words = file.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._-]+/g, " ").trim().split(/\s+/).map((word) =>
      ({ github: "GitHub", api: "API", ai: "AI", pr: "PR", id: "ID", oauth: "OAuth", ui: "UI", db: "DB" } as Record<string, string>)[word.toLowerCase()]
      ?? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
  return isApplicationEntry(path) ? words + " entry point" : words;
}

export function buildArchitectureDiagram(paths: string[], imports: FileImport[]): ArchitectureDiagram {
  const files = [...new Set(paths)].filter((path) => !/(^|\/)(__tests__|tests?|fixtures|examples|benchmarks)(\/|$)|\.(test|spec|stories)\./i.test(path));
  const known = new Set(files), classifications = classifyFiles(files);
  const counts = new Map(files.map((path) => [path, { incoming: 0, outgoing: 0 }]));
  const seen = new Set<string>();
  const links = imports.filter(({ source, target }) => {
    const id = source + "->" + target;
    if (source === target || !known.has(source) || !known.has(target) || seen.has(id)) return false;
    seen.add(id);
    const from = counts.get(source), to = counts.get(target);
    if (from) from.outgoing++;
    if (to) to.incoming++;
    return true;
  });
  const groups = new Map<string, { id: string; label: string }>();
  const nodes: DiagramNode[] = files.flatMap((path) => {
    const classification = classifications.get(path);
    if (!classification) return [];
    groups.set(classification.groupId, { id: classification.groupId, label: classification.groupLabel });
    return [{
      id: path, title: titleFor(path), path, groupId: classification.groupId, entryPoint: isApplicationEntry(path),
      role: classification.role, ...(classification.language ? { language: classification.language } : {}),
      description: titleFor(path) + " · " + classification.groupLabel,
      classification: classification.classification, metrics: counts.get(path) ?? { incoming: 0, outgoing: 0 },
    }];
  });
  const edges = links.slice(0, MAX_DIAGRAM_EDGES).map(({ source, target, label, evidence }) => ({
    id: source + "->" + target, source, target, label: label ?? "imports", ...(evidence ? { evidence } : {}),
  }));
  return { groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)), nodes, edges, truncated: links.length > edges.length };
}
