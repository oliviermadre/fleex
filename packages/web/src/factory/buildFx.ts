/**
 * What building shows, as in a construction game: a machine put down warps in (a wire frame, filled from the bottom,
 * then a ring that closes in on it; a belt is not filled, it would only blur the line it draws), a machine taken off
 * leaves dust (a dashed outline, grains bursting off it every way, more and bigger the bigger it was, faded out).
 *
 * Pure: no DOM, no canvas. Told by the page what one of its own actions did to the layout (`observe`: the machines
 * before and after), asked at each frame which effects run and how far along (`active`). Only the page's actions
 * tell it: a snapshot, a floor gone to, an import or a save that failed and was rolled back never come here, so they
 * play nothing. Its clock is the page's (`performance.now()`), as the minimap's pings (`minimapPing.ts`): an effect
 * that ended while the tab was hidden is not played again when it comes back. The flat skins paint it (`FleexSkin`).
 */
import { decor } from './layoutOps';
import type { MachineSpec } from './types';

/** A warp-in: 350 ms filling, then 200 ms of ring. A dust: 250 ms. */
export const WARP_MS = 550, FILL_MS = 350, DUST_MS = 250;
/** At most that many effects for one action: removing 100 machines would otherwise throw 800 grains. */
export const MAX_FX = 24;
/** The ring closes in from that many tiles round the machine. */
export const RING_ROOM = 0.5;
/** The dust's grains: never more than that many for one machine, so a big one does not hide the floor. */
export const MAX_GRAINS = 48;
/** How big a grain is, in tiles: the biggest only on big machines. */
export const GRAIN_MIN = 0.04, GRAIN_MAX = 0.12;
/** How far past the machine's edge a grain goes, in tiles: the farthest only from big machines. */
export const REACH_MIN = 0.4, REACH_MAX = 1;

export type FxKind = 'warp' | 'dust';
export interface FxBox { x: number; y: number; w: number; h: number }
/** One grain of a dust: which way it goes (radians), how big it is and how far past the edge it ends, in tiles. */
export interface Grain { angle: number; size: number; reach: number }
export interface ActiveFx {
  kind: FxKind;
  /** The machine's id. */
  id: string;
  /** Its tiles: where it stands, or stood. */
  box: FxBox;
  /** A warp-in that fills the machine from its bottom: every one but a belt's. */
  fills: boolean;
  /** A dust's grains, drawn once when it starts (none for a warp-in): they do not shake from one frame to the next. */
  grains: Grain[];
  startedAt: number;
  /** 0 at its start, towards 1 at its end. */
  progress: number;
}

type Running = Omit<ActiveFx, 'progress'>;

const span = (kind: FxKind): number => (kind === 'warp' ? WARP_MS : DUST_MS);
const boxOf = (m: MachineSpec): FxBox => ({ x: m.x, y: m.y, w: m.w, h: m.h });

export class BuildFx {
  private running: Running[] = [];

  /**
   * One action of the page, at `now`: the machines before it and after it. Those that came play a warp-in, those that
   * went play their dust; a machine that keeps its id (moved, turned, resized) plays nothing. `before` null: nothing
   * was shown yet, nothing is news. `still`: the user asked for less motion, nothing is played.
   */
  observe(before: readonly MachineSpec[] | null | undefined, after: readonly MachineSpec[] | null | undefined, now: number, still: boolean): void {
    if (!before || !after || still) return;
    const was = new Set(before.map((m) => m.id)), is = new Set(after.map((m) => m.id));
    let room = MAX_FX;
    for (const m of before) {
      if (is.has(m.id) || decor(m)) continue;
      /* taken off as it lands (an undo straight after): its warp-in stops, its dust plays */
      this.running = this.running.filter((f) => !(f.kind === 'warp' && f.id === m.id));
      if (room-- > 0) this.running.push({ kind: 'dust', id: m.id, box: boxOf(m), fills: false, grains: dustGrains(boxOf(m), m.id), startedAt: now });
    }
    for (const m of after) {
      if (was.has(m.id) || decor(m)) continue;
      this.running = this.running.filter((f) => !(f.kind === 'warp' && f.id === m.id));
      if (room-- > 0) this.running.push({ kind: 'warp', id: m.id, box: boxOf(m), fills: m.kind !== 'belt', grains: [], startedAt: now });
    }
  }

