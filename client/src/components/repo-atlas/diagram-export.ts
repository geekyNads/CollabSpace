import type { RepoAtlasDiagram } from "../../api/repoAtlas";
import { FILE_HEIGHT, FILE_WIDTH, type DiagramLayout } from "./diagram-layout";
import { getEdgeKindText } from "./edge-kind";
import { getNodeRoleStyle } from "./node-role-style";

export type ExportTheme = "light" | "dark";
export type ExportExtension = "svg" | "png" | "mmd";

type TonePalette = {
  tile: string;
  border: string;
  ink: string;
};

type SvgPalette = {
  canvas: string;
  wire: string;
  text: string;
  cardText: string;
  muted: string;
  line: string;
  roleDefault: string;
  tones: readonly [
    TonePalette,
    TonePalette,
    TonePalette,
    TonePalette,
    TonePalette,
    TonePalette,
    TonePalette,
    TonePalette,
  ];
  roles: Record<string, string>;
};

/*
 * SVG export palette and layout metrics.
 * Mirror values from:
 *   - client/src/components/repo-atlas/repo-atlas-diagram.css (colors, radii, fonts, strokes)
 *   - client/src/components/repo-atlas/flow-layout.ts (label box sizing)
 *   - client/src/components/repo-atlas/diagram-layout.ts (FILE_WIDTH, FILE_HEIGHT)
 * Solid hex values are used instead of CSS custom properties or color-mix()
 * so standalone SVG viewers and canvas PNG rasterization render identically.
 */
const SVG_PALETTES: Record<ExportTheme, SvgPalette> = {
  light: {
    canvas: "#f4eefb",
    wire: "#846ba0",
    text: "#251930",
    cardText: "#21182c",
    muted: "#655473",
    line: "#cfbde1",
    roleDefault: "#7541c5",
    tones: [
      { tile: "#f0f3ff", border: "#a8b7df", ink: "#40588c" },
      { tile: "#fbf0ea", border: "#d2b5a5", ink: "#80523f" },
      { tile: "#edf7f0", border: "#a6c6b5", ink: "#32624e" },
      { tile: "#faedf5", border: "#d1a9be", ink: "#814561" },
      { tile: "#f2eeff", border: "#b7a8da", ink: "#54458a" },
      { tile: "#ebf6f7", border: "#a1c1c5", ink: "#34616a" },
      { tile: "#fff3e2", border: "#d6b78d", ink: "#805520" },
      { tile: "#f3f6e7", border: "#b5c39c", ink: "#506536" },
    ],
    roles: {
      "atlas-role-entry": "#5b21b6",
      "atlas-role-request": "#075985",
      "atlas-role-logic": "#065f46",
      "atlas-role-data": "#92400e",
      "atlas-role-ui": "#9d174d",
      "atlas-role-job": "#3730a3",
    },
  },
  dark: {
    canvas: "#2d233b",
    wire: "#a58cbe",
    text: "#f1e8fa",
    cardText: "#f5edff",
    muted: "#c6b5d7",
    line: "#654f7e",
    roleDefault: "#d1a6ff",
    tones: [
      { tile: "#414d6c", border: "#65769c", ink: "#bacbf4" },
      { tile: "#614843", border: "#956e61", ink: "#efc5ac" },
      { tile: "#3a594c", border: "#618977", ink: "#a4ddbe" },
      { tile: "#603f55", border: "#91627f", ink: "#e9b6d3" },
      { tile: "#4d416c", border: "#78669e", ink: "#cfbcff" },
      { tile: "#3c565c", border: "#64858c", ink: "#a9d9df" },
      { tile: "#554331", border: "#94744d", ink: "#f0d1a0" },
      { tile: "#434d34", border: "#718057", ink: "#c8dca8" },
    ],
    roles: {
      "atlas-role-entry": "#f3e8ff",
      "atlas-role-request": "#e0f2fe",
      "atlas-role-logic": "#d1fae5",
      "atlas-role-data": "#fef3c7",
      "atlas-role-ui": "#fce7f3",
      "atlas-role-job": "#e0e7ff",
    },
  },
};

