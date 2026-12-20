import type { RepoAtlasDiagram } from "../../api/repoAtlas";
import { keyConnections } from "./connection-priority";

type File = RepoAtlasDiagram["nodes"][number];
type Placement = { file: File; depth: number; parent: string };

// Arrange the current page along useful relationships. Every file is placed.
export function arrangeMappedFiles(diagram: RepoAtlasDiagram) {
  const files = new Map(diagram.nodes.map((file) => [file.id, file]));
  const links = keyConnections(diagram, true);
  const outgoing = new Map<string, string[]>(), incoming = new Map<string, string[]>();
  for (const edge of links) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge.source]);
  }
  const placed = new Map<string, Placement>();
  const seeds = [...files.values()].sort((a, b) => Number(b.entryPoint) - Number(a.entryPoint)
    || Number(incoming.has(a.id)) - Number(incoming.has(b.id))
    || (outgoing.get(b.id)?.length ?? 0) - (outgoing.get(a.id)?.length ?? 0)
    || a.path.localeCompare(b.path));
  for (const seed of seeds) {
    if (placed.has(seed.id)) continue;
    placed.set(seed.id, { file: seed, depth: 0, parent: "" });
    const queue = [seed.id];
    for (let index = 0; index < queue.length; index++) {
      const id = queue[index];
      if (!id) continue;
      const parent = placed.get(id);
      if (!parent) continue;
      const neighbors = [...(outgoing.get(id) ?? []), ...(incoming.get(id) ?? [])];
      for (const next of neighbors) {
        const file = files.get(next);
        if (!file || placed.has(next)) continue;
        placed.set(next, { file, depth: Math.min(parent.depth + 1, 6), parent: id });
        queue.push(next);
      }
    }
  }
  return placed;
}
