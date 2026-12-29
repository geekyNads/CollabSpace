import type { RepoAtlasDiagram } from "../../api/repoAtlas";
import { placeDiagramFlow } from "./flow-layout";
import { keyConnections } from "./connection-priority";
import { arrangeMappedFiles } from "./mapped-file-layout";

type File = RepoAtlasDiagram["nodes"][number];
type Link = RepoAtlasDiagram["edges"][number];
type Placement = { file: File; depth: number; parent: string };
export type PlacedFile = { file: File; x: number; y: number; tone: number };
export type DiagramCluster = { id: string; label: string; x: number; y: number; width: number; height: number; tone: number };
export type Wire = { id: string; source: string; target: string; path: string; label: string; kind?: Link["kind"]; labelX: number; labelY: number };
export type DiagramLayout = { files: PlacedFile[]; clusters: DiagramCluster[]; wires: Wire[]; width: number; height: number };

export const FILE_WIDTH = 200;
export const FILE_HEIGHT = 68;

export function buildDiagramLayout(diagram: RepoAtlasDiagram, columns: number, allFiles: boolean, allLinks: boolean): DiagramLayout {
  if (allFiles) {
    const selected = arrangeMappedFiles(diagram);
    const displayed = allLinks ? diagram.edges : keyConnections(diagram, true).slice(0, 24);
    return placeDiagramFlow(selected, displayed, new Set(), columns, true, FILE_WIDTH, FILE_HEIGHT, diagram.groups);
  }
  const byId = new Map(diagram.nodes.map((file) => [file.id, file]));
  // Select and position files independently of the connection filter.
  const links = diagram.edges.filter((edge) => edge.source !== edge.target && byId.has(edge.source) && byId.has(edge.target));
  const outgoing = new Map<string, Link[]>(), incoming = new Map<string, Link[]>();
  for (const edge of links) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
  }
  const importance = (file: File) => (file.entryPoint ? 12 : 0)
    + Math.min(10, (outgoing.get(file.id)?.length ?? 0))
    + Math.min(6, (incoming.get(file.id)?.length ?? 0));
  const rowLimit = columns >= 3 ? 4 : columns >= 2 ? 2 : 1;
  const roleWeight: Record<string, number> = { entry: 12, ui: 16, api: 16, requests: 18, logic: 17, jobs: 8, data: 8, integration: 10, shared: -16 };
  const ordered = [...byId.values()].sort((a, b) => importance(b) - importance(a) || a.path.localeCompare(b.path));
  const selected = new Map<string, Placement>(), primary = new Set<string>(), children = new Map<string, number>(), depths = new Map<number, number>();
  const add = (file: File, depth: number, parent: string) => {
    selected.set(file.id, { file, depth, parent });
    depths.set(depth, (depths.get(depth) ?? 0) + 1);
    if (parent) children.set(parent, (children.get(parent) ?? 0) + 1);
  };
  // Independent entry points start each application or package.
  const scopes = new Set<string>();
  const rootPriority = (file: File) => /(^|\/)main\./i.test(file.path) ? 4 : /(^|\/)(index|server)\./i.test(file.path) ? 3 : 1;
  const linkedSources = new Set(links.map((edge) => edge.source));
  const roots = ordered.filter((file) => file.entryPoint && linkedSources.has(file.id)).sort((a, b) => {
    const incomingCount = (file: File) => (incoming.get(file.id) ?? []).filter((edge) => byId.get(edge.source)?.entryPoint).length;
    return rootPriority(b) - rootPriority(a) || incomingCount(a) - incomingCount(b) || importance(b) - importance(a) || a.path.localeCompare(b.path);
  });
  for (const file of roots) {
    const scope = file.path.split("/")[0] ?? file.path;
    if (!scopes.has(scope) && scopes.size < 3) { add(file, 0, ""); scopes.add(scope); }
  }
  if (!selected.size) {
    const first = ordered.find((file) => linkedSources.has(file.id)) ?? ordered[0];
    if (first) add(first, 0, "");
  }
  const limit = allFiles ? ordered.length : Math.min(columns === 1 ? 9 : 16, ordered.length);
  while (selected.size < limit) {
    const candidates = links.flatMap((edge) => {
      const parent = selected.get(edge.source), file = byId.get(edge.target);
      if (!parent || !file || selected.has(file.id)) return [];
      if (!allFiles && ((depths.get(parent.depth + 1) ?? 0) >= rowLimit || (children.get(edge.source) ?? 0) >= 2)) return [];
      const rank = (roleWeight[file.role ?? file.groupId] ?? 0) + Math.min(5, outgoing.get(file.id)?.length ?? 0)
        - parent.depth * 5 - (children.get(edge.source) ?? 0) * 5;
      return [{ edge, file, parent, rank }];
    }).sort((a, b) => b.rank - a.rank || a.file.path.localeCompare(b.file.path));
    const next = candidates[0];
    if (next) {
      primary.add(next.edge.id);
      add(next.file, next.parent.depth + 1, next.edge.source);
    } else {
      const independent = ordered.find((file) => !selected.has(file.id));
      if (!independent) break;
      add(independent, 0, "");
    }
  }
  if (!allFiles) {
    // Keep the original overview selection and include its application entry
    // chain when it was missed by the initial topology walk.
    let added = 0;
    for (const file of ordered.filter((item) => item.entryPoint)) {
      if (!selected.has(file.id) && added < 8) { add(file, 0, ""); added++; }
    }
    const entryChain = [...selected.values()].filter(({ file }) => file.entryPoint);
    for (const parent of entryChain) {
      const next = (outgoing.get(parent.file.id) ?? []).flatMap((edge) => {
        const file = byId.get(edge.target);
        if (!file || selected.has(file.id) || (!file.entryPoint && !/(^|\/)(pages|screens|views|routes)\//i.test(file.path))) return [];
        return [{ edge, file }];
      }).sort((a, b) => Number(b.file.entryPoint) - Number(a.file.entryPoint)
        || (outgoing.get(b.file.id)?.length ?? 0) - (outgoing.get(a.file.id)?.length ?? 0)
        || a.file.path.localeCompare(b.file.path));
      for (const { edge, file } of next.slice(0, 2)) {
        if (added >= 8 || selected.has(file.id)) break;
        primary.add(edge.id); add(file, Math.min(parent.depth + 1, 5), parent.file.id); added++;
        if (file.entryPoint) entryChain.push({ file, depth: Math.min(parent.depth + 1, 5), parent: parent.file.id });
      }
    }
  }
  const visibleLinks = links.filter((edge) => selected.has(edge.source) && selected.has(edge.target));
  const keyLinks = keyConnections({ ...diagram, edges: visibleLinks }, allFiles);
  const displayed = allLinks ? visibleLinks : keyLinks.slice(0, 32);
  return placeDiagramFlow(selected, displayed, primary, columns, true, FILE_WIDTH, FILE_HEIGHT, diagram.groups);
}
