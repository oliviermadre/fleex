/**
 * The stack: every floor of the factory at once, each as a plate that shows what is built on it. Two ways to lay the
 * plates: piled, seen from three quarters, the top floor at the top (`pileGeom`); or side by side, flat, the ground
 * floor first (`mosaicGeom`). All the plates share one scale, so a floor twice as large is drawn twice as large, and
 * each is placed by the middle of what is built on it, not by where that stands on its floor: the pile is threaded
 * on one axis, like a skewer, wherever each floor was built; in the mosaic each plate sits in the middle of its cell.
 *
 * This file is the geometry and the painting; `FactoryStack.tsx` is the overlay that holds them. Pure but for the
 * canvas it is handed.
 */
import { needKind } from './needs';
import { isArrival, leadsAway, PORT_COLOR } from './teleport';
import type { FactoryTicket, MachineSpec } from './types';

export interface Box { x0: number; y0: number; x1: number; y1: number }
/**
 * Where a plate is drawn. A point of the floor is first counted from the middle of its plate (`X = x - cx`,
 * `Y = y - cy`), then goes to `ox + (X - U.x0)·s + (U.y1 - Y)·k·s`, `oy + (Y - U.y0)·v·s`.
 */
export interface Plate { ox: number; oy: number; s: number; k: number; v: number; cx: number; cy: number }
/** `U` is the room the plates take once each is counted from its own middle: as wide as the widest, as deep as the deepest. */
export interface StackGeom { U: Box; plates: Plate[] }

/** How far a pile leans (`K`) and how flat its plates lie (`V`): three quarters, from above and a little from the left. */
const K = 0.42, V = 0.3;
/** The room kept round what is built, and the smallest plate, in tiles: a floor with a lone Inbound still shows as one. */
const ROOM = 3, MIN_W = 28, MIN_H = 14;
export const SPREAD_MIN = 0.4, SPREAD_MAX = 2, SPREAD_STEP = 0.2;
export const clampSpread = (v: number): number => Math.round(Math.max(SPREAD_MIN, Math.min(SPREAD_MAX, v)) * 10) / 10;

