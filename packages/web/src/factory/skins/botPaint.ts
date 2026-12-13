/**
 * The robot of a station, in Fleex's skin: a small robot with a screen for a face, seen from three quarters, standing
 * in the station's corner. Robots work in the stations; people walk the floor and decide at the gates
 * (`crewPaint.ts`). Picked on the canvas "Fleex Factory — robots, équipe et déco" (Robots B).
 *
 * It says what the station does (`workerState`) with its eyes, its antenna's lamp and its arms: at work it types, a
 * green lamp beating; waiting it looks about and blinks; asleep its head drops, its antenna too, the lamp out;
 * calling (a run failed) its screen turns red, it shakes and waves; asking, it tilts its head, an arm up.
 * The letters over it ("z", "!", "?") are the skin's to write: `botWorker` says where.
 */
import type { WorkerState } from '../people';
import type { Palette } from './fleex';
import { bar, curve, disc, fade, lift, lit as lamplit, oval, poly, put, rising, cycle, shut, slab, speech, sprite, swing, tubes, type Ctx } from './pen';

const INK = '#27272a', STEEL = '#f4f4f5', STEEL3 = '#c8c8ce', SCREEN = '#1f1f23';
const SOFT: Record<WorkerState, string> = { work: '#86efac', wait: '#7dd3fc', sleep: '#8b8b94', call: '#fca5a5', ask: '#fcd34d' };

/** How lit its lamp is at a time: beating at work, slow while it waits, flashing when it calls. */
function lit(state: WorkerState, t: number): number {
  if (state === 'work') return 0.62 + 0.38 * Math.cos((Math.PI * t) / 0.6);
  if (state === 'wait') return 0.62 + 0.38 * Math.cos((Math.PI * t) / 2);
  if (state === 'ask') return 0.62 + 0.38 * Math.cos((Math.PI * t) / 0.9);
  if (state === 'call') return cycle(t, 0.5) < 0.5 ? 1 : 0.15;
  return 0;
}

/**
 * The robot about (cx, cy), in tiles, at `t` seconds. `accent`: the colour of its ears, hands and chest (the kind of
 * run its station does). Gives back where the skin writes its mark, in tiles: a "!" on its red disc or a "?" in its
 * bubble. `neon`: drawn in tubes of light, its screen and its lamp alone lit.
 */