  /** Another floor, or the page gone: nothing that runs is kept. */
  reset(): void { this.running = []; }

  /** The effects running at `now`, in the order they started; those over are dropped for good. */
  active(now: number): ActiveFx[] {
    this.running = this.running.filter((f) => now - f.startedAt < span(f.kind));
    return this.running.map((f) => ({ ...f, box: { ...f.box }, grains: [...f.grains], progress: Math.max(0, now - f.startedAt) / span(f.kind) }));
  }

  /** At least one effect runs at `now`: the floor is painted at every frame meanwhile. */
  busy(now: number): boolean {
    return this.running.some((f) => now - f.startedAt < span(f.kind));
  }
}

/**
 * A warp-in at `progress`: how much of the machine is filled from its bottom (0 to 1, its wire frame round it while
 * it fills), then the ring that closes in on it as it fades (null while it fills).
 */
export function warpLook(progress: number): { fill: number; ring: { room: number; alpha: number } | null } {
  const t = Math.min(1, Math.max(0, progress)) * WARP_MS;
  if (t < FILL_MS) return { fill: t / FILL_MS, ring: null };
  const q = Math.min(1, (t - FILL_MS) / (WARP_MS - FILL_MS));
  return { fill: 1, ring: { room: RING_ROOM * (1 - q), alpha: 1 - q } };
}

/** Numbers from 0 to 1 drawn from a string, the same each time for the same string. */
function seeded(s: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619); }
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * The grains of the dust of a machine that stood on `box`, drawn from `seed` (its id): for A tiles, between 4 + 2A and
 * 8 + 4A of them (at most 48), each its own way, from 0.04 to 0.12 tile big and from 0.4 to 1 tile past the edge, the
 * biggest and the farthest only from big machines. A belt throws 6 to 12 small ones, a 2×2 station 12 to 24.
 */
export function dustGrains(box: FxBox, seed: string): Grain[] {
  const r = seeded(seed), area = Math.max(1, box.w * box.h);
  /* 0 for one tile, 1 from nine on: how much of the bigger, farther grains it may throw */
  const big = Math.min(1, (area - 1) / 8);
  const lo = Math.min(MAX_GRAINS, 4 + 2 * area), hi = Math.min(MAX_GRAINS, 8 + 4 * area), n = lo + Math.floor(r() * (hi - lo + 1));
  const sizeTop = GRAIN_MIN + (GRAIN_MAX - GRAIN_MIN) * (0.5 + 0.5 * big), reachTop = REACH_MIN + (REACH_MAX - REACH_MIN) * (0.5 + 0.5 * big);
  return Array.from({ length: n }, () => ({
    angle: r() * 2 * Math.PI,
    size: GRAIN_MIN + r() * (sizeTop - GRAIN_MIN),
    reach: REACH_MIN + r() * (reachTop - REACH_MIN),
  }));
}

/**
 * A dust at `progress`, for a machine that stood on `box`: how opaque its outline and grains are, and where each of
 * its `grains` is, in tiles, and how big. They leave its middle and slow down as they reach their end, past its edge.
 */
export function dustLook(progress: number, box: FxBox, grains: readonly Grain[]): { alpha: number; grains: { x: number; y: number; size: number }[] } {
  const p = Math.min(1, Math.max(0, progress)), out = 1 - (1 - p) * (1 - p);
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, hw = box.w / 2, hh = box.h / 2;
  return {
    alpha: 1 - p,
    grains: grains.map((g) => {
      const c = Math.cos(g.angle), s = Math.sin(g.angle);
      /* how far its edge is from the middle, that way */
      const edge = Math.min(Math.abs(c) > 1e-9 ? hw / Math.abs(c) : Infinity, Math.abs(s) > 1e-9 ? hh / Math.abs(s) : Infinity);
      const r = out * (edge + g.reach);
      return { x: cx + c * r, y: cy + s * r, size: g.size };
    }),
  };
}
