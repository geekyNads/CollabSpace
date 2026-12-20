import type { ArchitectureDiagram } from "./types.js";

export function validateDiagram(graph: ArchitectureDiagram) {
  const groups = new Set(graph.groups.map((group) => group.id));
  const nodes = new Set(graph.nodes.map((node) => node.id));
  const edges = new Set(graph.edges.map((edge) => edge.id));
  if (groups.size !== graph.groups.length || nodes.size !== graph.nodes.length || edges.size !== graph.edges.length) {
    throw new Error("Architecture graph contains duplicate identifiers.");
  }
  for (const node of graph.nodes) {
    if (!groups.has(node.groupId)) throw new Error("Architecture node refers to an unknown group.");
    if (node.metrics && (node.metrics.incoming < 0 || node.metrics.outgoing < 0)) throw new Error("Invalid dependency count.");
  }
  for (const edge of graph.edges) {
    if (!nodes.has(edge.source) || !nodes.has(edge.target)) throw new Error("Architecture connection refers to an unknown file.");
    if (edge.evidence?.line !== undefined && edge.evidence.line < 1) throw new Error("Invalid source line.");
  }
}