const SVG_METRICS = {
  clusterRadius: 17,
  clusterFillOpacity: 0.54,
  clusterStrokeOpacity: 0.55,
  clusterLabelX: 13,
  clusterLabelY: 13,
  clusterFontSize: 9,
  wireCutWidth: 4.5,
  wireWidth: 1.65,
  labelMinWidth: 42,
  labelCharWidth: 6,
  labelPaddingX: 12,
  labelHeight: 16,
  labelRadius: 5,
  labelFontSize: 10,
  nodeRadius: 12,
  nodeEntryRadius: 18,
  nodePaddingLeft: 13,
  nodePaddingRight: 13,
  nodeTitleFontSize: 14,
  nodeTitleLineHeight: 18,
  nodeMetaFontSize: 10,
  roleFontSize: 8,
  roleBadgeHeight: 13,
  roleBadgeRadius: 6.5,
  roleMaxWidth: 72,
  roleFillOpacity: 0.12,
  roleStrokeOpacity: 0.45,
  sansFont: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  monoFont: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
} as const;

const MERMAID_RESERVED_IDS = new Set([
  "end",
  "subgraph",
  "graph",
  "flowchart",
  "direction",
  "style",
  "linkstyle",
  "classdef",
  "class",
  "click",
  "call",
  "default",
  "acctitle",
  "accdescr",
]);

const DEFAULT_PNG_SCALE = 2;
const DEFAULT_MAX_CANVAS_DIM = 16_384;
const DEFAULT_MAX_CANVAS_AREA = 67_108_864;

export function detectDocumentTheme(): ExportTheme {
  if (typeof document !== "undefined" && document.documentElement?.classList?.contains("dark")) {
    return "dark";
  }
  return "light";
}

export function buildExportFilename(
  repositoryName: string,
  commitSha: string | null | undefined,
  extension: ExportExtension,
): string {
  const safeRepo = repositoryName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "") || "repository";
  const shortSha = (commitSha ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 8);
  return shortSha ? `${safeRepo}-${shortSha}-architecture.${extension}` : `${safeRepo}-architecture.${extension}`;
}

