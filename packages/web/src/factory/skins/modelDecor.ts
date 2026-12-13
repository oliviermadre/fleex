/**
 * The decor of Fleex's skin, as `decor.ts` generates it, drawn as a model set on the plan: the top wall has a height
 * and carries what hangs on it (windows, the door, the sign, the clock, a notice board, an extinguisher, a vent), the
 * props have a front and a top, the trees of the yard a trunk and a crown. Picked on the canvas "Fleex Factory —
 * robots, équipe et déco" (Décor B). The neon skin draws the same model in tubes of light (`pen.ts`), on its own
 * ground ruled in light.
 *
 * The side walls and the bottom one are cut low, their top only: a wall standing between the eye and the floor would
 * hide what is built behind it.
 *
 * What moves (a plant's leaves, a cone's lamp, the bubbles of a water cooler, the vent's fan, the clock's second
 * hand) moves only where the skin gives a time; without one it is drawn still.
 */
import { mix } from '../floorLook';
import { seed, treesIn, wallThings, type Prop, type Rect, type WallThing } from '../decor';
import { flatYard, TUBE, type FlatDecorPaint } from './flatDecor';
import type { Palette } from './fleex';
import { bar, disc, fade, ink, lit, oval, poly, put, rising, cycle, slab, sprite, swing, tubes, type Ctx } from './pen';

/** How thick the walls cut low are, how high the top wall stands and how thick its top is, in tiles. */
const WT = 0.45, FACE = 1.6, CAP = 0.25;
/** The terracotta of the pots and of the tape on the boxes, whatever the theme's accent. */
const CLAY = '#D77655';

/** The model's paints on a theme: as picked on a light floor, dimmed towards a dark one. */
interface Look {
  ink: string; sw: number; sh: string; hi: string; wood: string; woodTop: string; woodD: string; card: string; cardTop: string; tape: string; blue: string; blueTop: string; band: string;
  orange: string; orangeD: string; white: string; steel: string; steelTop: string; steelD: string; glass: string; water: string; pot: string; potTop: string; leaf: [string, string, string]; leafS: string;
  red: string; cork: string; corkD: string; notes: [string, string, string, string]; dark: string; amber: string; trunk: string; exit: string; sun: string;
  /** The sign's board and the door's leaves, and whether all this is drawn in tubes of light. */
  board: string; door: string; neon: boolean;
}
const looks = new WeakMap<Palette, Look>(), neonLooks = new WeakMap<Palette, Look>();
function lookOf(pal: Palette, neon = false): Look {
  const kept = neon ? neonLooks : looks, had = kept.get(pal);
  if (had) return had;
  /* tubes take their light from the colours as picked: nothing dimmed */
  const d = (c: string) => (pal.light || neon ? c : mix(c, pal.floor, 0.3));
  const k: Look = {
    ink: pal.light ? '#3f3f46' : '#0c0c0e', sw: 1.6, sh: pal.light ? 'rgba(0,0,0,0.14)' : 'rgba(0,0,0,0.42)', hi: pal.light ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.18)',
    wood: d('#d9a86c'), woodTop: d('#ecc893'), woodD: d('#8a6a3f'), card: d('#dcc19a'), cardTop: d('#ecd9b8'), tape: d(CLAY), blue: d('#5b9bea'), blueTop: d('#8fc0f5'), band: d('#3d6fb0'),
    orange: d('#f97316'), orangeD: d('#c2530e'), white: d('#ffffff'), steel: d('#d4d4d8'), steelTop: d('#f4f4f5'), steelD: d('#8a8a93'), glass: neon ? TUBE.window : d('#bae6fd'), water: d('#7dd3fc'), pot: d(CLAY), potTop: d(mix(CLAY, '#ffffff', 0.3)),
    leaf: [d('#22a05a'), d('#3cc274'), d('#7ddc9c')], leafS: d('#15733f'), red: d('#ef4444'), cork: d('#d9a066'), corkD: d('#9a6b35'), notes: [d('#ffffff'), d('#fde68a'), d('#bfdbfe'), d('#fbcfe8')],
    dark: '#27272a', amber: d('#fbbf24'), trunk: d('#8a6a3f'), exit: d('#16a34a'), sun: pal.light ? 'rgba(253,230,138,0.4)' : 'rgba(253,230,138,0.07)',
    board: neon ? TUBE.sign : '#27272a', door: neon ? TUBE.door : d('#d4d4d8'), neon,
  };
  kept.set(pal, k);
  return k;
}

