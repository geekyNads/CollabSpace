import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RepoAtlasDiagram } from "../api/repoAtlas";
import RepoAtlasDiagramView from "../components/repo-atlas/RepoAtlasDiagram";
import { getNodeRoleStyle } from "../components/repo-atlas/node-role-style";

describe("RepoAtlas diagram role styling", () => {
  it("maps architectural roles to their visual category and badge", () => {
    expect([
      getNodeRoleStyle("entry"),
      getNodeRoleStyle("requests"),
      getNodeRoleStyle("logic"),
      getNodeRoleStyle("data"),
      getNodeRoleStyle("ui"),
      getNodeRoleStyle("jobs"),
    ]).toEqual([
      { className: "atlas-role-entry", label: "Entry" },
      { className: "atlas-role-request", label: "Handler" },
      { className: "atlas-role-logic", label: "Service" },
      { className: "atlas-role-data", label: "Data" },
      { className: "atlas-role-ui", label: "UI" },
      { className: "atlas-role-job", label: "Job" },
    ]);
  });

  it("treats API files as handlers and leaves unknown roles unstyled", () => {
    expect(getNodeRoleStyle(" API ")).toEqual({ className: "atlas-role-request", label: "Handler" });
    expect(getNodeRoleStyle("shared")).toBeUndefined();
    expect(getNodeRoleStyle()).toBeUndefined();
  });
});

describe("RepoAtlas line styles", () => {
  const file = (id: string, role: string) => ({ id, path: id, title: id, role, groupId: "tasks", entryPoint: id === "src/app.ts" });
  const diagram: RepoAtlasDiagram = {
    groups: [{ id: "tasks", label: "Tasks" }],
    nodes: [file("src/app.ts", "entry"), file("src/routes/tasks.ts", "requests"),
      file("src/services/tasks.ts", "logic"), file("src/events/bus.ts", "integration")],
    edges: [
      { id: "a", source: "src/app.ts", target: "src/routes/tasks.ts", label: "mounts routes", kind: "direct" },
      { id: "b", source: "src/routes/tasks.ts", target: "src/services/tasks.ts", label: "delegates to", kind: "indirect" },
      { id: "c", source: "src/services/tasks.ts", target: "src/events/bus.ts", label: "publishes events", kind: "async" },
    ],
    truncated: false,
  };
  const render = (data: RepoAtlasDiagram) =>
    renderToStaticMarkup(createElement(RepoAtlasDiagramView, { diagram: data, sourceUrl: (path: string) => path }));
  const wires = (markup: string) => [...markup.matchAll(/<title>([^<]*)<\/title>.*?class="(atlas-wire-line[^"]*)"/g)]
    .map(([, title, className]) => [title, className]).sort();

  it("dashes only non-direct wires, names their kind and shows a legend", () => {
    const markup = render(diagram);
    expect(wires(markup)).toEqual([
      ["src/app.ts mounts routes src/routes/tasks.ts", "atlas-wire-line"],
      ["src/routes/tasks.ts delegates to (indirect) src/services/tasks.ts", "atlas-wire-line atlas-wire-dashed"],
      ["src/services/tasks.ts publishes events (async) src/events/bus.ts", "atlas-wire-line atlas-wire-dashed"],
    ]);
    expect(markup).toContain("Solid: direct");
    expect(markup).toContain("Dashed: indirect, async or type-only");
  });

  it("leaves a snapshot without kinds as it was", () => {
    const markup = render({ ...diagram, edges: diagram.edges.map(({ id, source, target, label }) => ({ id, source, target, label })) });
    expect(wires(markup).map(([, className]) => className)).toEqual(["atlas-wire-line", "atlas-wire-line", "atlas-wire-line"]);
    expect(markup).not.toContain("atlas-wire-dashed");
    expect(markup).not.toContain("Solid: direct");
  });
});
