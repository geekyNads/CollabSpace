import { describe, expect, it } from "vitest";
import type { RepoAtlasDiagram } from "../api/repoAtlas";
import { buildDiagramLayout, FILE_HEIGHT, FILE_WIDTH } from "../components/repo-atlas/diagram-layout";
import { keyConnections } from "../components/repo-atlas/connection-priority";
import { mappedFilePages } from "../components/repo-atlas/mapped-file-pages";

const file = (id: string, role: string, groupId = "tasks") => ({
  id, path: id, title: id.split("/").at(-1) ?? id, role, groupId, entryPoint: id === "src/app.ts",
});
const diagram: RepoAtlasDiagram = {
  groups: [{ id: "tasks", label: "Tasks" }, { id: "other", label: "Other" }],
  nodes: [file("src/app.ts", "entry"), file("src/routes/tasks.ts", "requests"),
    file("src/services/tasks.ts", "logic"), file("src/shared/helper.ts", "shared", "other")],
  edges: [
    { id: "a", source: "src/app.ts", target: "src/routes/tasks.ts", label: "mounts routes" },
    { id: "b", source: "src/routes/tasks.ts", target: "src/services/tasks.ts", label: "delegates to" },
    { id: "c", source: "src/app.ts", target: "src/shared/helper.ts", label: "imports" },
  ],
  truncated: false,
};

describe("repository architecture layout", () => {
  it("prioritizes meaningful relationships over raw imports", () => {
    expect(keyConnections(diagram).map((edge) => edge.id)).toEqual(["a", "b"]);
  });

  it("keeps cards apart and displays labeled links in the overview", () => {
    const layout = buildDiagramLayout(diagram, 3, false, false);
    expect(layout.wires.map((wire) => wire.label)).toEqual(expect.arrayContaining(["mounts routes", "delegates to"]));
    for (const [index, a] of layout.files.entries()) for (const b of layout.files.slice(index + 1)) {
      expect(a.x + FILE_WIDTH <= b.x || b.x + FILE_WIDTH <= a.x ||
        a.y + FILE_HEIGHT <= b.y || b.y + FILE_HEIGHT <= a.y).toBe(true);
    }
    expect(layout.clusters.every((cluster) => cluster.width > 0 && cluster.height > 0)).toBe(true);
  });

  it("keeps older import-only maps connected", () => {
    const legacy = { ...diagram, edges: diagram.edges.map((edge) => ({ ...edge, label: "imports" })) };
    const layout = buildDiagramLayout(legacy, 3, false, false);
    expect(layout.files.length).toBeGreaterThan(1);
    expect(layout.wires.length).toBeGreaterThan(0);
  });

  it("keeps overview nodes when connection priorities change", () => {
    const ids = (data: RepoAtlasDiagram, allLinks: boolean) =>
      buildDiagramLayout(data, 3, false, allLinks).files.map(({ file }) => file.id).sort();
    const legacy = { ...diagram, edges: diagram.edges.map((edge) => ({ ...edge, label: "imports" })) };
    expect(ids(diagram, false)).toEqual(diagram.nodes.map((node) => node.id).sort());
    expect(ids(diagram, true)).toEqual(ids(diagram, false));
    expect(ids(legacy, false)).toEqual(ids(diagram, false));
  });

  it("keeps all mapped files and places useful neighbors together", () => {
    const pages = mappedFilePages(diagram, 3);
    expect(pages.flat().map((file) => file.id).sort()).toEqual(diagram.nodes.map((file) => file.id).sort());
    expect(pages[0]?.map((file) => file.id)).toEqual(expect.arrayContaining(["src/app.ts", "src/routes/tasks.ts", "src/services/tasks.ts"]));
  });

  it("keeps HTTP contract links and gives mapped views more room for useful links", () => {
    const extra = Array.from({ length: 5 }, (_, index) => file("src/routes/extra" + index + ".ts", "requests"));
    const data = { ...diagram, nodes: [...diagram.nodes, ...extra], edges: [...diagram.edges,
      ...extra.map((node, index) => ({ id: "extra" + index, source: "src/app.ts", target: node.id, label: index ? "mounts routes" : "calls API" }))] };
    expect(keyConnections(data, true).some((edge) => edge.label === "calls API")).toBe(true);
    expect(keyConnections(data, true).length).toBeGreaterThan(keyConnections(data).length);
  });

  it("carries the edge kind to its wire and leaves a missing kind missing", () => {
    const typed = { ...diagram, edges: diagram.edges.map((edge) => edge.id === "a" ? { ...edge, kind: "async" as const } : edge) };
    const wires = new Map(buildDiagramLayout(typed, 3, false, true).wires.map((wire) => [wire.id, wire]));
    expect(wires.get("a")).toHaveProperty("kind", "async");
    expect(wires.get("b")).toBeDefined();
    expect(wires.get("b")).not.toHaveProperty("kind");
  });

  it("ranks queued work as a key connection", () => {
    const queued = { ...diagram, edges: [{ id: "q", source: "src/app.ts", target: "src/services/tasks.ts", label: "enqueues" }] };
    expect(keyConnections(queued).map((edge) => edge.id)).toEqual(["q"]);
  });
});
