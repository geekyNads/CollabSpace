import { afterEach, describe, expect, it, vi } from "vitest";
import type { RepoAtlasDiagram } from "../api/repoAtlas";
import { buildDiagramLayout } from "../components/repo-atlas/diagram-layout";
import {
  buildExportFilename,
  buildMermaidLiveUrl,
  copyTextToClipboard,
  downloadBlob,
  downloadText,
  escapeMermaidLabel,
  resolvePngExportSize,
  serializeDiagramMermaid,
  serializeDiagramSvg,
} from "../components/repo-atlas/diagram-export";

const baseDiagram: RepoAtlasDiagram = {
  groups: [
    { id: "api", label: "API Layer (HTTP)" },
    { id: "logic", label: "Core Services" },
    { id: "empty-group", label: "Unused Group" },
  ],
  nodes: [
    {
      id: "src/routes/users.ts",
      title: "Users Router",
      path: "src/routes/users.ts",
      groupId: "api",
      entryPoint: true,
      role: "requests",
    },
    {
      id: "src/services/users.ts",
      title: "Users Service",
      path: "src/services/users.ts",
      groupId: "logic",
      entryPoint: false,
      role: "logic",
    },
    {
      id: "src/utils/helper.ts",
      title: "Helper",
      path: "src/utils/helper.ts",
      groupId: "missing-group",
      entryPoint: false,
    },
  ],
  edges: [
    { id: "e1", source: "src/routes/users.ts", target: "src/services/users.ts", label: "delegates to" },
    { id: "e2", source: "src/services/users.ts", target: "non-existent.ts", label: "broken link" },
    { id: "e3", source: "missing-source.ts", target: "src/utils/helper.ts", label: "also broken" },
  ],
  truncated: false,
};

function decodeMermaidLivePayload(url: string): {
  code: string;
  mermaid: { theme: string };
  autoSync: boolean;
  updateDiagram: boolean;
} {
  const prefix = "https://mermaid.live/edit#base64:";
  expect(url.startsWith(prefix)).toBe(true);
  const b64url = url.slice(prefix.length);
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64url.length / 4) * 4, "=");
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as {
    code: string;
    mermaid: { theme: string };
    autoSync: boolean;
    updateDiagram: boolean;
  };
}

