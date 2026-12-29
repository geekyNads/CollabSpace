import type { RepoAtlasGraph } from "../../api/repoAtlas";
import { getEdgeKindText } from "./edge-kind";

export function mermaidSource(graph: RepoAtlasGraph) {
  const diagram = graph.diagram;
  if (!diagram) return "flowchart TD";
  const ids = new Map(diagram.nodes.map((node, index) => [node.id, "n" + index]));
  const clean = (value: string) => [...value].map((character) => '"[]<>\r\n'.includes(character) ? " " : character).join("");
  return ["flowchart TD", ...diagram.nodes.map((node) => '  ' + ids.get(node.id) + '["' + clean(node.title) + '<br/>' + clean(node.path) + '"]'),
    ...diagram.edges.map((edge) => "  " + ids.get(edge.source) + (getEdgeKindText(edge.kind) ? " -.->|" : " -->|") + clean(edge.label) + "| " + ids.get(edge.target))].join("\n");
}
