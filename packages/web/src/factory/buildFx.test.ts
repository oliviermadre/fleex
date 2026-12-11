import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BuildFx, DUST_MS, FILL_MS, GRAIN_COUNT, GRAIN_REACH, MAX_FX, RING_ROOM, WARP_MS, dustLook, warpLook } from './buildFx';
import type { MachineSpec } from './types';

/** A machine of the floor: only what the effects read (its id, its kind, its tiles). */
const m = (id: string, kind = 'station', x = 0, y = 0, w = 2, h = 2) => ({ id, kind, x, y, w, h }) as unknown as MachineSpec;
const kinds = (fx: BuildFx, now: number) => fx.active(now).map((e) => `${e.kind}:${e.id}`);

describe('BuildFx', () => {
  /* the clock is the page's: fake timers drive performance.now() as the draw loop would read it */
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('plays a warp-in from 0 to 1 over 550 ms, then takes it off (CA3)', () => {
    const fx = new BuildFx(), t0 = performance.now();
    fx.observe([], [m('a')], t0, false);
    expect(fx.active(performance.now())[0]).toMatchObject({ kind: 'warp', id: 'a', progress: 0 });
    vi.advanceTimersByTime(FILL_MS);
    expect(fx.active(performance.now())[0]!.progress).toBeCloseTo(FILL_MS / WARP_MS, 5);
    expect(fx.busy(performance.now())).toBe(true);
    vi.advanceTimersByTime(WARP_MS - FILL_MS);
    expect(fx.active(performance.now())).toEqual([]);
    expect(fx.busy(performance.now())).toBe(false);
  });

  it('plays the dust of a machine taken off from 0 to 1 over 250 ms, where it stood, then takes it off (CA4)', () => {
    const fx = new BuildFx(), t0 = performance.now();
    fx.observe([m('a', 'station', 3, 4, 2, 1)], [], t0, false);
    expect(fx.active(t0)[0]).toMatchObject({ kind: 'dust', id: 'a', progress: 0, box: { x: 3, y: 4, w: 2, h: 1 } });
    vi.advanceTimersByTime(DUST_MS / 2);
    expect(fx.active(performance.now())[0]!.progress).toBeCloseTo(0.5, 5);
    vi.advanceTimersByTime(DUST_MS / 2);
    expect(fx.active(performance.now())).toEqual([]);
    expect(fx.busy(performance.now())).toBe(false);
  });

  it('plays nothing on a layout seen for the first time: a floor loaded is not built (CA5)', () => {
    const fx = new BuildFx();
    fx.observe(null, [m('a'), m('b')], 0, false);
    expect(fx.active(0)).toEqual([]);
  });

  it('plays nothing when the ids stay the same: moved, turned, resized is neither built nor demolished (CA9, RG7)', () => {
    const fx = new BuildFx();
    fx.observe([m('a', 'station', 0, 0)], [m('a', 'station', 5, 5, 3, 3)], 0, false);
    expect(fx.busy(0)).toBe(false);
  });

  it('leaves out labels and areas: decor is not a machine; belts are (RG6)', () => {
    const fx = new BuildFx();
    fx.observe([], [m('l', 'label'), m('z', 'area'), m('b', 'belt', 0, 0, 1, 1)], 0, false);
    expect(kinds(fx, 0)).toEqual(['warp:b']);
  });

  it('creates nothing for whoever asked for less motion: the machine just shows or goes (CA10)', () => {
    const fx = new BuildFx();
    fx.observe([], [m('a')], 0, true);
    fx.observe([m('a')], [], 10, true);
    expect(fx.active(10)).toEqual([]);
  });

  it('creates at most 24 effects for one action, in the order of the layout (CA12)', () => {
    const fx = new BuildFx(), many = Array.from({ length: 40 }, (_, i) => m(`m${i}`, 'belt', i, 0, 1, 1));
    fx.observe(many, [], 0, false);
    const on = fx.active(0);
    expect(on).toHaveLength(MAX_FX);
    expect(on.map((e) => e.id)).toEqual(many.slice(0, MAX_FX).map((q) => q.id));
  });

  it('caps each action on its own: a second action is not starved by the first', () => {
    const fx = new BuildFx(), many = Array.from({ length: 30 }, (_, i) => m(`m${i}`, 'belt', i, 0, 1, 1));
    fx.observe([], many, 0, false);
    fx.observe([], [m('x')], 10, false);
    expect(fx.active(10)).toHaveLength(MAX_FX + 1);
  });

  it('stops the warp-in of a machine taken off as it lands, and plays its dust instead (CA14)', () => {
    const fx = new BuildFx();
    fx.observe([], [m('a')], 0, false);
    fx.observe([m('a')], [], 100, false);
    expect(kinds(fx, 100)).toEqual(['dust:a']);
  });

  it('lets a machine put back during its dust play both: the dust ends, the warp-in goes on (RG15)', () => {
    const fx = new BuildFx();
    fx.observe([m('a')], [], 0, false);
    fx.observe([], [m('a')], 100, false);
    expect(kinds(fx, 100).sort()).toEqual(['dust:a', 'warp:a']);
    expect(kinds(fx, DUST_MS)).toEqual(['warp:a']);
  });

  it('plays a warp-in on undo of a removal, a dust on its redo: both are actions of the page (CA15)', () => {
    const fx = new BuildFx(), withA = [m('a')];
    fx.observe([], withA, 0, false);       // put down
    fx.observe(withA, [], 1000, false);    // removed
    fx.observe([], withA, 2000, false);    // undo
    expect(kinds(fx, 2000)).toEqual(['warp:a']);
    fx.observe(withA, [], 3000, false);    // redo
    expect(kinds(fx, 3000)).toEqual(['dust:a']);
  });

  it('forgets every effect on reset: another floor shows nothing of the one left (CA16)', () => {
    const fx = new BuildFx();
    fx.observe([], [m('a')], 0, false);
    fx.reset();
    expect(fx.active(0)).toEqual([]);
    expect(fx.busy(0)).toBe(false);
  });

  it('never plays again an effect that ended while the tab was hidden', () => {
    const fx = new BuildFx();
    fx.observe([], [m('a')], 0, false);
    expect(fx.active(60_000)).toEqual([]);
    expect(fx.active(60_001)).toEqual([]);
  });
});

