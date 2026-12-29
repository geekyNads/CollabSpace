import { classifyFiles, isApplicationEntry } from "./classification.js";
import type { ArchitectureDiagram, DiagramNode, EdgeKind, RelationEvidence } from "./types.js";

export type FileImport = { source: string; target: string; label?: string; kind?: EdgeKind; evidence?: RelationEvidence };
const MAX_DIAGRAM_EDGES = 12000;
const strength: Record<EdgeKind, number> = { direct: 3, indirect: 2, async: 1, "type-only": 0 };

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
  // Replacing a Map value keeps its position, so pairs stay in first-seen order.
  const pairs = new Map<string, FileImport>();
  for (const link of imports) {
    const { source, target } = link, id = source + "->" + target;
    if (source === target || !known.has(source) || !known.has(target)) continue;
    const previous = pairs.get(id);
    if (!previous) {
      const from = counts.get(source), to = counts.get(target);
      if (from) from.outgoing++;
      if (to) to.incoming++;
    }
    if (!previous || strength[link.kind ?? "direct"] > strength[previous.kind ?? "direct"]) pairs.set(id, link);
  }
  const links = [...pairs.values()];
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
  const edges = links.slice(0, MAX_DIAGRAM_EDGES).map(({ source, target, label, kind, evidence }) => ({
    id: source + "->" + target, source, target, label: label ?? "imports", kind: kind ?? "direct", ...(evidence ? { evidence } : {}),
  }));
  return { groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)), nodes, edges, truncated: links.length > edges.length };
}
