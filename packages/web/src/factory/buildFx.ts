/**
 * What building shows, as in a construction game: a machine put down warps in (a wire frame, filled from the bottom,
 * then a ring that closes in on it), a machine taken off leaves dust (a dashed outline, grains flying off, faded out).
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
/** The dust's grains: one every 45°, going that many tiles past the machine's edge. */
export const GRAIN_COUNT = 8, GRAIN_REACH = 0.6;

export type FxKind = 'warp' | 'dust';
export interface FxBox { x: number; y: number; w: number; h: number }
export interface ActiveFx {
  kind: FxKind;
  /** The machine's id. */
  id: string;
  /** Its tiles: where it stands, or stood. */
  box: FxBox;
  startedAt: number;
  /** 0 at its start, towards 1 at its end. */
  progress: number;
}

const span = (kind: FxKind): number => (kind === 'warp' ? WARP_MS : DUST_MS);
const boxOf = (m: MachineSpec): FxBox => ({ x: m.x, y: m.y, w: m.w, h: m.h });

export class BuildFx {
  private running: { kind: FxKind; id: string; box: FxBox; startedAt: number }[] = [];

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
      if (room-- > 0) this.running.push({ kind: 'dust', id: m.id, box: boxOf(m), startedAt: now });
    }
    for (const m of after) {
      if (was.has(m.id) || decor(m)) continue;
      this.running = this.running.filter((f) => !(f.kind === 'warp' && f.id === m.id));
      if (room-- > 0) this.running.push({ kind: 'warp', id: m.id, box: boxOf(m), startedAt: now });
    }
  }

  /** Another floor, or the page gone: nothing that runs is kept. */
  reset(): void { this.running = []; }

  /** The effects running at `now`, in the order they started; those over are dropped for good. */
  active(now: number): ActiveFx[] {
    this.running = this.running.filter((f) => now - f.startedAt < span(f.kind));
    return this.running.map((f) => ({ ...f, box: { ...f.box }, progress: Math.max(0, now - f.startedAt) / span(f.kind) }));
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

/**
 * A dust at `progress`, for a machine that stood on `box`: how opaque its outline and grains are, and where the
 * grains are, in tiles. They leave its middle one every 45° and end 0.6 tile past its edge.
 */
export function dustLook(progress: number, box: FxBox): { alpha: number; grains: { x: number; y: number }[] } {
  const p = Math.min(1, Math.max(0, progress)), cx = box.x + box.w / 2, cy = box.y + box.h / 2, hw = box.w / 2, hh = box.h / 2;
  const grains: { x: number; y: number }[] = [];
  for (let i = 0; i < GRAIN_COUNT; i++) {
    const a = (i * 2 * Math.PI) / GRAIN_COUNT, c = Math.cos(a), s = Math.sin(a);
    /* how far its edge is from the middle, that way */
    const edge = Math.min(Math.abs(c) > 1e-9 ? hw / Math.abs(c) : Infinity, Math.abs(s) > 1e-9 ? hh / Math.abs(s) : Infinity);
    const r = p * (edge + GRAIN_REACH);
    grains.push({ x: cx + c * r, y: cy + s * r });
  }
  return { alpha: 1 - p, grains };
}