/** A box of the model: its front, and its top above it. */
function box(ctx: Ctx, K: Look, x: number, y: number, w: number, h: number, d: number, front: string, top: string, r = 3): void {
  slab(ctx, x, y - d, w, d + h, r, front, K.ink, K.sw); slab(ctx, x, y - d, w, d, r, top, K.ink, K.sw);
}
function leaf(ctx: Ctx, len: number, w: number, fill: string, edge: string): void {
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-w, -len * 0.3, -w, -len * 0.75, 0, -len); ctx.bezierCurveTo(w, -len * 0.75, w, -len * 0.3, 0, 0);
  ink(ctx, fill, edge, 1.3);
  fade(ctx, 0.6, () => bar(ctx, 0, -3, 0, -len + 5, edge, 0.9));
}
const LEAVES = [[-64, 28, 0], [64, 28, 0], [-36, 37, 1], [38, 36, 1], [-11, 44, 2], [14, 42, 2]] as const;

/** A prop about the middle of its tile, in hundredths of a tile. `t`: the time it moves with, or none. `n`: a number of its own (no two plants sway together). */
const PROPS: Record<Prop['kind'], (ctx: Ctx, K: Look, t: number | null, n: number) => void> = {
  plant: (ctx, K, t, n) => {
    oval(ctx, 0, 32, 21, 5.5, K.sh);
    LEAVES.forEach(([a, len, f], k) => put(ctx, 0, 10, a + (t == null ? 0 : 4 * swing(t, 2.2 + (k % 3) * 0.6, k * 1.3 + n * 6)), () => leaf(ctx, len, 8, K.leaf[f], K.leafS)));
    poly(ctx, [-13, 12, 13, 12, 10, 32, -10, 32], true, K.pot, K.ink, K.sw); slab(ctx, -15, 8, 30, 6.5, 3, K.potTop, K.ink, K.sw);
  },
  crates: (ctx, K) => {
    const crate = (x: number, y: number, w: number, h: number, d: number) => { box(ctx, K, x, y, w, h, d, K.wood, K.woodTop); for (const q of [1 / 3, 2 / 3]) bar(ctx, x + 3, y + h * q, x + w - 3, y + h * q, K.woodD, 1.1); };
    oval(ctx, 0, 32, 36, 6, K.sh);
    crate(-32, 6, 34, 26, 10); crate(4, 12, 28, 20, 9); crate(-24, -24, 30, 20, 9);
    slab(ctx, -14, -19, 10, 8, 1.5, K.tape);
  },
  barrel: (ctx, K) => {
    oval(ctx, 0, 30, 24, 6, K.sh);
    ctx.beginPath(); ctx.moveTo(-20, -18); ctx.lineTo(-20, 24); ctx.ellipse(0, 24, 20, 7, 0, Math.PI, 0, true); ctx.lineTo(20, -18); ctx.closePath(); ink(ctx, K.blue, K.ink, K.sw);
    for (const y of [-3, 12]) { ctx.beginPath(); ctx.ellipse(0, y, 20, 7, 0, Math.PI, 0, true); ink(ctx, null, K.band, 3.4); }
    bar(ctx, -13, -6, -13, 20, K.hi, 3);
    oval(ctx, 0, -18, 20, 7, K.blueTop, K.ink, K.sw); disc(ctx, 7, -19, 2.4, K.band);
  },
  pallet: (ctx, K) => {
    oval(ctx, 0, 31, 40, 6, K.sh);
    box(ctx, K, -36, 22, 72, 8, 22, K.wood, K.woodTop, 2);
    for (const x of [-27, -7, 13]) slab(ctx, x, 25, 14, 5, 1, K.woodD);
    box(ctx, K, -29, -12, 27, 22, 10, K.card, K.cardTop); slab(ctx, -18, -22, 5, 32, 0, K.tape);
    box(ctx, K, 3, -4, 25, 16, 10, K.card, K.cardTop); slab(ctx, 13, -14, 5, 26, 0, K.tape);
  },
  cone: (ctx, K, t) => {
    oval(ctx, 0, 31, 20, 5, K.sh);
    slab(ctx, -17, 23, 34, 9, 3.5, K.orangeD, K.ink, K.sw);
    poly(ctx, [-4.5, -22, 4.5, -22, 13, 25, -13, 25], true, K.orange, K.ink, K.sw);
    poly(ctx, [-7.4, -6, 7.4, -6, 9.2, 4, -9.2, 4], true, K.white, K.ink, 1); poly(ctx, [-10.5, 11, 10.5, 11, 11.8, 18, -11.8, 18], true, K.white, K.ink, 1);
    /* its lamp: lit half the time */
    fade(ctx, t != null && cycle(t, 1.2) >= 0.5 ? 0.15 : 1, () => lit(() => disc(ctx, 0, -26, 4.2, K.amber, K.ink, 1.2)));
  },
  cooler: (ctx, K, t) => {
    oval(ctx, 0, 32, 19, 5, K.sh);
    box(ctx, K, -14, -2, 28, 34, 6, K.steelTop, K.steel);
    slab(ctx, -7, 7, 5, 5, 1.5, '#3b82f6'); slab(ctx, 2, 7, 5, 5, 1.5, K.red); slab(ctx, -9, 16, 18, 4, 1.5, K.steelD);
    slab(ctx, -4, -12, 8, 6, 1.5, K.glass, K.ink, K.sw); slab(ctx, -10.5, -38, 21, 27, 7, K.water, K.ink, K.sw); slab(ctx, -10.5, -38, 21, 9, 5, K.glass, K.ink, K.sw);
    if (t == null) return;
    for (const [x, y, r, off] of [[-3, -14, 2, 0], [4, -13, 1.5, 0.5]] as const) { const b = rising(t, 2, off); fade(ctx, b.a, () => disc(ctx, x, y - 16 * b.u, r, '#ffffff', K.ink, 0.8)); }
  },
  shelf: (ctx, K) => {
    oval(ctx, 0, 33, 44, 5.5, K.sh);
    slab(ctx, -42, -36, 5, 68, 1.5, K.steelD, K.ink, 1.2); slab(ctx, 37, -36, 5, 68, 1.5, K.steelD, K.ink, 1.2);
    box(ctx, K, -34, -24, 20, 12, 5, K.blue, K.blueTop, 2); box(ctx, K, -8, -26, 14, 14, 5, K.card, K.cardTop, 2); box(ctx, K, 13, -22, 19, 10, 5, K.pot, K.potTop, 2);
    box(ctx, K, -32, 2, 26, 10, 5, K.wood, K.woodTop, 2); box(ctx, K, 3, -1, 22, 13, 5, K.card, K.cardTop, 2); slab(ctx, 12, -6, 4, 18, 0, K.tape);
    box(ctx, K, -24, 20, 30, 8, 4, K.card, K.cardTop, 2);
    for (const y of [-36, -12, 12, 28]) slab(ctx, -41, y, 82, 4.5, 1.5, K.steelTop, K.ink, 1.3);
  },
};
function tree(ctx: Ctx, K: Look): void {
  oval(ctx, 0, 54, 30, 7, K.sh);
  slab(ctx, -7, 16, 14, 38, 4, K.trunk, K.ink, K.sw);
  disc(ctx, -27, 6, 28, K.leaf[0], K.leafS, K.sw); disc(ctx, 27, 8, 27, K.leaf[0], K.leafS, K.sw); disc(ctx, 0, -22, 36, K.leaf[1], K.leafS, K.sw); disc(ctx, -4, 12, 26, K.leaf[1], K.leafS, K.sw);
  if (!K.neon) { disc(ctx, -10, -30, 12, K.leaf[2]); disc(ctx, 14, -10, 9, K.leaf[2]); disc(ctx, -24, 2, 8, K.leaf[2]); }
}