export function botWorker(ctx: Ctx, cx: number, cy: number, state: WorkerState, t: number, pal: Palette, accent: string, id: number, neon = false): { mark: { x: number; y: number } | null } {
  const lampCol = { work: pal.ok, wait: '#38bdf8', sleep: '#a1a1aa', call: pal.danger, ask: pal.amber || '#f59e0b' }[state], soft = SOFT[state], glow = lit(state, t);
  let mark: { x: number; y: number } | null = null;
  const lamp = (x: number, y: number, r: number) => { if (state !== 'sleep') fade(ctx, 0.28 * glow, () => disc(ctx, x, y, r * 2, lampCol)); if (state === 'sleep') disc(ctx, x, y, r, lampCol, INK, 1.4); else lamplit(() => disc(ctx, x, y, r, lampCol, INK, 1.4)); };
  const arm = (side: number) => {
    const up = side > 0 && (state === 'call' || state === 'ask');
    const a = up ? (state === 'call' ? -152 + 14 * swing(t, 0.3) : -138 + 4 * swing(t, 1.1)) : state === 'work' ? side * 24 : side * -12;
    const tap = state === 'work' && cycle(t, 0.32, side > 0 ? 0.5 : 0) >= 0.5 ? 4 : 0;
    put(ctx, side * 17, 9, a, () => { bar(ctx, 0, tap, 0, 14 + tap, INK, 8.4); bar(ctx, 0, tap, 0, 14 + tap, STEEL3, 5); disc(ctx, 0, 16 + tap, 4.8, accent, INK, 1.6); });
  };
  const face = () => {
    if (state === 'work') {
      const nx = 3 * swing(t, 0.7);
      slab(ctx, -12 + nx, -25, 8, 5, 2.5, soft); slab(ctx, 4 + nx, -25, 8, 5, 2.5, soft);
      fade(ctx, 0.7 * (0.62 + 0.38 * Math.cos((Math.PI * t) / 0.5)), () => slab(ctx, -8, -16, 16, 2, 1, soft));
    } else if (state === 'wait') {
      const u = cycle(t, 5, id * 0.13), lx = u < 0.4 ? -3 : u < 0.5 ? -3 + 60 * (u - 0.4) : u < 0.9 ? 3 : 3 - 60 * (u - 0.9), ry = shut(t, 4, id) ? 0.5 : 4;
      oval(ctx, -8 + lx, -23, 4, ry, soft); oval(ctx, 8 + lx, -23, 4, ry, soft);
      curve(ctx, -4, -15.5, 0, -12.5, 4, -15.5, soft, 1.8);
    } else if (state === 'sleep') {
      curve(ctx, -12, -22, -8, -18, -4, -22, soft, 2.2); curve(ctx, 4, -22, 8, -18, 12, -22, soft, 2.2);
    } else if (state === 'call') {
      fade(ctx, 0.62 + 0.38 * Math.cos((Math.PI * t) / 0.3), () => { poly(ctx, [-12, -27, -6, -23, -12, -19], false, null, soft, 2.6); poly(ctx, [12, -27, 6, -23, 12, -19], false, null, soft, 2.6); });
      poly(ctx, [-5, -14, -2.5, -16, 0, -14, 2.5, -16, 5, -14], false, null, soft, 1.8);
    } else {
      disc(ctx, -8, -22, 3, soft); disc(ctx, 8, -23, 5, soft); bar(ctx, 3, -31, 13, -32.5, soft, 2); disc(ctx, 0, -14, 1.8, soft);
    }
  };
  const head = () => {
    const bob = state === 'work' ? -2 * lift(t, 0.32) : state === 'sleep' ? -2 * lift(t, 2.4) : 0;
    put(ctx, 0, (state === 'sleep' ? 3 : 0) + bob, state === 'sleep' ? 9 : state === 'ask' ? -8 + 4 * swing(t, 1.6) : 0, () => {
      slab(ctx, -28, -27, 7, 12, 3, accent, INK, 1.5); slab(ctx, 21, -27, 7, 12, 3, accent, INK, 1.5);
      put(ctx, 0, -40, state === 'sleep' ? 55 : state === 'wait' ? 8 * swing(t, 2.4) : 0, () => { bar(ctx, 0, 0, 0, -9, INK, 2.2); lamp(0, -12.5, 4.4); });
      slab(ctx, -24, -40, 48, 36, 13, '#ffffff', INK, 2);
      slab(ctx, -18, -34, 36, 24, 8, state === 'call' ? '#3b1114' : state === 'sleep' ? '#2e2e34' : SCREEN);
      face();
    });
  };
  sprite(ctx, cx, cy - 0.02, () => tubes(neon, () => {
    oval(ctx, 0, 36, 26, 6.5, pal.light ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.4)');
    put(ctx, state === 'call' ? 1.5 * swing(t, 0.09) : 0, 0, 0, () => {
      slab(ctx, -14, 26, 10, 9, 3.5, INK); slab(ctx, 4, 26, 10, 9, 3.5, INK);
      slab(ctx, -4.5, -6, 9, 10, 2, STEEL3, INK, 1.5);
      slab(ctx, -17, 2, 34, 28, 11, STEEL, INK, 2);
      slab(ctx, -10, 11, 20, 10, 4, accent, INK, 1.4);
      disc(ctx, -4.5, 16, 1.6, '#ffffff'); disc(ctx, 0, 16, 1.6, 'rgba(255,255,255,0.6)'); disc(ctx, 4.5, 16, 1.6, 'rgba(255,255,255,0.35)');
      if (state === 'work') { slab(ctx, -26, 22, 52, 11, 4, '#3f3f46', INK, 1.5); for (let i = 0; i < 5; i++) slab(ctx, -19 + i * 8.5, 25.5, 5, 3.5, 1, '#a1a1aa'); }
      arm(-1); arm(1); head();
    });
    if (state === 'work') {
      /* what it makes, rising off its console: a chip each side */
      for (const [x, y, off, col] of [[-33, -6, 0, pal.ok], [33, -12, 0.5, accent]] as const) { const r = rising(t, 1.3, off); fade(ctx, r.a, () => slab(ctx, x - 3, y - 3 - 16 * r.u, 6, 6, 1.5, col)); }
    } else if (state === 'call') {
      for (const off of [0, 0.5]) { const u = cycle(t, 1.4, off); fade(ctx, 0.9 * (1 - u), () => disc(ctx, 0, -52.5, 5 * (0.5 + 2.1 * u), null, pal.danger, 2)); }
      const y = -44 - 4 * lift(t, 0.4);
      disc(ctx, -34, y, 11, pal.danger, '#ffffff', 2.5);
      mark = { x: cx - 0.34, y: cy - 0.02 + y / 100 };
    } else if (state === 'ask') {
      const y = -46 - 4 * lift(t, 1.1);
      speech(ctx, -36, y, 18, -14, 10, 6, '#ffffff', pal.amber || '#f59e0b', 2.5);
      mark = { x: cx - 0.36, y: cy - 0.02 + (y - 2) / 100 };
    }
  }));
  return { mark };
}
