import type { RepoAtlasDiagram } from "../../api/repoAtlas";
import type { DiagramCluster, DiagramLayout, PlacedFile, Wire } from "./diagram-layout";

type File = RepoAtlasDiagram["nodes"][number];
type Link = RepoAtlasDiagram["edges"][number];
type Point = { x: number; y: number };
type Card = { file: File; depth: number; parent: string; row: number; x: number; y: number };
type Route = { edge: Link; from: Card; to: Card; start: number; end: number; startLane: number; endLane: number; bottom: boolean };

function roundedPath(points: Point[]) {
  const clean = points.filter((point, index) => index === 0 || point.x !== points[index - 1]?.x || point.y !== points[index - 1]?.y);
  const first = clean[0], last = clean.at(-1);
  if (!first || !last) return "";
  let path = "M " + first.x + " " + first.y;
  for (let i = 1; i < clean.length - 1; i++) {
    const a = clean[i - 1], b = clean[i], c = clean[i + 1];
    if (!a || !b || !c) continue;
    const before = Math.hypot(b.x - a.x, b.y - a.y), after = Math.hypot(c.x - b.x, c.y - b.y);
    const radius = Math.min(7, before / 2, after / 2);
    if (!radius) continue;
    path += " L " + (b.x + (a.x - b.x) * radius / before) + " " + (b.y + (a.y - b.y) * radius / before);
    path += " Q " + b.x + " " + b.y + " " + (b.x + (c.x - b.x) * radius / after) + " " + (b.y + (c.y - b.y) * radius / after);
  }
  return path + " L " + last.x + " " + last.y;
}

