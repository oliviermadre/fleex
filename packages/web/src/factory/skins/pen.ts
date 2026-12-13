/**
 * The strokes the floor's figures are drawn with (the station's robot, the people, the decor seen as a model): a
 * figure is drawn in hundredths of a tile about a point of its own (`sprite`), so its numbers are those of its
 * mock-up, and what moves in it is a function of the time (`swing`, `lift`, `cycle`) and of nothing kept.
 * The neon skin draws the same figures with the same strokes, as tubes of light (`tubes`).
 */
export type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/*
 * Tubes of light: how the neon skin draws the same figures. A shape that has an edge becomes a dark shape edged in
 * its own colour made bright; a small thing with no edge (an eye, a stripe, a key) is lit whole; a shadow or a glint
 * (anything that is not a plain colour) is left out, light casting none. Nothing here glows by itself: the skin's
 * bloom does it for the whole picture.
 */
const DARK = '#0b0a16', NEUTRAL = '#a5a9e0', PALE = '#eef0ff';
let tubeOn = false, litOn = false;
/** Draw as tubes of light (or not): every stroke of this pen inside `draw` follows. */
export function tubes(on: boolean, draw: () => void): void { const was = tubeOn; tubeOn = on; try { draw(); } finally { tubeOn = was; } }
/** Within tubes, what is lit whole whatever its edge: a lamp. */
export function lit(draw: () => void): void { const was = litOn; litOn = true; try { draw(); } finally { litOn = was; } }
interface Tube { c: string; grey: boolean; dark: boolean }
const tubeCols = new Map<string, Tube | null>();
/** The light a colour gives: greys a pale or a soft tube, the others their own hue at its brightest. None for what is not a plain colour. */
function tubeOf(col: string): Tube | null {
  const had = tubeCols.get(col);
  if (had !== undefined) return had;
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(col);
  let t: Tube | null = null;
  if (m) {
    const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((h) => parseInt(h, 16)) as [number, number, number], hi = Math.max(r, g, b), lo = Math.min(r, g, b), lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (hi === 0 || (hi - lo) / hi < 0.18) t = { c: lum > 0.55 ? PALE : NEUTRAL, grey: true, dark: lum < 0.3 };
    else { const up = (v: number) => Math.round(((v * 255) / hi) * 0.88 + 255 * 0.12).toString(16).padStart(2, '0'); t = { c: `#${up(r)}${up(g)}${up(b)}`, grey: false, dark: lum < 0.3 }; }
  }
  tubeCols.set(col, t);
  return t;
}
/** Fill and edge a shape, as it is or as a tube of light. */
function lay(ctx: Ctx, fill: string | null | undefined, stroke: string | null | undefined, sw: number, doFill: () => void, doStroke: () => void): void {
  if (!tubeOn) {
    if (fill) { ctx.fillStyle = fill; doFill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = sw; doStroke(); }
    return;
  }
  const a = fill ? tubeOf(fill) : null, b = stroke ? tubeOf(stroke) : null;
  if (fill) {
    if (!a) return;
    if (litOn || (!stroke && !a.dark)) { ctx.fillStyle = a.c; doFill(); return; }
    ctx.fillStyle = DARK; doFill();
    /* a white thing edged in a colour (a bubble, a clipboard) keeps the colour */
    ctx.strokeStyle = a.grey && b && !b.grey ? b.c : a.c; ctx.lineWidth = stroke ? Math.max(sw * 1.6, 3) : 1.7; doStroke();
  } else if (b) { ctx.strokeStyle = b.c; ctx.lineWidth = sw; doStroke(); }
}
/** Fill and edge the path just traced. */
export function ink(ctx: Ctx, fill?: string | null, stroke?: string | null, sw = 1.6): void {
  lay(ctx, fill, stroke, sw, () => ctx.fill(), () => ctx.stroke());
}
export function disc(ctx: Ctx, cx: number, cy: number, r: number, fill?: string | null, stroke?: string | null, sw?: number): void {
  ctx.beginPath(); ctx.arc(cx, cy, Math.max(0.01, r), 0, TAU); ink(ctx, fill, stroke, sw);
}
export function oval(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, fill?: string | null, stroke?: string | null, sw?: number): void {
  ctx.beginPath(); ctx.ellipse(cx, cy, Math.max(0.01, rx), Math.max(0.01, ry), 0, 0, TAU); ink(ctx, fill, stroke, sw);
}
/** A rectangle with rounded corners. */
export function slab(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill?: string | null, stroke?: string | null, sw?: number): void {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + q, y); ctx.lineTo(x + w - q, y); ctx.arcTo(x + w, y, x + w, y + q, q); ctx.lineTo(x + w, y + h - q); ctx.arcTo(x + w, y + h, x + w - q, y + h, q);
  ctx.lineTo(x + q, y + h); ctx.arcTo(x, y + h, x, y + h - q, q); ctx.lineTo(x, y + q); ctx.arcTo(x, y, x + q, y, q); ctx.closePath();
  ink(ctx, fill, stroke, sw);
}
/** A line with round ends. */
export function bar(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, stroke: string, sw: number): void {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineCap = 'round'; ink(ctx, null, stroke, sw); ctx.lineCap = 'butt';
}
/** Points joined in order (`x, y, x, y…`), closed into a shape or left open as a line with round ends. */
export function poly(ctx: Ctx, pts: readonly number[], closed: boolean, fill?: string | null, stroke?: string | null, sw?: number): void {
  ctx.beginPath();
  for (let i = 0; i + 1 < pts.length; i += 2) { if (i) ctx.lineTo(pts[i]!, pts[i + 1]!); else ctx.moveTo(pts[i]!, pts[i + 1]!); }
  if (closed) ctx.closePath(); else ctx.lineCap = 'round';
  ink(ctx, fill, stroke, sw); ctx.lineCap = 'butt';
}
/** A curve from one point to another, pulled towards a third. */
export function curve(ctx: Ctx, x0: number, y0: number, qx: number, qy: number, x1: number, y1: number, stroke: string, sw: number): void {
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(qx, qy, x1, y1); ctx.lineCap = 'round'; ink(ctx, null, stroke, sw); ctx.lineCap = 'butt';
}
const paths = new Map<string, Path2D>();
/** A shape written as an SVG path (made once): nothing off a page, where there is no `Path2D`. */
export function trace(ctx: Ctx, d: string, fill?: string | null, stroke?: string | null, sw = 1.6): void {
  if (typeof Path2D === 'undefined') return;
  let p = paths.get(d);
  if (!p) { p = new Path2D(d); paths.set(d, p); }
  const path = p;
  lay(ctx, fill, stroke, sw, () => ctx.fill(path), () => ctx.stroke(path));
}
/** Draw about a point, turned by so many degrees, and mirrored or scaled. */
export function put(ctx: Ctx, x: number, y: number, deg: number, draw: () => void, sx = 1, sy = 1): void {
  ctx.save(); ctx.translate(x, y);
  if (deg) ctx.rotate((deg * Math.PI) / 180);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  draw(); ctx.restore();
}
/** Draw at a share of the opacity things are painted with (a figure faded in build mode stays faded). */
export function fade(ctx: Ctx, k: number, draw: () => void): void {
  const a = ctx.globalAlpha; ctx.globalAlpha = a * Math.max(0, Math.min(1, k)); draw(); ctx.globalAlpha = a;
}
/** A figure drawn in hundredths of a tile about a point of the floor given in tiles. */
export function sprite(ctx: Ctx, wx: number, wy: number, draw: () => void, scale = 1): void {
  ctx.save(); ctx.translate(wx, wy); ctx.scale(0.01 * scale, 0.01 * scale); ctx.lineJoin = 'round'; draw(); ctx.restore();
}
/** A speech bubble about a point: a rounded box from `top` to `bottom`, `hw` wide each side, its tail down to the left. */
export function speech(ctx: Ctx, x: number, y: number, hw: number, top: number, bottom: number, r: number, fill: string, stroke: string, sw: number): void {
  const l = x - hw, rgt = x + hw, t = y + top, b = y + bottom;
  ctx.beginPath();
  ctx.moveTo(l + r, t); ctx.lineTo(rgt - r, t); ctx.arcTo(rgt, t, rgt, t + r, r); ctx.lineTo(rgt, b - r); ctx.arcTo(rgt, b, rgt - r, b, r);
  ctx.lineTo(x, b); ctx.lineTo(x - 8, b + 8); ctx.lineTo(x - 8, b); ctx.lineTo(l + r, b); ctx.arcTo(l, b, l, b - r, r); ctx.lineTo(l, t + r); ctx.arcTo(l, t, l + r, t, r); ctx.closePath();
  ink(ctx, fill, stroke, sw);
}

/** From -1 to 1 and back, `d` seconds each way. */
export const swing = (t: number, d: number, phase = 0): number => Math.sin((Math.PI * t) / d + phase);
/** From 0 to 1 and back, `d` seconds each way. */
export const lift = (t: number, d: number, phase = 0): number => 0.5 - 0.5 * Math.cos((Math.PI * t) / d + phase);
/** How far into a turn of `d` seconds, from 0 to 1, `off` of a turn ahead. */
export const cycle = (t: number, d: number, off = 0): number => (((t / d + off) % 1) + 1) % 1;
/** Eyes shut for a fifth of a second every `every` seconds, not all figures at once (`seed`). */
export const shut = (t: number, every: number, seed = 0): boolean => cycle(t + seed * 0.37, every) > 1 - 0.2 / every;
/** Something that rises and fades (a bubble, a drop, a chip): how high it is of its way (0 to 1) and how opaque. */
export function rising(t: number, d: number, off = 0): { u: number; a: number } {
  const u = cycle(t, d, off);
  return { u, a: u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8 };
}
