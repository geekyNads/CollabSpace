import type { RepoAtlasDiagram } from "../../api/repoAtlas";
import { keyConnections } from "./connection-priority";

// Keep related files together where possible, while retaining every mapped file.
export function mappedFilePages(diagram: RepoAtlasDiagram, pageSize: number) {
  type File = RepoAtlasDiagram["nodes"][number];
  const byId = new Map(diagram.nodes.map((file) => [file.id, file]));
  const neighbors = new Map<string, string[]>();
  for (const edge of keyConnections(diagram, true)) {
    neighbors.set(edge.source, [...(neighbors.get(edge.source) ?? []), edge.target]);
    neighbors.set(edge.target, [...(neighbors.get(edge.target) ?? []), edge.source]);
  }
  const remaining = new Set([...byId.keys()].sort((a, b) => a.localeCompare(b)));
  const pages: File[][] = [];
  const choose = (ids: Iterable<string>, group?: string) => [...ids].filter((id) => remaining.has(id))
    .sort((a, b) => Number(byId.get(b)?.groupId === group) - Number(byId.get(a)?.groupId === group)
      || (neighbors.get(b)?.length ?? 0) - (neighbors.get(a)?.length ?? 0) || a.localeCompare(b))[0];
  while (remaining.size) {
    const page: File[] = [], frontier = new Set<string>();
    let group: string | undefined;
    while (remaining.size && page.length < Math.max(1, pageSize)) {
      const sameGroup = (ids: Iterable<string>) => [...ids].filter((id) => byId.get(id)?.groupId === group);
      const id = choose(sameGroup(frontier), group) ?? choose(sameGroup(remaining), group)
        ?? choose(frontier, group) ?? choose(remaining, group);
      if (!id) break;
      const file = byId.get(id);
      if (!file) break;
      group ??= file.groupId;
      page.push(file); remaining.delete(id); frontier.delete(id);
      for (const neighbor of neighbors.get(id) ?? []) if (remaining.has(neighbor)) frontier.add(neighbor);
    }
    pages.push(page);
  }
  return pages;
}
