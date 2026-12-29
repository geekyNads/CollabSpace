import type { RepoAtlasDiagram } from "../../api/repoAtlas";

type DiagramNode = RepoAtlasDiagram["nodes"][number];
type DiagramEdge = RepoAtlasDiagram["edges"][number];

export function keyConnections(diagram: RepoAtlasDiagram, mapped = false): DiagramEdge[] {
  const nodes = new Map(diagram.nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, number>();
  for (const edge of diagram.edges) outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1);
  const score = (edge: DiagramEdge, source: DiagramNode, target: DiagramNode) => {
    const label = edge.label.toLowerCase();
    if (["mounts routes", "routes to", "delegates to", "requests data", "calls api", "serves",
      "reads from", "writes to", "connects to data", "publishes events", "subscribes to", "enqueues"].includes(label)) return 10;
    if (label === "connects to") return 8;
    if (label === "uses middleware") return 5;
    if (label === "renders") {
      return /(^|\/)(pages|screens|views)\//i.test(target.path) || target.entryPoint
        || (source.entryPoint && /(^|\/)(App|Shell)\.[jt]sx?$/i.test(target.path)) ? 8 : 0;
    }
    if (label === "calls service" || label === "uses hook") return 7;
    if (label === "uses" && source.entryPoint && target.entryPoint) return 7;
    // Older snapshots may only contain import labels. Keep a small number of
    // structurally important imports so their entry points are still connected.
    if (label === "imports" || label === "requires" || label === "re-exports") {
      const structural = /(^|\/)(pages|routes|controllers|services|repositories)\/|\.(routes|controller|service|repository)\./i.test(target.path);
      if (target.entryPoint) return 5;
      if (structural && (source.entryPoint || (outgoing.get(target.id) ?? 0) >= 2)) return 3;
      if (source.entryPoint) return 1;
    }
    if (label === "calls") return ["requests", "integration", "jobs"].includes(target.role ?? "") ? 6 : 0;
    if (label === "loads" && source.entryPoint && ["ui", "logic"].includes(target.role ?? "")) return 5;
    return 0;
  };
  const ranked = diagram.edges.flatMap((edge) => {
    const source = nodes.get(edge.source), target = nodes.get(edge.target);
    if (!source || !target) return [];
    const importance = score(edge, source, target);
    return importance ? [{ edge, importance, targetLinks: outgoing.get(target.id) ?? 0 }] : [];
  }).sort((a, b) => b.importance - a.importance || b.targetLinks - a.targetLinks || a.edge.id.localeCompare(b.edge.id));
  const strongSources = new Set(ranked.filter((item) => item.importance > 5).map((item) => item.edge.source));
  const counts = new Map<string, number>();
  return ranked.flatMap(({ edge, importance }) => {
    // Prefer observed usage. Structural imports are a fallback for older maps.
    if (importance <= 5 && strongSources.has(edge.source)) return [];
    const count = counts.get(edge.source) ?? 0;
    if (count >= (importance <= 5 ? 1 : mapped ? 6 : 3)) return [];
    counts.set(edge.source, count + 1);
    return [edge];
  });
}