/** What a floor shows of itself in the stack: what is built on it and a little room round it. */
export function plateOf(machines: readonly MachineSpec[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of machines) { x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y); x1 = Math.max(x1, m.x + m.w); y1 = Math.max(y1, m.y + m.h); }
  if (!machines.length) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; }
  x0 -= ROOM; y0 -= ROOM; x1 += ROOM; y1 += ROOM;
  const gx = Math.max(0, MIN_W - (x1 - x0)) / 2, gy = Math.max(0, MIN_H - (y1 - y0)) / 2;
  return { x0: x0 - gx, y0: y0 - gy, x1: x1 + gx, y1: y1 + gy };
}
/** Each box counted from its own middle, and those middles. */
function centred(boxes: readonly Box[]): { mid: { x: number; y: number }[]; own: Box[] } {
  const mid = boxes.map((b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }));
  return { mid, own: boxes.map((b, i) => ({ x0: b.x0 - mid[i]!.x, y0: b.y0 - mid[i]!.y, x1: b.x1 - mid[i]!.x, y1: b.y1 - mid[i]!.y })) };
}
const union = (boxes: readonly Box[]): Box => boxes.reduce((u, b) => ({ x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

/**
 * The plates piled, the first box at the top. `spread` is how far apart they are: at 1 each plate starts where the
 * one above it ends, so none covers another whatever their sizes; under 1 they overlap, over 1 there is air between
 * them. The middles of the plates are one under the other. The pile is scaled to fit the room it is given, and
 * centred in it.
 */
export function pileGeom(given: readonly Box[], room: { x: number; y: number; w: number; h: number }, spread = 1): StackGeom {
  const { mid, own: boxes } = centred(given), U = union(boxes), uw = U.x1 - U.x0, uh = U.y1 - U.y0, off = [0];
  boxes.forEach((b, i) => { const nb = boxes[i + 1]; if (nb) off.push(off[i]! + Math.max(1.1, ((b.y1 - nb.y0) * V + 0.7) * spread)); });
  /* how tall the pile is, in tiles: the top of the highest plate to the foot of the lowest */
  const top = Math.min(...boxes.map((b, i) => off[i]! + (b.y0 - U.y0) * V)), foot = Math.max(...boxes.map((b, i) => off[i]! + (b.y1 - U.y0) * V));
  const tall = Math.max(1, foot - top), wide = uw + uh * K;
  const s = Math.max(0.5, Math.min(room.w / wide, room.h / tall, 16));
  const ox = room.x + (room.w - wide * s) / 2, oy = room.y + (room.h - tall * s) / 2 - top * s;
  return { U, plates: boxes.map((_, i) => ({ ox, oy: oy + off[i]! * s, s, k: K, v: V, cx: mid[i]!.x, cy: mid[i]!.y })) };
}
/** How many columns show `n` plates of this shape largest in this room. */
function columns(n: number, uw: number, uh: number, w: number, h: number, head: number): number {
  let best = 1, at = 0;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols), s = Math.min((w / cols - 24) / uw, (h / rows - head - 14) / uh);
    if (s > at + 1e-9) { at = s; best = cols; }
  }
  return best;
}
/** The plates side by side, flat, in reading order; `head` is the room kept over each for its name. */
export function mosaicGeom(given: readonly Box[], room: { x: number; y: number; w: number; h: number }, head = 26): StackGeom {
  const { mid, own: boxes } = centred(given), U = union(boxes), uw = U.x1 - U.x0, uh = U.y1 - U.y0, n = Math.max(1, boxes.length);
  const cols = columns(n, uw, uh, room.w, room.h, head), rows = Math.ceil(n / cols), cw = room.w / cols, ch = room.h / rows;
  const s = Math.max(0.5, Math.min((cw - 24) / uw, (ch - head - 14) / uh, 16));
  return { U, plates: boxes.map((_, i) => ({ ox: room.x + (i % cols) * cw + (cw - uw * s) / 2, oy: room.y + Math.floor(i / cols) * ch + head + (ch - head - uh * s) / 2, s, k: 0, v: 1, cx: mid[i]!.x, cy: mid[i]!.y })) };
}

/** A point of floor `i`, on the screen; and back. */
export function project(g: StackGeom, i: number, x: number, y: number): { x: number; y: number } {
  const p = g.plates[i]!, X = x - p.cx, Y = y - p.cy;
  return { x: p.ox + (X - g.U.x0) * p.s + (g.U.y1 - Y) * p.k * p.s, y: p.oy + (Y - g.U.y0) * p.v * p.s };
}
export function unproject(g: StackGeom, i: number, px: number, py: number): { x: number; y: number } {
  const p = g.plates[i]!, Y = g.U.y0 + (py - p.oy) / (p.v * p.s);
  return { x: p.cx + g.U.x0 + (px - p.ox - (g.U.y1 - Y) * p.k * p.s) / p.s, y: p.cy + Y };
}
/** The order plates are painted in: from the last to the first, so each covers the one under it; the one pointed at over them all. */
export function paintOrder(n: number, front: number | null): number[] {
  const order = Array.from({ length: n }, (_, i) => n - 1 - i);
  if (front != null && front >= 0 && front < n) { order.splice(order.indexOf(front), 1); order.push(front); }
  return order;
}
/** The plate under a point of the screen: the one painted last there. */
export function plateAt(g: StackGeom, boxes: readonly Box[], px: number, py: number, front: number | null): number | null {
  for (const i of paintOrder(boxes.length, front).reverse()) {
    const b = boxes[i]!, w = unproject(g, i, px, py);
    if (w.x >= b.x0 && w.x <= b.x1 && w.y >= b.y0 && w.y <= b.y1) return i;
  }
  return null;
}

/** The inks of the stack, read from the page's theme. */
export interface StackInk { base: string; surface: string; edge: string; text: string; muted: string; warn: string; ok: string; accent: string }
/** One floor as the stack paints it. */
export interface StackFloor { id: string; color: string; shown: boolean; machines: readonly MachineSpec[]; tickets: readonly FactoryTicket[] }

function quad(c: CanvasRenderingContext2D, g: StackGeom, i: number, b: Box): void {
  const p = [project(g, i, b.x0, b.y0), project(g, i, b.x1, b.y0), project(g, i, b.x1, b.y1), project(g, i, b.x0, b.y1)];
  c.beginPath(); c.moveTo(p[0]!.x, p[0]!.y); for (let k = 1; k < 4; k++) c.lineTo(p[k]!.x, p[k]!.y); c.closePath();
}
const machineInk = (m: MachineSpec, ink: StackInk): string | null =>
  m.kind === 'label' || m.kind === 'area' || m.kind === 'arm' ? null
    : m.kind === 'belt' || m.kind === 'bridge' ? ink.muted
    : m.kind === 'station' ? ink.accent
    : m.kind === 'exit' ? ink.ok
    : m.kind === 'teleporter' ? m.color ?? PORT_COLOR
    : ink.text;

/**
 * Paint the stack: each plate with its areas, its machines and its tickets (those that wait for someone larger, in
 * the warning colour), then the teleporters that lead from one floor to another, as a line between their plates.
 * `hot` is the floor pointed at: it is painted over the others, which fade.
 */
export function paintStack(c: CanvasRenderingContext2D, g: StackGeom, floors: readonly StackFloor[], boxes: readonly Box[], ink: StackInk, hot: number | null): void {
  for (const i of paintOrder(floors.length, hot)) {
    const f = floors[i]!, b = boxes[i]!, fade = hot != null && hot !== i ? 0.35 : 1, lit = hot === i || f.shown;
    c.globalAlpha = fade;
    quad(c, g, i, b); c.fillStyle = ink.surface; c.fill();
    c.globalAlpha = fade * (f.shown ? 0.2 : 0.09); c.fillStyle = f.color; c.fill();
    c.globalAlpha = fade; c.strokeStyle = lit ? f.color : ink.edge; c.lineWidth = hot === i ? 2.5 : f.shown ? 1.75 : 1; c.stroke();
    for (const m of f.machines) if (m.kind === 'area') { quad(c, g, i, { x0: m.x, y0: m.y, x1: m.x + m.w, y1: m.y + m.h }); c.globalAlpha = fade * 0.18; c.fillStyle = m.color; c.fill(); }
    for (const m of f.machines) {
      const col = machineInk(m, ink);
      if (!col) continue;
      const light = m.kind === 'belt' || m.kind === 'bridge' || m.kind === 'zone';
      quad(c, g, i, { x0: m.x + 0.08, y0: m.y + 0.08, x1: m.x + m.w - 0.08, y1: m.y + m.h - 0.08 });
      c.globalAlpha = fade * (light ? 0.45 : 0.9); c.fillStyle = col; c.fill();
    }
    c.globalAlpha = fade;
    for (const t of f.tickets) {
      const p = project(g, i, t.x + 0.5, t.y + 0.5), needs = needKind(t) !== null;
      c.fillStyle = needs ? ink.warn : ink.text; c.beginPath(); c.arc(p.x, p.y, needs ? 3 : 1.8, 0, Math.PI * 2); c.fill();
    }
  }
  /* what leads from a floor to another: a line from the departure to its arrival, over the plates */
  const at = new Map(floors.map((f, i) => [f.id, i]));
  c.setLineDash([5, 4]); c.lineWidth = 1.25;
  floors.forEach((f, i) => {
    for (const m of f.machines) {
      if (!leadsAway(m)) continue;
      const j = at.get(m.toFloor!), to = j === undefined ? undefined : floors[j]!.machines.find((q) => q.id === m.to);
      if (j === undefined || !isArrival(to)) continue;
      const a = project(g, i, m.x + 0.5, m.y + 0.5), b = project(g, j, to.x + 0.5, to.y + 0.5);
      c.globalAlpha = hot != null && hot !== i && hot !== j ? 0.2 : 0.85; c.strokeStyle = m.color ?? to.color ?? PORT_COLOR;
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      c.beginPath(); c.arc(b.x, b.y, 3, 0, Math.PI * 2); c.fillStyle = c.strokeStyle; c.fill();
    }
  });
  c.setLineDash([]); c.globalAlpha = 1;
}