describe("diagram-export", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe("buildExportFilename", () => {
    it("includes sanitized repo name and 8-char commit SHA prefix", () => {
      expect(buildExportFilename("CollabSpace", "5961d72abcdef123", "svg")).toBe(
        "collabspace-5961d72a-architecture.svg",
      );
      expect(buildExportFilename("My Repo / v2!", "ABCDEF123456", "png")).toBe(
        "my-repo-v2-abcdef12-architecture.png",
      );
      expect(buildExportFilename("owner_repo", "12345678", "mmd")).toBe(
        "owner_repo-12345678-architecture.mmd",
      );
    });

    it("omits SHA cleanly when missing and falls back for empty repo names", () => {
      expect(buildExportFilename("CollabSpace", null, "mmd")).toBe("collabspace-architecture.mmd");
      expect(buildExportFilename("   ", "deadbeef99", "svg")).toBe("repository-deadbeef-architecture.svg");
    });
  });

  describe("escapeMermaidLabel", () => {
    it("escapes quotes, hashes, angle brackets, pipes, and newlines without over-escaping brackets", () => {
      expect(
        escapeMermaidLabel('Say "hi" [v1] (ok) {x} #quot; <tag>\nnext | pipe', {
          multiline: true,
          escapePipes: true,
        }),
      ).toBe("Say #quot;hi#quot; [v1] (ok) {x} #35;quot; #lt;tag#gt;<br/>next #124; pipe");

      expect(
        escapeMermaidLabel("Group [A] (1)\r\nLine 2 | pipe", {
          multiline: false,
          escapePipes: false,
        }),
      ).toBe("Group [A] (1) Line 2 | pipe");
    });
  });

  describe("serializeDiagramMermaid", () => {
    it("outputs flowchart TD with subgraphs for non-empty groups, ungrouped nodes, and valid edges only", () => {
      const output = serializeDiagramMermaid(baseDiagram);
      expect(output).toBe(
        [
          "flowchart TD",
          '  subgraph api["API Layer (HTTP)"]',
          '    src_routes_users_ts["Users Router<br/>src/routes/users.ts"]',
          "  end",
          '  subgraph logic["Core Services"]',
          '    src_services_users_ts["Users Service<br/>src/services/users.ts"]',
          "  end",
          '  src_utils_helper_ts["Helper<br/>src/utils/helper.ts"]',
          '  src_routes_users_ts -->|"delegates to"| src_services_users_ts',
        ].join("\n"),
      );
      expect(output).not.toContain("Unused Group");
      expect(output).not.toContain("broken link");
      expect(output).not.toContain("also broken");
    });

    it("returns bare flowchart TD for empty or missing diagrams", () => {
      expect(serializeDiagramMermaid(null)).toBe("flowchart TD");
      expect(serializeDiagramMermaid({ groups: [], nodes: [], edges: [], truncated: false })).toBe("flowchart TD");
    });

    it("handles reserved keywords, numeric starts, and ID collisions across nodes and groups", () => {
      const tricky: RepoAtlasDiagram = {
        groups: [
          { id: "end", label: 'End "Group"\nLine 2' },
          { id: "a-b", label: "Group A/B" },
        ],
        nodes: [
          { id: "end", title: "end", path: "src/end.ts", groupId: "end", entryPoint: false },
          { id: "END", title: "END", path: "src/END.ts", groupId: "end", entryPoint: false },
          { id: "a-b", title: "Node A-B", path: "src/a-b.ts", groupId: "a-b", entryPoint: false },
          { id: "a/b", title: "Node A/B", path: "src/a/b.ts", groupId: "a-b", entryPoint: false },
          { id: "123", title: "Numeric", path: "src/123.ts", groupId: "", entryPoint: false },
        ],
        edges: [
          { id: "e1", source: "end", target: "END", label: 'calls "x" | y\nz <1>' },
          { id: "e2", source: "a-b", target: "a/b", label: "   " },
        ],
        truncated: false,
      };

      const output = serializeDiagramMermaid(tricky);
      expect(output).toContain('subgraph group_end["End #quot;Group#quot; Line 2"]');
      expect(output).toContain('node_end["end<br/>src/end.ts"]');
      expect(output).toContain('node_END_2["END<br/>src/END.ts"]');
      expect(output).toContain('subgraph a_b_3["Group A/B"]');
      expect(output).toContain('a_b["Node A-B<br/>src/a-b.ts"]');
      expect(output).toContain('a_b_2["Node A/B<br/>src/a/b.ts"]');
      expect(output).toContain('node_123["Numeric<br/>src/123.ts"]');
      expect(output).toContain('node_end -->|"calls #quot;x#quot; #124; y z #lt;1#gt;"| node_END_2');
      expect(output).toContain("a_b --> a_b_2");
      // Verify no bare reserved `end` was used as an ID
      expect(output).not.toMatch(/^\s+end\[/m);
      expect(output).not.toMatch(/subgraph end\[/m);
    });
  });

  describe("buildMermaidLiveUrl", () => {
    it("encodes the new Mermaid output including non-ASCII labels and theme", () => {
      const unicodeDiagram: RepoAtlasDiagram = {
        groups: [{ id: "g1", label: "Módulos 日本語 🚀" }],
        nodes: [
          { id: "n1", title: "Entrée café", path: "src/café.ts", groupId: "g1", entryPoint: true },
          { id: "n2", title: "出力处理器", path: "src/output.ts", groupId: "g1", entryPoint: false },
        ],
        edges: [{ id: "e1", source: "n1", target: "n2", label: "sends → données" }],
        truncated: false,
      };

      const url = buildMermaidLiveUrl(unicodeDiagram, "dark");
      const payload = decodeMermaidLivePayload(url);
      expect(payload.code).toBe(serializeDiagramMermaid(unicodeDiagram));
      expect(payload.code).toContain("subgraph g1");
      expect(payload.code).toContain("Entrée café");
      expect(payload.code).toContain("出力处理器");
      expect(payload.code).toContain("sends → données");
      expect(payload.mermaid.theme).toBe("dark");
      expect(payload.autoSync).toBe(true);
      expect(payload.updateDiagram).toBe(true);
    });
  });

  describe("serializeDiagramSvg", () => {
    it("generates standalone pure SVG without foreignObject or external assets for light and dark themes", () => {
      const layout = buildDiagramLayout(baseDiagram, 3, false, false);
      const lightSvg = serializeDiagramSvg(layout, {
        theme: "light",
        title: 'Repo & "Arch" <view>',
      });
      const darkSvg = serializeDiagramSvg(layout, { theme: "dark" });

      expect(lightSvg).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(lightSvg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(lightSvg).toContain(`viewBox="0 0 ${Math.ceil(layout.width)} ${Math.ceil(layout.height)}"`);
      expect(lightSvg).toContain('fill="#f4eefb"');
      expect(lightSvg).toContain("Repo &amp; &quot;Arch&quot; &lt;view&gt;");
      expect(lightSvg).toContain("HANDLER");
      expect(lightSvg).toContain("SERVICE");
      expect(lightSvg).not.toContain("<foreignObject");
      expect(lightSvg).not.toContain("color-mix(");
      expect(lightSvg).not.toContain("@import");

      expect(darkSvg).toContain('fill="#2d233b"');
      expect(darkSvg).toContain("#e0f2fe");
    });

    it("preserves dashed non-direct edges in both Mermaid and SVG exports", () => {
      const kindDiagram: RepoAtlasDiagram = {
        groups: [],
        nodes: [
          { id: "a.ts", title: "A", path: "a.ts", groupId: "g", entryPoint: true },
          { id: "b.ts", title: "B", path: "b.ts", groupId: "g", entryPoint: false },
          { id: "c.ts", title: "C", path: "c.ts", groupId: "g", entryPoint: false },
        ],
        edges: [
          { id: "e1", source: "a.ts", target: "b.ts", label: "calls", kind: "direct" },
          { id: "e2", source: "b.ts", target: "c.ts", label: "publishes", kind: "async" },
        ],
        truncated: false,
      };
      const mermaid = serializeDiagramMermaid(kindDiagram);
      expect(mermaid).toContain('a_ts -->|"calls"| b_ts');
      expect(mermaid).toContain('b_ts -.->|"publishes"| c_ts');

      const svg = serializeDiagramSvg(buildDiagramLayout(kindDiagram, 3, false, true), { theme: "light" });
      expect(svg.match(/stroke-dasharray="6 4"/g)).toHaveLength(1);
      expect(svg).toContain('stroke-linecap="butt"');
    });
  });

  describe("resolvePngExportSize", () => {
    it("scales by 2x normally and clamps to respect browser canvas limits", () => {
      expect(resolvePngExportSize(1000, 600)).toEqual({ width: 2000, height: 1200, scale: 2 });

      const clampedDim = resolvePngExportSize(10_000, 500, { scale: 2, maxDimension: 16_384, maxArea: 67_108_864 });
      expect(clampedDim.width).toBe(16_384);
      expect(clampedDim.scale).toBeCloseTo(1.6384, 4);

      const clampedArea = resolvePngExportSize(5000, 5000, { scale: 2, maxDimension: 16_384, maxArea: 36_000_000 });
      expect(clampedArea.width * clampedArea.height).toBeLessThanOrEqual(36_000_000);
      expect(clampedArea.scale).toBeCloseTo(1.2, 4);
    });

    it("throws when even 1x exceeds canvas limits or dimensions are invalid", () => {
      expect(() => resolvePngExportSize(20_000, 1000)).toThrow(/too large for PNG export/i);
      expect(() => resolvePngExportSize(0, 500)).toThrow(/invalid/i);
    });
  });

  describe("download helpers", () => {
    it("triggers anchor download and revokes object URL after delay", () => {
      vi.useFakeTimers();
      const createObjectURL = vi.fn(() => "blob:mock-url");
      const revokeObjectURL = vi.fn();
      vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

      const click = vi.fn();
      const remove = vi.fn();
      const anchor = { href: "", download: "", click, remove };
      const appendChild = vi.fn();
      vi.stubGlobal("document", {
        createElement: vi.fn(() => anchor),
        body: { appendChild },
      });

      downloadText("flowchart TD", "demo-12345678-architecture.mmd", "text/plain;charset=utf-8");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(anchor.href).toBe("blob:mock-url");
      expect(anchor.download).toBe("demo-12345678-architecture.mmd");
      expect(appendChild).toHaveBeenCalledWith(anchor);
      expect(click).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
    });

    it("throws a clear error when createObjectURL is unavailable", () => {
      vi.stubGlobal("URL", {});
      expect(() => downloadBlob(new Blob(["x"]), "file.svg")).toThrow(/unavailable/i);
    });
  });

  describe("copyTextToClipboard", () => {
    it("writes text when clipboard succeeds and surfaces failures", async () => {
      const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Permission denied"));
      vi.stubGlobal("navigator", { clipboard: { writeText } });

      await expect(copyTextToClipboard("flowchart TD")).resolves.toBeUndefined();
      expect(writeText).toHaveBeenCalledWith("flowchart TD");
      await expect(copyTextToClipboard("flowchart TD")).rejects.toThrow("Permission denied");

      vi.stubGlobal("navigator", {});
      await expect(copyTextToClipboard("flowchart TD")).rejects.toThrow(/Clipboard unavailable/i);
    });
  });
});