describe('warpLook (RG8)', () => {
  it('fills the machine from the bottom over 350 ms, in its wire frame, with no ring yet', () => {
    expect(warpLook(0)).toEqual({ fill: 0, ring: null });
    expect(warpLook(FILL_MS / 2 / WARP_MS).fill).toBeCloseTo(0.5, 5);
    expect(warpLook(FILL_MS / 2 / WARP_MS).ring).toBeNull();
  });

  it('then shows it whole, with a ring that closes in from half a tile as it fades', () => {
    const start = warpLook(FILL_MS / WARP_MS), mid = warpLook((FILL_MS + (WARP_MS - FILL_MS) / 2) / WARP_MS), end = warpLook(1);
    expect(start).toEqual({ fill: 1, ring: { room: RING_ROOM, alpha: 1 } });
    expect(mid.ring!.room).toBeCloseTo(RING_ROOM / 2, 5);
    expect(mid.ring!.alpha).toBeCloseTo(0.5, 5);
    expect(end.ring).toEqual({ room: 0, alpha: 0 });
  });
});

describe('dustLook (RG9)', () => {
  const box = { x: 0, y: 0, w: 2, h: 2 };

  it('sends 8 grains from the middle, one every 45°, no chance involved', () => {
    const { grains } = dustLook(0, box);
    expect(grains).toHaveLength(GRAIN_COUNT);
    for (const g of grains) { expect(g.x).toBeCloseTo(1, 5); expect(g.y).toBeCloseTo(1, 5); }
    expect(dustLook(0.5, box)).toEqual(dustLook(0.5, box));
  });

  it('takes them 0.6 tile past the edge as the outline and the grains fade out', () => {
    const end = dustLook(1, box);
    expect(end.alpha).toBe(0);
    /* straight right: from the middle (1) to the edge (2) and 0.6 past it */
    expect(end.grains[0]!.x).toBeCloseTo(2 + GRAIN_REACH, 5);
    expect(end.grains[0]!.y).toBeCloseTo(1, 5);
    /* on the diagonal of a square machine: its corner, then 0.6 further along */
    const d = end.grains[1]!, r = Math.hypot(d.x - 1, d.y - 1);
    expect(r).toBeCloseTo(Math.SQRT2 + GRAIN_REACH, 5);
    expect(dustLook(0.25, box).alpha).toBeCloseTo(0.75, 5);
  });
});