/** The ground outside the walls, and its trees. */
export function modelYard(p: FlatDecorPaint, hall: Rect, floor: Rect): void {
  const { ctx, pal, view } = p, neon = p.style === 'neon', K = lookOf(pal, neon);
  const ox = hall.x - WT, oy = hall.y - WT, ow = hall.w + 2 * WT, oh = hall.h + 2 * WT;
  if (neon) flatYard(p, hall, floor, false);
  else {
    ctx.beginPath();
    ctx.rect(floor.x, floor.y, floor.w, oy - floor.y); ctx.rect(floor.x, oy + oh, floor.w, floor.y + floor.h - oy - oh);
    ctx.rect(floor.x, oy, ox - floor.x, oh); ctx.rect(ox + ow, oy, floor.x + floor.w - ox - ow, oh);
    ctx.fillStyle = mix(mix(pal.floor, pal.ok, pal.light ? 0.07 : 0.04), pal.light ? '#000000' : '#ffffff', 0.025); ctx.fill();
  }
  if (p.z < 6) return;
  tubes(neon, () => { for (const t of treesIn(hall, floor, view)) sprite(ctx, t.x + 1, t.y + 1.05, () => tree(ctx, K), 1.45); });
}

/** The colours of a wall: its face, its top, the foot of its face. A floor of a factory that has several carries its colour on its walls. */
function wallPaint(pal: Palette, tint?: string | null): { face: string; top: string; foot: string } {
  const plain = pal.light ? mix(pal.text, pal.floor, 0.3) : mix(pal.text3, pal.floor, 0.35), face = tint ? mix(tint, plain, 0.45) : plain;
  return { face, top: mix(face, '#ffffff', pal.light ? 0.38 : 0.16), foot: mix(face, '#000000', 0.3) };
}
/** Draw in the wall's own measure: hundredths of a tile, the foot of the top wall at y = 250. */
const onWall = (ctx: Ctx, hall: Rect, draw: () => void): void => { ctx.save(); ctx.translate(0, hall.y - 2.5); ctx.scale(0.01, 0.01); ctx.lineJoin = 'round'; draw(); ctx.restore(); };