export function placeDiagramFlow(
  selected: ReadonlyMap<string, { file: File; depth: number; parent: string }>, links: Link[], primary: ReadonlySet<string>,
  columns: number, allLinks: boolean, cardWidth: number, cardHeight: number, groups: RepoAtlasDiagram["groups"],
): DiagramLayout {
  const limit = columns >= 3 ? 4 : columns >= 2 ? 3 : 1;
  const cardGap = 78, margin = 64, laneGap = 24, railGap = 12;
  const groupTones = new Map([...groups].sort((a, b) => a.id.localeCompare(b.id)).map((group, index) => [group.id, index % 8]));
  const order = new Map([...selected.keys()].map((id, index) => [id, index]));
  const levels = new Map<number, Card[]>();
  for (const { file, depth, parent } of selected.values()) {
    const list = levels.get(depth) ?? [];
    list.push({ file, depth, parent, row: 0, x: 0, y: 0 }); levels.set(depth, list);
  }
  const rows: Card[][] = [], cards = new Map<string, Card>();
  for (const [, level] of [...levels].sort(([a], [b]) => a - b)) {
    level.sort((a, b) => a.file.groupId.localeCompare(b.file.groupId)
      || (order.get(a.parent) ?? 0) - (order.get(b.parent) ?? 0) || a.file.path.localeCompare(b.file.path));
    for (let index = 0; index < level.length; index += limit) {
      const row = level.slice(index, index + limit);
      for (const card of row) { card.row = rows.length; cards.set(card.file.id, card); }
      rows.push(row);
    }
  }
  const contentWidth = Math.max(0, ...rows.map((row) => row.length * cardWidth + Math.max(0, row.length - 1) * cardGap));
  for (const row of rows) {
    const rowWidth = row.length * cardWidth + Math.max(0, row.length - 1) * cardGap;
    row.forEach((card, index) => { card.x = margin + (contentWidth - rowWidth) / 2 + index * (cardWidth + cardGap); });
  }
  const gapCounts = Array.from({ length: rows.length + 1 }, () => 0);
  const lane = (gap: number) => { const index = gapCounts[gap] ?? 0; gapCounts[gap] = index + 1; return index; };
  const routes: Route[] = [];
  for (const edge of links) {
    const from = cards.get(edge.source), to = cards.get(edge.target);
    if (!from || !to || from === to || (!allLinks && !primary.has(edge.id))) continue;
    const start = from.row + 1, bottom = to.row <= from.row, end = bottom ? to.row + 1 : to.row;
    const startLane = lane(start), endLane = start === end ? startLane : lane(end);
    routes.push({ edge, from, to, start, end, startLane, endLane, bottom });
  }
  const gapStarts: number[] = [], files: PlacedFile[] = [];
  let y = 12;
  for (let index = 0; index <= rows.length; index++) {
    gapStarts.push(y); y += Math.max(42, 24 + (gapCounts[index] ?? 0) * laneGap);
    const row = rows[index];
    if (!row) break;
    for (const card of row) {
      card.y = y;
      files.push({ file: card.file, x: card.x, y, tone: groupTones.get(card.file.groupId) ?? 0 });
    }
    y += cardHeight;
  }
  const ports = (source: boolean) => {
    const byCard = new Map<string, Route[]>(), result = new Map<string, number>();
    for (const route of routes) {
      const id = (source ? route.from : route.to).file.id;
      byCard.set(id, [...(byCard.get(id) ?? []), route]);
    }
    for (const [id, list] of byCard) {
      const card = cards.get(id);
      if (!card) continue;
      list.sort((a, b) => (source ? a.to.x : a.from.x) - (source ? b.to.x : b.from.x));
      list.forEach((route, index) => result.set(route.edge.id, card.x + 12 + (cardWidth - 24) * (index + 1) / (list.length + 1)));
    }
    return result;
  };
  const starts = ports(true), ends = ports(false);
  const gapY = (gap: number, index: number) => (gapStarts[gap] ?? 0) + 12 + index * laneGap;
  const rails: Array<{ x: number; low: number; high: number }> = [];
  let right = margin + contentWidth;
  const drawn = routes.flatMap((route): Array<{ edge: Link; points: Point[]; anchor: Point }> => {
    const sx = starts.get(route.edge.id), tx = ends.get(route.edge.id);
    if (sx === undefined || tx === undefined) return [];
    const sy = route.from.y + cardHeight, ty = route.to.y + (route.bottom ? cardHeight : 0);
    const startY = gapY(route.start, route.startLane), endY = gapY(route.end, route.endLane);
    const anchor = { x: sx, y: startY };
    if (route.start === route.end) return [{ edge: route.edge, anchor, points: [{ x: sx, y: sy }, { x: sx, y: startY }, { x: tx, y: startY }, { x: tx, y: ty }] }];
    const low = Math.min(startY, endY), high = Math.max(startY, endY);
    const candidates = [...new Set(files.flatMap((file) => [file.x - cardGap / 2, file.x + cardWidth + cardGap / 2]))]
      .filter((x) => x >= 8 && !files.some((file) => x > file.x - 8 && x < file.x + cardWidth + 8 && file.y < high && file.y + cardHeight > low)
        && !rails.some((rail) => Math.abs(rail.x - x) < railGap && rail.low < high && rail.high > low))
      .sort((a, b) => Math.abs(a - (sx + tx) / 2) - Math.abs(b - (sx + tx) / 2));
    let railX = candidates[0] ?? right + 16;
    while (rails.some((rail) => Math.abs(rail.x - railX) < railGap && rail.low < high && rail.high > low)) railX += railGap;
    rails.push({ x: railX, low, high }); right = Math.max(right, railX);
    return [{ edge: route.edge, anchor, points: [{ x: sx, y: sy }, { x: sx, y: startY }, { x: railX, y: startY },
      { x: railX, y: endY }, { x: tx, y: endY }, { x: tx, y: ty }] }];
  });
  const width = Math.max(260, right + margin), occupied = files.map((file) => ({ x: file.x - 4, y: file.y - 4, w: cardWidth + 8, h: cardHeight + 8 }));
  const intersects = (a: typeof occupied[number], b: typeof occupied[number]) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const anchors = new Map(drawn.map(({ edge, anchor }) => {
    const w = Math.max(42, (edge.label || "imports").length * 6 + 12);
    return [edge.id, { x: Math.max(2, Math.min(width - w - 2, anchor.x - w / 2)), y: anchor.y - 8, w, h: 16 }] as const;
  }));
  const wires = drawn.map(({ edge, points, anchor }): Wire => {
    const label = edge.label || "imports", w = Math.max(42, label.length * 6 + 12), h = 16;
    const segments = points.slice(1).flatMap((b, index) => {
      const a = points[index];
      return a ? [{ a, b, length: Math.hypot(b.x - a.x, b.y - a.y) }] : [];
    }).sort((a, b) => b.length - a.length);
    const candidates: typeof occupied = [];
    for (const { a, b, length } of segments) {
      if (a.y === b.y && length >= w + 10) {
        for (const f of [.5, .25, .75]) candidates.push({ x: a.x + (b.x - a.x) * f - w / 2, y: a.y - h / 2, w, h });
      } else if (a.x === b.x && length >= 18) {
        for (const f of [.5, .25, .75]) {
          const cy = a.y + (b.y - a.y) * f;
          candidates.push({ x: a.x + 5, y: cy - h / 2, w, h }, { x: a.x - w - 5, y: cy - h / 2, w, h });
        }
      }
    }
    // Each route has its own horizontal lane. Use it as a fallback for
    // labels on short connections so the label remains visible and readable.
    const fallback = anchors.get(edge.id) ?? { x: anchor.x - w / 2, y: anchor.y - h / 2, w, h };
    const reserved = [...anchors].filter(([id]) => id !== edge.id).map(([, box]) => box);
    const box = candidates.find((candidate) =>
      candidate.x >= 0 && candidate.x + candidate.w <= width && ![...occupied, ...reserved].some((other) => intersects(candidate, other))) ?? fallback;
    if (box) occupied.push(box);
    return { id: edge.id, source: edge.source, target: edge.target, path: roundedPath(points), label,
      labelX: box ? box.x + w / 2 : -1, labelY: box ? box.y + h / 2 : -1 };
  });
  const clusters = subtleClusters(files, groups, cardWidth, cardHeight);
  return { files, clusters, wires, width, height: Math.max(150, y + 12) };
}

