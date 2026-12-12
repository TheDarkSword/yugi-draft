import type { Edge, Rect, Side, Size } from "./types";

export function inflate(rect: Rect, padding: number, viewport: Size): Rect {
  const x = Math.max(0, rect.x - padding);
  const y = Math.max(0, rect.y - padding);
  return {
    x,
    y,
    width: Math.min(viewport.width, rect.x + rect.width + padding) - x,
    height: Math.min(viewport.height, rect.y + rect.height + padding) - y,
  };
}

export function overlap(a: Rect, b: Rect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

export interface Point {
  x: number;
  y: number;
}

const sortedUnique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

/**
 * Adds a strip across each narrow gap between two boxes that face each other, so highlights in
 * neighbouring panels read as one figure instead of separate islands.
 */
export function bridge(rects: readonly Rect[], gap: number): Rect[] {
  const strips: Rect[] = [];
  rects.forEach((a, i) => {
    for (const b of rects.slice(i + 1)) {
      const [left, right] = a.x <= b.x ? [a, b] : [b, a];
      const [upper, lower] = a.y <= b.y ? [a, b] : [b, a];
      const top = Math.max(a.y, b.y);
      const bottom = Math.min(a.y + a.height, b.y + b.height);
      const across = right.x - (left.x + left.width);
      if (bottom > top && across > 0 && across <= gap)
        strips.push({ x: left.x + left.width, y: top, width: across, height: bottom - top });
      const start = Math.max(a.x, b.x);
      const end = Math.min(a.x + a.width, b.x + b.width);
      const down = lower.y - (upper.y + upper.height);
      if (end > start && down > 0 && down <= gap)
        strips.push({ x: start, y: upper.y + upper.height, width: end - start, height: down });
    }
  });
  return [...rects, ...strips];
}

/**
 * The outlines of the area the boxes cover together: touching or overlapping highlights become
 * one figure, such as an L or a T, traced clockwise.
 */
export function outlines(rects: readonly Rect[]): Point[][] {
  const xs = sortedUnique(rects.flatMap((r) => [r.x, r.x + r.width]));
  const ys = sortedUnique(rects.flatMap((r) => [r.y, r.y + r.height]));
  const cols = xs.length - 1;
  const rows = ys.length - 1;
  if (cols < 1 || rows < 1) return [];
  const column = new Map(xs.map((x, i) => [x, i]));
  const row = new Map(ys.map((y, j) => [y, j]));
  const covered = new Uint8Array(cols * rows);
  for (const r of rects) {
    const i1 = column.get(r.x + r.width) ?? 0;
    const j1 = row.get(r.y + r.height) ?? 0;
    for (let j = row.get(r.y) ?? 0; j < j1; j++)
      for (let i = column.get(r.x) ?? 0; i < i1; i++) covered[j * cols + i] = 1;
  }
  const inside = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < cols && j < rows && covered[j * cols + i] === 1;
  const key = (i: number, j: number) => j * (cols + 1) + i;
  const edges = new Map<number, number[]>();
  const edge = (fi: number, fj: number, ti: number, tj: number) => {
    const from = key(fi, fj);
    edges.set(from, [...(edges.get(from) ?? []), key(ti, tj)]);
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (!inside(i, j)) continue;
      if (!inside(i, j - 1)) edge(i, j, i + 1, j);
      if (!inside(i + 1, j)) edge(i + 1, j, i + 1, j + 1);
      if (!inside(i, j + 1)) edge(i + 1, j + 1, i, j + 1);
      if (!inside(i - 1, j)) edge(i, j + 1, i, j);
    }
  }
  const point = (k: number): Point => ({
    x: xs[k % (cols + 1)] ?? 0,
    y: ys[Math.floor(k / (cols + 1))] ?? 0,
  });
  const loops: Point[][] = [];
  for (const [start, ends] of edges) {
    while (ends.length > 0) {
      const loop: Point[] = [];
      let at = start;
      for (let next = ends.pop(); next !== undefined; next = edges.get(at)?.pop()) {
        loop.push(point(at));
        at = next;
        if (at === start) break;
      }
      loops.push(corners(loop));
    }
  }
  return loops;
}

/** Drops the points in the middle of straight sides, keeping only the corners. */
function corners(loop: Point[]): Point[] {
  return loop.filter((p, k) => {
    const prev = loop[(k - 1 + loop.length) % loop.length] ?? p;
    const next = loop[(k + 1) % loop.length] ?? p;
    return !((prev.x === p.x && p.x === next.x) || (prev.y === p.y && p.y === next.y));
  });
}

const round = (n: number) => Math.round(n * 10) / 10;

/** A path along the outlines with every corner rounded, inner corners curving the other way. */
export function outlinePath(loops: readonly Point[][], radius = 10): string {
  return loops
    .map((loop) => {
      let path = "";
      loop.forEach((p, k) => {
        const prev = loop[(k - 1 + loop.length) % loop.length] ?? p;
        const next = loop[(k + 1) % loop.length] ?? p;
        const before = Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
        const after = Math.abs(next.x - p.x) + Math.abs(next.y - p.y);
        const r = Math.min(radius, before / 2, after / 2);
        const a = { x: p.x + Math.sign(prev.x - p.x) * r, y: p.y + Math.sign(prev.y - p.y) * r };
        const b = { x: p.x + Math.sign(next.x - p.x) * r, y: p.y + Math.sign(next.y - p.y) * r };
        const turn = (p.x - prev.x) * (next.y - p.y) - (p.y - prev.y) * (next.x - p.x);
        path += `${k === 0 ? "M" : "L"}${round(a.x)} ${round(a.y)}`;
        path += `A${round(r)} ${round(r)} 0 0 ${turn > 0 ? 1 : 0} ${round(b.x)} ${round(b.y)}`;
      });
      return `${path}Z`;
    })
    .join("");
}

/** The corner the guide and its bubble occupy. */
export function guideArea(
  side: Side,
  viewport: Size,
  size: Size,
  margin: number,
  edge: Edge = "bottom",
): Rect {
  return {
    x: side === "start" ? margin : viewport.width - size.width - margin,
    y: edge === "top" ? margin : viewport.height - size.height - margin,
    width: size.width,
    height: size.height,
  };
}

/** Keeps the preferred corner unless the guide would cover more of the highlights there. */
export function chooseSide(
  targets: readonly Rect[],
  viewport: Size,
  size: Size,
  preferred: Side,
  margin: number,
  edge: Edge = "bottom",
): Side {
  const covered = (side: Side) => {
    const area = guideArea(side, viewport, size, margin, edge);
    return targets.reduce((sum, target) => sum + overlap(target, area), 0);
  };
  const here = covered(preferred);
  if (here === 0) return preferred;
  const other: Side = preferred === "start" ? "end" : "start";
  return covered(other) < here ? other : preferred;
}

/** The dimmed screen with the highlighted figures cut out, to fill with the even-odd rule. */
export function shadePath(loops: readonly Point[][], viewport: Size, radius = 10): string {
  return `M0 0H${viewport.width}V${viewport.height}H0Z${outlinePath(loops, radius)}`;
}

export function sameRects(a: readonly Rect[], b: readonly Rect[]): boolean {
  return a.length === b.length && a.every((rect, i) => sameRect(rect, b[i] ?? null));
}

export function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}