function clock(ctx: Ctx, K: Look, cx: number, time: Date, accent: string, seconds: boolean): void {
  const m = time.getMinutes() + time.getSeconds() / 60, hr = (time.getHours() % 12) + m / 60, r = 36;
  disc(ctx, cx, 150, r, K.white, K.ink, 3.3);
  for (let k = 0; k < 12; k++) put(ctx, cx, 150, k * 30, () => bar(ctx, 0, -r + 5, 0, -r + (k % 3 ? 9 : 12), K.ink, k % 3 ? 1.4 : 2.4));
  put(ctx, cx, 150, hr * 30, () => bar(ctx, 0, 0, 0, -r * 0.48, K.ink, 4)); put(ctx, cx, 150, m * 6, () => bar(ctx, 0, 0, 0, -r * 0.7, K.ink, 2.8));
  if (seconds) put(ctx, cx, 150, time.getSeconds() * 6, () => bar(ctx, 0, r * 0.18, 0, -r * 0.76, accent, 1.8));
  disc(ctx, cx, 150, 3.3, accent);
}
function vent(ctx: Ctx, K: Look, cx: number, t: number | null): void {
  slab(ctx, cx - 26, 104, 52, 52, 8, K.steelTop, K.ink, 2); disc(ctx, cx, 130, 20, K.dark);
  for (let k = 0; k < 4; k++) put(ctx, cx, 130, k * 90 + (t == null ? 20 : (t * 360) / 1.4), () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(6, -6, 12, -14, 4, -18); ctx.bezierCurveTo(-2, -14, -3, -6, 0, 0); ink(ctx, K.steelTop); });
  fade(ctx, 0.55, () => { for (const dy of [-9, 0, 9]) bar(ctx, cx - 19, 130 + dy, cx + 19, 130 + dy, K.ink, 1.5); });
  disc(ctx, cx, 130, 3.5, K.steelD, K.ink, 1);
}

/** What moves on the top wall, painted on its own at each frame: the clock with its second hand, the vent's fan. */
export function modelWallThing(p: FlatDecorPaint, hall: Rect, thing: WallThing, t: number): void {
  const neon = p.style === 'neon', K = lookOf(p.pal, neon), cx = (thing.x + 0.5) * 100;
  onWall(p.ctx, hall, () => tubes(neon, () => { if (thing.kind === 'clock') clock(p.ctx, K, cx, p.time, p.pal.accent, true); else if (thing.kind === 'vent') vent(p.ctx, K, cx, t); }));
}
/** Where such a thing paints, in tiles. */
export const wallThingBox = (hall: Rect, thing: WallThing): Rect => ({ x: thing.x - 0.1, y: hall.y - 1.7, w: thing.w + 0.2, h: 1.2 });