// Frame only nearby related files when the frame would not contain other files.
function subtleClusters(files: PlacedFile[], groups: RepoAtlasDiagram["groups"], width: number, height: number): DiagramCluster[] {
  const labels = new Map(groups.map((group) => [group.id, group.label]));
  const remaining = new Set(files);
  const bounds = (items: PlacedFile[]) => {
    const x = Math.min(...items.map((file) => file.x)) - 10;
    const y = Math.min(...items.map((file) => file.y)) - 22;
    return { x, y, width: Math.max(...items.map((file) => file.x)) + width + 10 - x,
      height: Math.max(...items.map((file) => file.y)) + height + 10 - y };
  };
  const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const clusters: DiagramCluster[] = [];
  for (const file of files) {
    if (!remaining.has(file)) continue;
    const neighbors = [...remaining].filter((other) => other !== file && other.file.groupId === file.file.groupId
      && (!file.file.groupId.startsWith("role:") || other.file.path.split("/").slice(0, -1).join("/") === file.file.path.split("/").slice(0, -1).join("/")))
      .sort((a, b) => Math.hypot(a.x - file.x, a.y - file.y) - Math.hypot(b.x - file.x, b.y - file.y));
    const members = [file];
    for (const other of neighbors) {
      if (members.length >= 4) break;
      const proposed = [...members, other], box = bounds(proposed);
      if (box.width > width * 2.6 || box.height > height * 4.5 || box.x < 0 || box.y < 0) continue;
      if (files.some((item) => !proposed.includes(item) && overlaps(box, { x: item.x - 3, y: item.y - 3, width: width + 6, height: height + 6 }))) continue;
      if (clusters.some((cluster) => overlaps(box, cluster))) continue;
      members.push(other);
    }
    const label = labels.get(file.file.groupId);
    if (members.length > 1 && label) {
      for (const member of members) remaining.delete(member);
      clusters.push({ id: file.file.id, label, tone: file.tone, ...bounds(members) });
    }
  }
  return clusters;
}