function createSafeMermaidIdGenerator() {
  const used = new Set<string>();
  return (raw: string, fallbackPrefix: "node" | "group"): string => {
    const cleaned = raw
      .replace(/[^a-zA-Z0-9_]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    let base = cleaned || fallbackPrefix;
    if (/^[0-9]/.test(base) || MERMAID_RESERVED_IDS.has(base.toLowerCase())) {
      base = `${fallbackPrefix}_${base}`;
    }
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

/**
 * Escapes only characters that can break Mermaid double-quoted labels:
 *   - `#` -> `#35;` first, so Mermaid entity syntax cannot collide with raw `#...;`
 *   - `"` -> `#quot;` so quotes cannot close the quoted label string
 *   - `<` / `>` -> `#lt;` / `#gt;` so text cannot be parsed as raw HTML tags
 *   - `|` -> `#124;` in pipe-delimited edge labels (`-->|"..."|`)
 *   - newlines -> `<br/>` in node labels, or single space in subgraph/edge labels
 * Brackets, parentheses, braces, slashes, single quotes, and Unicode remain readable as-is.
 */
export function escapeMermaidLabel(
  value: string,
  options: { multiline?: boolean; escapePipes?: boolean } = {},
): string {
  const { multiline = false, escapePipes = false } = options;
  let result = value
    .replace(/#/g, "#35;")
    .replace(/"/g, "#quot;")
    .replace(/</g, "#lt;")
    .replace(/>/g, "#gt;");
  if (escapePipes) {
    result = result.replace(/\|/g, "#124;");
  }
  return result.replace(/\r\n|\r|\n/g, multiline ? "<br/>" : " ");
}

export function serializeDiagramMermaid(diagram: RepoAtlasDiagram | null | undefined): string {
  if (!diagram || !diagram.nodes.length) return "flowchart TD";

  const nextId = createSafeMermaidIdGenerator();
  const nodeIds = new Map<string, string>();
  const uniqueNodes: RepoAtlasDiagram["nodes"] = [];
  for (const node of diagram.nodes) {
    if (nodeIds.has(node.id)) continue;
    nodeIds.set(node.id, nextId(node.id, "node"));
    uniqueNodes.push(node);
  }

  const groupLabels = new Map<string, string>();
  for (const group of diagram.groups) {
    if (!groupLabels.has(group.id)) {
      groupLabels.set(group.id, group.label);
    }
  }

  const groupedNodes = new Map<string, RepoAtlasDiagram["nodes"]>();
  const ungroupedNodes: RepoAtlasDiagram["nodes"] = [];
  for (const node of uniqueNodes) {
    if (node.groupId && groupLabels.has(node.groupId)) {
      const members = groupedNodes.get(node.groupId) ?? [];
      members.push(node);
      groupedNodes.set(node.groupId, members);
    } else {
      ungroupedNodes.push(node);
    }
  }

  const formatNodeLine = (node: RepoAtlasDiagram["nodes"][number], indent: string) => {
    const id = nodeIds.get(node.id)!;
    const title = escapeMermaidLabel(node.title, { multiline: true });
    const path = node.path ? escapeMermaidLabel(node.path, { multiline: true }) : "";
    const label = path ? `${title}<br/>${path}` : title;
    return `${indent}${id}["${label}"]`;
  };

  const lines: string[] = ["flowchart TD"];

  for (const [groupId, groupLabel] of groupLabels) {
    const members = groupedNodes.get(groupId);
    if (!members?.length) continue;
    const safeGroupId = nextId(groupId, "group");
    const escapedLabel = escapeMermaidLabel(groupLabel || groupId, { multiline: false });
    lines.push(`  subgraph ${safeGroupId}["${escapedLabel}"]`);
    for (const node of members) {
      lines.push(formatNodeLine(node, "    "));
    }
    lines.push("  end");
  }

  for (const node of ungroupedNodes) {
    lines.push(formatNodeLine(node, "  "));
  }

  for (const edge of diagram.edges) {
    const sourceId = nodeIds.get(edge.source);
    const targetId = nodeIds.get(edge.target);
    if (!sourceId || !targetId) continue;
    const arrow = getEdgeKindText(edge.kind) ? "-.->" : "-->";
    const rawLabel = edge.label.trim();
    if (!rawLabel) {
      lines.push(`  ${sourceId} ${arrow} ${targetId}`);
    } else {
      lines.push(`  ${sourceId} ${arrow}|"${escapeMermaidLabel(rawLabel, { escapePipes: true })}"| ${targetId}`);
    }
  }

  return lines.join("\n");
}

function base64UrlEncodeUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    const chunk = bytes.subarray(i, i + 0x8000);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function buildMermaidLiveUrl(
  diagram: RepoAtlasDiagram,
  theme: ExportTheme = "light",
): string {
  const code = serializeDiagramMermaid(diagram);
  const state = JSON.stringify({
    code,
    mermaid: { theme: theme === "dark" ? "dark" : "default" },
    autoSync: true,
    updateDiagram: true,
  });
  return `https://mermaid.live/edit#base64:${base64UrlEncodeUtf8(state)}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function truncateText(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  return maxChars === 1 ? "…" : `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

function wrapTitleLines(title: string, maxCharsPerLine: number): string[] {
  const normalized = title.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (normalized.length <= maxCharsPerLine) return [normalized];

  const words = normalized.split(" ");
  if (words.length === 1) {
    return [normalized.slice(0, maxCharsPerLine), truncateText(normalized.slice(maxCharsPerLine), maxCharsPerLine)];
  }

  let first = "";
  let index = 0;
  while (index < words.length) {
    const word = words[index] ?? "";
    const candidate = first ? `${first} ${word}` : word;
    if (first && candidate.length > maxCharsPerLine) break;
    if (!first && word.length > maxCharsPerLine) {
      return [word.slice(0, maxCharsPerLine), truncateText(`${word.slice(maxCharsPerLine)} ${words.slice(1).join(" ")}`.trim(), maxCharsPerLine)];
    }
    first = candidate;
    index += 1;
  }

  const rest = words.slice(index).join(" ");
  return rest ? [first, truncateText(rest, maxCharsPerLine)] : [first];
}

export function serializeDiagramSvg(
  layout: DiagramLayout,
  options: { theme?: ExportTheme; title?: string } = {},
): string {
  const theme = options.theme ?? detectDocumentTheme();
  const palette = SVG_PALETTES[theme];
  const width = Math.max(1, Math.ceil(layout.width));
  const height = Math.max(1, Math.ceil(layout.height));
  const arrowId = "atlas-export-arrow";

  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img"${options.title ? ` aria-label="${escapeXml(options.title)}"` : ""}>`,
    `  <defs>`,
    `    <marker id="${arrowId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto" markerUnits="userSpaceOnUse">`,
    `      <path d="M 0 0 L 10 5 L 0 10 z" fill="${palette.wire}"/>`,
    `    </marker>`,
  ];

  layout.files.forEach(({ file }, index) => {
    const radius = file.entryPoint ? SVG_METRICS.nodeEntryRadius : SVG_METRICS.nodeRadius;
    parts.push(
      `    <clipPath id="atlas-clip-${index}"><rect x="${SVG_METRICS.nodePaddingLeft}" y="4" width="${FILE_WIDTH - SVG_METRICS.nodePaddingLeft - SVG_METRICS.nodePaddingRight}" height="${FILE_HEIGHT - 8}" rx="${Math.max(4, radius - 4)}"/></clipPath>`,
    );
  });

  parts.push(
    `  </defs>`,
    options.title ? `  <title>${escapeXml(options.title)}</title>` : "",
    `  <rect x="0" y="0" width="${width}" height="${height}" fill="${palette.canvas}"/>`,
  );

  for (const cluster of layout.clusters) {
    const tone = palette.tones[cluster.tone % palette.tones.length] ?? palette.tones[0];
    parts.push(
      `  <g>`,
      `    <rect x="${cluster.x}" y="${cluster.y}" width="${cluster.width}" height="${cluster.height}" rx="${SVG_METRICS.clusterRadius}" fill="${tone.tile}" fill-opacity="${SVG_METRICS.clusterFillOpacity}" stroke="${tone.border}" stroke-opacity="${SVG_METRICS.clusterStrokeOpacity}" stroke-width="1"/>`,
      `    <text x="${cluster.x + SVG_METRICS.clusterLabelX}" y="${cluster.y + SVG_METRICS.clusterLabelY}" fill="${tone.ink}" font-family="${SVG_METRICS.monoFont}" font-size="${SVG_METRICS.clusterFontSize}" font-weight="600" letter-spacing="0.08em">${escapeXml(cluster.label.toUpperCase())}</text>`,
      `  </g>`,
    );
  }

  for (const wire of layout.wires) {
    const isDashed = Boolean(getEdgeKindText(wire.kind));
    const dashAttrs = isDashed ? ` stroke-dasharray="6 4" stroke-linecap="butt"` : ` stroke-linecap="round"`;
    parts.push(
      `  <g>`,
      `    <path d="${escapeXml(wire.path)}" fill="none" stroke="${palette.canvas}" stroke-width="${SVG_METRICS.wireCutWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
      `    <path d="${escapeXml(wire.path)}" fill="none" stroke="${palette.wire}" stroke-width="${SVG_METRICS.wireWidth}"${dashAttrs} stroke-linejoin="round" marker-end="url(#${arrowId})"/>`,
      `  </g>`,
    );
  }

  for (const wire of layout.wires) {
    if (wire.labelX < 0) continue;
    const labelWidth = Math.max(SVG_METRICS.labelMinWidth, wire.label.length * SVG_METRICS.labelCharWidth + SVG_METRICS.labelPaddingX);
    const rectX = wire.labelX - labelWidth / 2;
    const rectY = wire.labelY - SVG_METRICS.labelHeight / 2;
    parts.push(
      `  <g>`,
      `    <rect x="${rectX}" y="${rectY}" width="${labelWidth}" height="${SVG_METRICS.labelHeight}" rx="${SVG_METRICS.labelRadius}" fill="${palette.canvas}" stroke="${palette.line}" stroke-width="0.65"/>`,
      `    <text x="${wire.labelX}" y="${wire.labelY}" fill="${palette.muted}" font-family="${SVG_METRICS.monoFont}" font-size="${SVG_METRICS.labelFontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escapeXml(wire.label)}</text>`,
      `  </g>`,
    );
  }

  layout.files.forEach(({ file, x, y, tone: toneIndex }, index) => {
    const tone = palette.tones[toneIndex % palette.tones.length] ?? palette.tones[0];
    const roleStyle = getNodeRoleStyle(file.entryPoint ? file.role ?? "entry" : file.role);
    const roleColor = roleStyle ? (palette.roles[roleStyle.className] ?? palette.roleDefault) : undefined;
    const cardStroke = roleColor ?? tone.border;
    const radius = file.entryPoint ? SVG_METRICS.nodeEntryRadius : SVG_METRICS.nodeRadius;
    const innerWidth = FILE_WIDTH - SVG_METRICS.nodePaddingLeft - SVG_METRICS.nodePaddingRight;
    const titleLines = wrapTitleLines(file.title, 22);
    const filename = file.path.split("/").at(-1) ?? file.path;

    const badgeLabel = roleStyle ? roleStyle.label.toUpperCase() : "";
    const badgeWidth = badgeLabel ? Math.min(SVG_METRICS.roleMaxWidth, badgeLabel.length * 5.6 + 10) : 0;
    const availableMetaWidth = Math.max(40, innerWidth - (badgeWidth ? badgeWidth + 6 : 0));
    const maxFilenameChars = Math.max(6, Math.floor(availableMetaWidth / 6));
    const truncatedFilename = truncateText(filename, maxFilenameChars);

    const contentHeight = titleLines.length * SVG_METRICS.nodeTitleLineHeight + 17;
    const topY = (FILE_HEIGHT - contentHeight) / 2;
    const metaY = topY + titleLines.length * SVG_METRICS.nodeTitleLineHeight + 11;

    parts.push(
      `  <g transform="translate(${x} ${y})">`,
      `    <rect x="0" y="2" width="${FILE_WIDTH}" height="${FILE_HEIGHT}" rx="${radius}" fill="${tone.border}" fill-opacity="0.45"/>`,
      `    <rect x="0" y="0" width="${FILE_WIDTH}" height="${FILE_HEIGHT}" rx="${radius}" fill="${tone.tile}" stroke="${cardStroke}" stroke-opacity="${roleColor ? "0.7" : "1"}" stroke-width="1"/>`,
      `    <g clip-path="url(#atlas-clip-${index})">`,
    );

    titleLines.forEach((line, lineIndex) => {
      const lineY = topY + SVG_METRICS.nodeTitleFontSize + lineIndex * SVG_METRICS.nodeTitleLineHeight;
      parts.push(
        `      <text x="${SVG_METRICS.nodePaddingLeft}" y="${lineY}" fill="${palette.cardText}" font-family="${SVG_METRICS.sansFont}" font-size="${SVG_METRICS.nodeTitleFontSize}" font-weight="700">${escapeXml(line)}</text>`,
      );
    });

    parts.push(
      `      <text x="${SVG_METRICS.nodePaddingLeft}" y="${metaY}" fill="${tone.ink}" font-family="${SVG_METRICS.monoFont}" font-size="${SVG_METRICS.nodeMetaFontSize}">${escapeXml(truncatedFilename)}</text>`,
    );

    if (badgeLabel && roleColor) {
      const badgeX = FILE_WIDTH - SVG_METRICS.nodePaddingRight - badgeWidth;
      const badgeY = metaY - SVG_METRICS.roleBadgeHeight + 3;
      parts.push(
        `      <rect x="${badgeX}" y="${badgeY}" width="${badgeWidth}" height="${SVG_METRICS.roleBadgeHeight}" rx="${SVG_METRICS.roleBadgeRadius}" fill="${roleColor}" fill-opacity="${SVG_METRICS.roleFillOpacity}" stroke="${roleColor}" stroke-opacity="${SVG_METRICS.roleStrokeOpacity}" stroke-width="0.75"/>`,
        `      <text x="${badgeX + badgeWidth / 2}" y="${badgeY + SVG_METRICS.roleBadgeHeight / 2}" fill="${roleColor}" font-family="${SVG_METRICS.monoFont}" font-size="${SVG_METRICS.roleFontSize}" font-weight="700" text-anchor="middle" dominant-baseline="central" letter-spacing="0.04em">${escapeXml(badgeLabel)}</text>`,
      );
    }

    parts.push(`    </g>`, `  </g>`);
  });

  parts.push(`</svg>`);
  return parts.filter(Boolean).join("\n");
}

export function resolvePngExportSize(
  width: number,
  height: number,
  options: { scale?: number; maxDimension?: number; maxArea?: number } = {},
): { width: number; height: number; scale: number } {
  const desiredScale = options.scale ?? DEFAULT_PNG_SCALE;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_CANVAS_DIM;
  const maxArea = options.maxArea ?? DEFAULT_MAX_CANVAS_AREA;

  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("Diagram dimensions are invalid for PNG export.");
  }

  const dimScale = Math.min(maxDimension / width, maxDimension / height);
  const areaScale = Math.sqrt(maxArea / (width * height));
  const clampedScale = Math.min(desiredScale, dimScale, areaScale);

  if (clampedScale < 1) {
    throw new Error("Diagram is too large for PNG export in this browser. Download SVG instead.");
  }

  const targetWidth = Math.min(maxDimension, Math.floor(width * clampedScale));
  const targetHeight = Math.min(maxDimension, Math.floor(height * clampedScale));
  return { width: targetWidth, height: targetHeight, scale: clampedScale };
}

export async function renderSvgToPngBlob(
  svgMarkup: string,
  width: number,
  height: number,
  options: { scale?: number; maxDimension?: number; maxArea?: number } = {},
): Promise<Blob> {
  const target = resolvePngExportSize(width, height, options);
  const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not render diagram SVG to PNG."));
      img.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Canvas rendering context is unavailable for PNG export.");
    }
    context.drawImage(image, 0, 0, target.width, target.height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to encode PNG image."));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("File downloads are unavailable in this browser.");
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function downloadText(content: string, filename: string, mimeType = "text/plain;charset=utf-8"): void {
  downloadBlob(new Blob([content], { type: mimeType }), filename);
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    throw new Error("Clipboard unavailable. Use Download .mmd instead.");
  }
  await navigator.clipboard.writeText(text);
}