/**
 * The walls round the hall: the top one standing, with what hangs on it; the others cut low. `live`: the clock and the
 * vent are painted on their own (`modelWallThing`), not here.
 */
export function modelWalls(p: FlatDecorPaint, hall: Rect, built: Rect | null, sign: string, tint: string | null | undefined, live: boolean): void {
  const { ctx, pal } = p, neon = p.style === 'neon', K = lookOf(pal, neon), W = neon ? { face: '#0b0a16', top: '#0b0a16', foot: '#06050d' } : wallPaint(pal, tint);
  const ox = hall.x - WT, ow = hall.w + 2 * WT, top = hall.y - FACE - CAP, by = hall.y + hall.h, lw = neon ? 0.045 : 0.016, edge = neon ? tint ?? TUBE.wall : K.ink;
  const band = (x: number, y: number, w: number, h: number, fill: string) => { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = lw; ctx.stroke(); };
  band(ox, top, WT, by + WT - top, W.top); band(hall.x + hall.w, top, WT, by + WT - top, W.top); band(ox, by, ow, WT, W.top);
  band(ox, hall.y - FACE, ow, FACE, W.face); band(ox, top, ow, CAP, W.top);
  if (!neon) { ctx.fillStyle = W.foot; ctx.fillRect(ox, hall.y - 0.12, ow, 0.12); }
  const things = wallThings(hall, built);
  /* the bottom wall is cut low: its windows are panes in its top */
  for (const t of things) if (t.kind === 'window') { ctx.fillStyle = neon ? '#0b0a16' : K.glass; ctx.fillRect(t.x + 0.1, by + 0.08, 1.8, WT - 0.16); ctx.strokeStyle = neon ? TUBE.window : K.ink; ctx.lineWidth = neon ? 0.035 : lw; ctx.strokeRect(t.x + 0.1, by + 0.08, 1.8, WT - 0.16); }
  if (p.z < 6) return;
  const word = (s: string, wx: number, sy: number, size: number, max: number, spacing: number, color = '#ffffff') => p.say(s, wx, hall.y - 2.5 + sy / 100, size, color, { align: 'center', weight: 800, mono: true, min: size > 0.3 ? 8 : undefined, max, spacing, dark: true });
  onWall(ctx, hall, () => tubes(neon, () => {
    for (const t of things) {
      const x = t.x * 100;
      if (t.kind === 'window') {
        /* the light it lets in, on the floor */
        poly(ctx, [x + 22, 262, x + 178, 262, x + 225, 400, x + 69, 400], true, K.sun);
        slab(ctx, x + 10, 120, 180, 90, 6, K.white, K.ink, 2); slab(ctx, x + 18, 128, 164, 74, 3, K.glass, K.ink, 1.2);
        if (!neon) fade(ctx, 0.75, () => { bar(ctx, x + 40, 190, x + 80, 140, '#ffffff', 7); bar(ctx, x + 62, 192, x + 94, 152, '#ffffff', 3); });
        bar(ctx, x + 100, 129, x + 100, 201, K.ink, 2); bar(ctx, x + 19, 165, x + 181, 165, K.ink, 2); slab(ctx, x + 4, 208, 192, 8, 3, K.steelTop, K.ink, 1.4);
      } else if (t.kind === 'door') {
        slab(ctx, x - 8, 104, 216, 146, 6, W.foot);
        for (const dx of [0, 102]) { slab(ctx, x + dx, 112, 98, 138, 3, K.door, K.ink, 1.6); disc(ctx, x + dx + 49, 152, 17, K.glass, K.ink, 1.6); if (!neon) slab(ctx, x + dx + 8, 226, 82, 18, 2, K.steelD); }
        slab(ctx, x + 86, 186, 6, 22, 3, K.dark); slab(ctx, x + 108, 186, 6, 22, 3, K.dark);
        slab(ctx, x, 250, 200, 11, 2, K.amber, K.ink, 1.2); for (let k = 0; k < 8; k++) poly(ctx, [x + 10 + k * 25, 250, x + 20 + k * 25, 250, x + 12 + k * 25, 261, x + 2 + k * 25, 261], true, K.dark);
        slab(ctx, x + 68, 80, 64, 20, 5, K.exit, K.ink, 1.2);
      } else if (t.kind === 'sign') {
        const sx = x + 20, sw = t.w * 100 - 40;
        for (const dx of [120, sw - 120]) { poly(ctx, [sx + dx, 100, sx + dx, 78, sx + dx + 22, 78], false, null, K.ink, 3); poly(ctx, [sx + dx + 16, 70, sx + dx + 32, 70, sx + dx + 37, 84, sx + dx + 11, 84], true, K.dark, K.ink, 1.2); }
        slab(ctx, sx, 100, sw, 96, 14, K.board, K.ink, 2.5); slab(ctx, sx + 38, 130, 36, 36, 9, pal.accent);
      } else if (t.kind === 'clock') { if (!live) clock(ctx, K, x + 50, p.time, pal.accent, false); }
      else if (t.kind === 'board') {
        const bx = x + 15;
        slab(ctx, bx, 112, 170, 104, 5, K.cork, K.corkD, 2.5);
        for (const [dx, dy, w, h, f] of [[12, 12, 40, 52, 0], [62, 10, 36, 34, 1], [108, 16, 50, 36, 2], [66, 54, 44, 38, 3]] as const) {
          slab(ctx, bx + dx, 112 + dy, w, h, 2, K.notes[f], K.ink, 1);
          for (const q of [0.35, 0.55, 0.75]) bar(ctx, bx + dx + 5, 112 + dy + h * q, bx + dx + w - 6, 112 + dy + h * q, '#a1a1aa', 1.2);
          disc(ctx, bx + dx + w / 2, 116 + dy, 3, K.red, K.ink, 0.8);
        }
      } else if (t.kind === 'extinguisher') {
        const cx = x + 50;
        slab(ctx, cx - 12, 166, 24, 6, 2, K.dark); ctx.beginPath(); ctx.moveTo(cx + 4, 176); ctx.quadraticCurveTo(cx + 17, 180, cx + 13, 204); ink(ctx, null, K.dark, 3);
        slab(ctx, cx - 9, 180, 18, 48, 7, K.red, K.ink, K.sw); slab(ctx, cx - 5.5, 196, 11, 14, 2, K.white, K.ink, 0.8); slab(ctx, cx - 4, 171, 8, 10, 2, K.dark); bar(ctx, cx - 3, 173, cx - 14, 169, K.dark, 3);
      } else if (t.kind === 'vent') { if (!live) vent(ctx, K, x + 50, null); }
    }
  }));
  for (const t of things) {
    if (t.kind === 'sign') word(sign, t.x + t.w / 2 + 0.24, 149, 0.46, 30, 0.08, neon ? pal.accent : '#ffffff');
    else if (t.kind === 'door') word('EXIT', t.x + 1, 91, 0.13, 14, 0.1);
  }
}

/** Props of the free tiles (`propsIn`), as the model's furniture; faded in build mode. `t`: the time they move with, or none. */
export function modelProps(p: FlatDecorPaint, props: readonly Prop[], faded: boolean, t: number | null): void {
  if (p.z < 8) return;
  const { ctx } = p, neon = p.style === 'neon', K = lookOf(p.pal, neon);
  if (faded) ctx.globalAlpha = 0.35;
  tubes(neon, () => { for (const q of props) sprite(ctx, q.x + 0.5, q.y + 0.5, () => PROPS[q.kind](ctx, K, t, seed(q.x, q.y, 9))); });
  ctx.globalAlpha = 1;
}
/** Whether a prop moves by itself, and where it paints, in tiles. */
export const propMoves = (q: Prop): boolean => q.kind === 'plant' || q.kind === 'cone' || q.kind === 'cooler';
export const propBox = (q: Prop): Rect => ({ x: q.x - 0.1, y: q.y - 0.2, w: 1.2, h: 1.3 });
