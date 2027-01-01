import { describe, expect, it } from "vitest";
import type { RepoAtlasDiagram, RepoAtlasGraph } from "../api/repoAtlas";
import { getEdgeKindText } from "../components/repo-atlas/edge-kind";
import { mermaidSource } from "../components/repo-atlas/mermaid-export";

describe("RepoAtlas edge kinds", () => {
  it("names only the non-direct kinds", () => {
    expect(["indirect", "async", "type-only", "direct", "later-kind", undefined].map((kind) => getEdgeKindText(kind)))
      .toEqual(["indirect", "async", "type only", undefined, undefined, undefined]);
  });

  it("exports non-direct edges as dotted Mermaid arrows", () => {
    const kinds = ["direct", "indirect", "async", "type-only", undefined] as const;
    const diagram: RepoAtlasDiagram = {
      groups: [], truncated: false,
      nodes: ["a.ts", "b.ts"].map((id) => ({ id, path: id, title: id, groupId: "g", entryPoint: false })),
      edges: kinds.map((kind, index) => ({ id: "e" + index, source: "a.ts", target: "b.ts", label: "uses", ...(kind && { kind }) })),
    };
    expect(mermaidSource({ diagram } as RepoAtlasGraph).split("\n").slice(3)).toEqual([
      "  n0 -->|uses| n1",
      "  n0 -.->|uses| n1",
      "  n0 -.->|uses| n1",
      "  n0 -.->|uses| n1",
      "  n0 -->|uses| n1",
    ]);
  });

  it("exports a CommonJS connection with its label", () => {
    const diagram: RepoAtlasDiagram = {
      groups: [], truncated: false,
      nodes: ["a.js", "b.js"].map((id) => ({ id, path: id, title: id, groupId: "g", entryPoint: false })),
      edges: [{ id: "e", source: "a.js", target: "b.js", label: "requires", kind: "direct" }],
    };
    expect(mermaidSource({ diagram } as RepoAtlasGraph).split("\n").at(-1)).toBe("  n0 -->|requires| n1");
  });
});
