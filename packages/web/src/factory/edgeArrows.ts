import type { HudShape } from './hudShape';

/**
 * Where the arrows at the edge of the view go: one for each thing selected that is off screen, like the markers of a
 * game, pointing at it. Pure: the page gives where each thing falls on the view, and gets the arrows back.
 */

/** A box on the view, in pixels from its top left corner. */
export interface Box { x: number; y: number; w: number; h: number }
/** Something selected, where it falls on the view. `behind`: seen through a camera, it is behind it (no arrow). */
export interface EdgeTarget { id: string; x: number; y: number; behind?: boolean }
/** An arrow: the centre of its disc, which way it points (radians, 0 to the right, clockwise), what it points at. */
export interface EdgeArrow { x: number; y: number; angle: number; ids: string[] }

/** How far from the edge of the view, or from the console, the view stops counting as free. */
export const EDGE_MARGIN = 12;
/** How wide an arrow's disc is. */
export const ARROW_SIZE = 28;
/** Two arrows closer than this, centre to centre, are one, with a count. */
export const GROUP_PX = 44;
/** The tabs standing on the top edges of the console's two side blocks (Filters, the strip): counted with the blocks. */
export const TAB_ROOM = 30;

/**
 * What the console covers of the view, as boxes: its two side blocks, as high as they rise over the foot of the
 * view (the tabs on their top edges with them); the middle stands under the view, not over it. The cut corners are
 * left out: a few pixels. No console (put away), no box.
 */
export function hudBoxes(w: number, h: number, hud: HudShape | null): Box[] {
  if (!hud) return [];
  const tall = hud.step + TAB_ROOM;
  return [
    { x: 0, y: h - tall, w: hud.left, h: tall },
    { x: w - hud.right, y: h - tall, w: hud.right, h: tall },
  ];
}

const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
const grow = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by });

/** Whether a point of the view is in the free part of it: inside its margin, out of the console. */
export function inView(x: number, y: number, w: number, h: number, hud: Box[]): boolean {
  return inside({ x: EDGE_MARGIN, y: EDGE_MARGIN, w: w - 2 * EDGE_MARGIN, h: h - 2 * EDGE_MARGIN }, x, y) && !hud.some((b) => inside(b, x, y));
}

/**
 * Where a ray from the middle of the view, going (dx, dy), leaves the room the discs have: the view less its margin
 * and half a disc, less the console's boxes grown as much. Null when there is no room (a view too small).
 */
export function exitPoint(dx: number, dy: number, w: number, h: number, hud: Box[]): { x: number; y: number } | null {
  const pad = EDGE_MARGIN + ARROW_SIZE / 2, cx = w / 2, cy = h / 2;
  if (w <= 2 * pad || h <= 2 * pad || (dx === 0 && dy === 0)) return null;
  const blocks = hud.map((b) => grow(b, pad));
  if (blocks.some((b) => inside(b, cx, cy))) return null;
  /* out of the room: the first side of the view crossed */
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (w - pad - cx) / dx); else if (dx < 0) t = Math.min(t, (pad - cx) / dx);
  if (dy > 0) t = Math.min(t, (h - pad - cy) / dy); else if (dy < 0) t = Math.min(t, (pad - cy) / dy);
  /* or into a block of the console, if that comes first (slabs: where the ray is inside the box on both axes) */
  for (const b of blocks) {
    let t0 = 0, t1 = Infinity;
    for (const [o, d, lo, hi] of [[cx, dx, b.x, b.x + b.w], [cy, dy, b.y, b.y + b.h]] as const) {
      if (d === 0) { if (o < lo || o > hi) { t0 = Infinity; break; } continue; }
      const a = (lo - o) / d, c = (hi - o) / d;
      t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
    }
    if (t0 <= t1 && t0 < t) t = t0;
  }
  return { x: cx + dx * t, y: cy + dy * t };
}

/** The arrow pointing from the middle of the view at a point of it. */
function arrowAt(px: number, py: number, w: number, h: number, hud: Box[], ids: string[]): EdgeArrow | null {
  const dx = px - w / 2, dy = py - h / 2, at = exitPoint(dx, dy, w, h, hud);
  return at ? { x: at.x, y: at.y, angle: Math.atan2(dy, dx), ids } : null;
}

/**
 * The arrows for what is selected: one for each thing out of the free part of the view, at the edge it leaves by;
 * arrows close to one another (one after the other, closer than `GROUP_PX`) made one, pointing at the middle of
 * what they point at, with a count. What is behind the camera gets none.
 */
export function edgeArrows(targets: readonly EdgeTarget[], w: number, h: number, hudShape: HudShape | null): EdgeArrow[] {
  const hud = hudBoxes(w, h, hudShape);
  const off = targets.filter((t) => !t.behind && Number.isFinite(t.x) && Number.isFinite(t.y) && !inView(t.x, t.y, w, h, hud));
  const singles = off.map((t) => ({ t, a: arrowAt(t.x, t.y, w, h, hud, [t.id]) })).filter((s): s is { t: EdgeTarget; a: EdgeArrow } => !!s.a);
  /* groups, one link at a time: whatever is close to an arrow of a group is of that group */
  const head = singles.map((_, i) => i);
  const root = (i: number): number => (head[i] === i ? i : (head[i] = root(head[i]!)));
  for (let i = 0; i < singles.length; i++) {
    for (let j = i + 1; j < singles.length; j++) {
      const a = singles[i]!.a, b = singles[j]!.a;
      if (Math.hypot(a.x - b.x, a.y - b.y) < GROUP_PX) head[root(i)] = root(j);
    }
  }
  const groups = new Map<number, EdgeTarget[]>();
  singles.forEach((s, i) => { const r = root(i); groups.set(r, [...(groups.get(r) ?? []), s.t]); });
  const out: EdgeArrow[] = [];
  for (const [r, of] of groups) {
    /* alone, it is its own root: its own arrow */
    if (of.length === 1) { out.push(singles[r]!.a); continue; }
    const mx = of.reduce((s, t) => s + t.x, 0) / of.length, my = of.reduce((s, t) => s + t.y, 0) / of.length;
    const a = arrowAt(mx, my, w, h, hud, of.map((t) => t.id));
    if (a) out.push(a);
  }
  return out;
}

/** What an arrow says of what it points at: its name, or how many and the first three names. */
export function arrowLabel(names: readonly string[]): string {
  if (names.length <= 1) return `Go to ${names[0] ?? 'the selection'}`;
  return `Go to ${names.length} selected: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}`;
}
