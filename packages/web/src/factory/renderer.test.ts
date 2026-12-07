import { afterEach, describe, it, expect, vi } from 'vitest';
import { FactoryView, FLOOR_MARGIN, floorRect } from './renderer';
import { TILT_MAX } from './eye';
import { MAP_Z } from './zoomLevel';
import type { FactoryLayout, MachineSpec } from './types';

const station = (id: string, x: number, y: number): MachineSpec => ({ id, kind: 'station', x, y, w: 5, h: 4, name: id, exec: 'agent', outcomes: ['ok'], cap: 2 });
const layout = (...machines: MachineSpec[]): FactoryLayout => ({ version: 2, w: 0, h: 0, machines });
/** A view of a given size, with no canvas behind it: only where it looks from is asked of it here. */
const view = (w: number, h: number): FactoryView => { const v = new FactoryView({ getContext: () => null, clientWidth: w, clientHeight: h, width: 0, height: 0 } as unknown as HTMLCanvasElement); v.resize(); return v; };
const seen = (v: FactoryView) => { const hw = v.w / 2 / v.cam.z, hh = v.h / 2 / v.cam.z; return { x0: v.cam.x - hw, x1: v.cam.x + hw, y0: v.cam.y - hh, y1: v.cam.y + hh }; };

describe('the floor is the map', () => {
  const built = layout(station('a', 0, 0), station('b', 60, 10));

  it('takes the shape of the view, so that seen whole it fills it', () => {
    const plain = floorRect(built), wide = floorRect(built, 4), tall = floorRect(built, 0.8);
    expect(wide.h).toBe(plain.h);
    expect(wide.w / wide.h).toBeGreaterThanOrEqual(4);
    expect(wide.w / wide.h).toBeLessThan(4 + 1 / wide.h);                   // by less than a tile
    expect(tall.w).toBe(plain.w);
    expect(tall.w / tall.h).toBeLessThanOrEqual(0.8);
    /* it grows around what is built, and its sides stay on whole tiles */
    for (const f of [wide, tall]) {
      expect([f.x, f.y, f.w, f.h].every(Number.isInteger)).toBe(true);
      expect(f.x).toBeLessThanOrEqual(plain.x); expect(f.x + f.w).toBeGreaterThanOrEqual(plain.x + plain.w);
      expect(f.y).toBeLessThanOrEqual(plain.y); expect(f.y + f.h).toBeGreaterThanOrEqual(plain.y + plain.h);
    }
    expect(floorRect(built, NaN)).toEqual(plain);
  });

  it('cannot be zoomed out of: at the farthest the floor covers the view', () => {
    const v = view(1300, 600), F = v.floorOf(built);
    v.cam.z = 0.5;
    v.constrain(built);
    const s = seen(v);
    expect(s.x0).toBeGreaterThanOrEqual(F.x - 1e-9); expect(s.x1).toBeLessThanOrEqual(F.x + F.w + 1e-9);
    expect(s.y0).toBeGreaterThanOrEqual(F.y - 1e-9); expect(s.y1).toBeLessThanOrEqual(F.y + F.h + 1e-9);
    /* and it is the whole floor, to within the tile its sides were rounded to */
    expect(s.x1 - s.x0).toBeGreaterThan(F.w - 1.5);
    /* the wheel stops there too, without drifting */
    const at = { ...v.cam };
    v.zoomAt(100, 100, 0.5);
    v.constrain(built);
    expect(v.cam).toEqual(at);
  });

  it('cannot be left: wherever the view is sent, it stops at the edge of the floor', () => {
    const v = view(1300, 600), F = v.floorOf(built);
    for (const [x, y] of [[-500, -500], [900, 900], [-500, 20], [30, 900]] as const) {
      v.cam.z = 40; v.cam.x = x; v.cam.y = y;
      v.constrain(built);
      const s = seen(v);
      expect(s.x0).toBeGreaterThanOrEqual(F.x - 1e-9); expect(s.x1).toBeLessThanOrEqual(F.x + F.w + 1e-9);
      expect(s.y0).toBeGreaterThanOrEqual(F.y - 1e-9); expect(s.y1).toBeLessThanOrEqual(F.y + F.h + 1e-9);
    }
    /* inside the floor it is left where it is */
    v.cam.z = 40; v.cam.x = 30; v.cam.y = 8;
    v.constrain(built);
    expect([v.cam.x, v.cam.y, v.cam.z]).toEqual([30, 8, 40]);
  });

  it('fits what is built, or the whole floor, without ever showing past it', () => {
    const v = view(1300, 600), F = v.floorOf(built);
    for (const whole of [true, false]) {
      v.fit(built, whole);
      const s = seen(v);
      expect(s.x0).toBeGreaterThanOrEqual(F.x - 1e-9); expect(s.x1).toBeLessThanOrEqual(F.x + F.w + 1e-9);
      expect(s.y0).toBeGreaterThanOrEqual(F.y - 1e-9); expect(s.y1).toBeLessThanOrEqual(F.y + F.h + 1e-9);
    }
    /* an empty floor is a starting floor, and holds the view as well */
    const empty = layout(), w = view(1900, 800);
    w.fit(empty, true);
    expect(seen(w).x1 - seen(w).x0).toBeLessThanOrEqual(w.floorOf(empty).w + 1e-9);
  });
});

describe('the smallest floor', () => {
  const inbound: MachineSpec = { id: 'in', kind: 'zone', x: 148, y: 72, w: 4, h: 6, name: 'Inbound', status: '', release: 'manual', inbound: true };

  it('is 300 tiles wide and 150 high, its Inbound in the middle, so a new factory has room to grow on every side', () => {
    expect(floorRect(layout(inbound))).toEqual({ x: 0, y: 0, w: 300, h: 150 });
    expect(floorRect(layout())).toMatchObject({ w: 300, h: 150 });
    /* what is built past it makes it grow, as before */
    const wide = floorRect(layout(station('a', 0, 0), station('b', 400, 0)));
    expect(wide.w).toBe(405 + 2 * 8);
    expect(wide.h).toBe(150);
  });

  it('is not what a new factory is first seen as: the view frames its Inbound close enough to be read', () => {
    const v = view(1300, 600), l = layout(inbound);
    v.fit(l, false);
    const s = seen(v);
    expect(s.x0).toBeLessThanOrEqual(148); expect(s.x1).toBeGreaterThanOrEqual(152);
    expect(s.y0).toBeLessThanOrEqual(72); expect(s.y1).toBeGreaterThanOrEqual(78);
    expect(s.x1 - s.x0).toBeLessThan(60);                                            // not the 300 tiles of the floor
    /* the whole floor is still there to be built on */
    v.fit(l, true);
    expect(seen(v).x1 - seen(v).x0).toBeGreaterThanOrEqual(299);
  });
});

describe('what the minimap frames', () => {
  /* #837: the minimap is the map, not the view. Out of build mode the layout does not move, so neither may the map:
     only the view's rectangle goes about on it, and leaves it when the view is zoomed far out. */
  const quiet = { id: 'quiet', ground: () => {}, pieces: () => {}, top: () => {}, minimap: () => {} };
  const mini = { getContext: () => ({}), clientWidth: 220, clientHeight: 140, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  const st = (l: FactoryLayout) => ({ layout: l, tickets: [], arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null });
  /** Where two corners of the minimap fall on the floor: the map's frame, as the console reads it back on a click. */
  const frameAt = (v: FactoryView, l: FactoryLayout, cam: { x: number; y: number; z: number }) => {
    Object.assign(v.cam, cam); v.constrain(l); v.minimap(mini, st(l));
    return [v.miniToWorld(0, 0), v.miniToWorld(220, 140)];
  };
  const framed = () => { const v = new FactoryView({ getContext: () => null, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement, quiet); v.resize(); return v; };

  it('does not move when the view zooms or pans over a layout that does not change', () => {
    const l = layout(station('a', 10, 4), station('b', 30, 12)), v = framed();
    const first = frameAt(v, l, { x: 22, y: 10, z: 40 });
    for (const cam of [{ x: 22, y: 10, z: 20 }, { x: 22, y: 10, z: 8 }, { x: 22, y: 10, z: 4 }, { x: 0, y: 0, z: 20 }, { x: 60, y: 30, z: 12 }])
      expect(frameAt(v, l, cam)).toEqual(first);
  });

  it('holds still under the cursor while the view is dragged by it', () => {
    const l = layout(station('a', 10, 4), station('b', 30, 12)), v = framed();
    Object.assign(v.cam, { x: 22, y: 10, z: 8 }); v.constrain(l); v.minimap(mini, st(l));
    const p = v.miniToWorld(40, 70)!;
    Object.assign(v.cam, { x: p.x, y: p.y }); v.constrain(l); v.minimap(mini, st(l));
    expect(v.miniToWorld(40, 70)).toEqual(p);
  });

  it('follows the map when the layout grows, as it does in build mode', () => {
    const v = framed(), cam = { x: 22, y: 10, z: 12 };
    const small = frameAt(v, layout(station('a', 10, 4), station('b', 30, 12)), cam);
    const grown = frameAt(v, layout(station('a', 10, 4), station('b', 30, 12), station('c', 90, 40)), cam);
    expect(grown[1]!.x - grown[0]!.x).toBeGreaterThan(small[1]!.x - small[0]!.x);
  });

  it('frames all that is built with its margin round it', () => {
    const l = layout(station('a', 10, 4), station('b', 30, 12)), [tl, br] = frameAt(framed(), l, { x: 22, y: 10, z: 20 });
    expect(tl!.x).toBeLessThanOrEqual(10 - FLOOR_MARGIN); expect(tl!.y).toBeLessThanOrEqual(4 - FLOOR_MARGIN);
    expect(br!.x).toBeGreaterThanOrEqual(35 + FLOOR_MARGIN); expect(br!.y).toBeGreaterThanOrEqual(16 + FLOOR_MARGIN);
  });
});

describe('the model under a station', () => {
  afterEach(() => vi.restoreAllMocks());
  /** A canvas that does nothing but remember what was written on it. */
  const drawn = () => {
    const texts: string[] = [];
    const noop = () => {};
    const ctx: Record<string | symbol, unknown> = new Proxy({}, {
      get: (_t, k) => k === 'fillText' ? (s: string) => texts.push(s) : k === 'measureText' ? (s: string) => ({ width: s.length * 6 })
        : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: noop })
        : k === 'getLineDash' ? () => [] : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : noop,
      set: () => true,
    });
    /* the floor is painted once on a canvas of its own, made by the view */
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    const v = new FactoryView({ getContext: () => ctx, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement);
    return { v, texts };
  };
  const st = (l: FactoryLayout, modelOf?: (m: Extract<MachineSpec, { kind: 'station' }>) => string | null) => ({
    layout: l, tickets: [], arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null, modelOf,
  });

  it('is written, without its claude- prefix, under what runs a model, and nowhere else', () => {
    const l = layout(station('a', 148, 72), { ...station('s', 156, 72), exec: 'skill', ref: 'x' } as MachineSpec);
    const { v, texts } = drawn();
    v.fit(l, false);
    v.draw(st(l, (m) => (m.exec === 'agent' ? 'claude-opus-4-8' : null)), 0);
    expect(texts.filter((t) => t === 'opus-4-8')).toHaveLength(1);
  });

  it('is not written when the model is not known yet', () => {
    const l = layout(station('a', 148, 72));
    const { v, texts } = drawn();
    v.fit(l, false);
    v.draw(st(l, () => null), 0);
    expect(texts.some((t) => t.includes('opus') || t.includes('inherit'))).toBe(false);
  });
});

describe('a skin whose zoom goes by steps', () => {
  const built = layout(station('a', 0, 0), station('b', 60, 10));
  const stepped = { id: 'stepped', steps: [4, 8, 16, 32, 48, 64, 80], ground: () => {}, pieces: () => {}, top: () => {}, minimap: () => {} };
  const stepView = (w: number, h: number): FactoryView => { const v = new FactoryView({ getContext: () => null, clientWidth: w, clientHeight: h, width: 0, height: 0 } as unknown as HTMLCanvasElement, stepped); v.resize(); v.constrain(built); return v; };
  /** The draw loop's frames, as far as the zoom is concerned. */
  const frames = (v: FactoryView, n: number) => { for (let i = 0; i < n; i++) { v.glide(1 / 60); v.constrain(built); } };

  it('goes to the next step, gliding, and rests exactly on it', () => {
    const v = stepView(1300, 600);
    v.cam.z = 32; v.cam.x = 30; v.cam.y = 8;
    v.zoomAt(650, 300, 1.1);
    frames(v, 3);
    expect(v.cam.z).toBeGreaterThan(32); expect(v.cam.z).toBeLessThan(48);   // on its way
    expect(v.resting).toBe(false);
    frames(v, 60);
    expect(v.cam.z).toBe(48);
    expect(v.resting).toBe(true);
  });

  it('takes a notch of the wheel for a step, not each of its small moves', () => {
    const v = stepView(1300, 600);
    v.cam.z = 32;
    v.wheel(650, 300, -10); v.wheel(650, 300, -10);
    frames(v, 60);
    expect(v.cam.z).toBe(32);
    v.wheel(650, 300, -10); v.wheel(650, 300, -15);
    frames(v, 60);
    expect(v.cam.z).toBe(48);
    v.wheel(650, 300, 3, false, true);                                          // a line-mode wheel: one line is a notch
    frames(v, 60);
    expect(v.cam.z).toBe(32);
  });

  it('never stops between two: what puts it elsewhere glides to the nearest step', () => {
    const v = stepView(1300, 600);
    v.cam.z = 22;                                                                // a jump to a ticket does this
    frames(v, 60);
    expect(v.cam.z).toBe(16);
  });

  it('frames what is built on the closest step that still shows it all', () => {
    const v = stepView(1300, 600);
    v.fit(built, false);
    expect([4, 8, 16, 32, 48, 64, 80]).toContain(v.cam.z);
    expect(v.resting).toBe(true);
  });

  it('takes two fingers spreading for a step once they have spread enough, not at each of their moves', () => {
    const v = stepView(1300, 600);
    v.cam.z = 32;
    v.pinch(650, 300, 1.1); v.pinch(650, 300, 1.1);
    frames(v, 60);
    expect(v.cam.z).toBe(32);
    v.pinch(650, 300, 1.1);                                                     // 1.1 three times: past the step
    frames(v, 60);
    expect(v.cam.z).toBe(48);
    v.pinch(650, 300, 0.7);
    frames(v, 60);
    expect(v.cam.z).toBe(32);
  });

  it('follows two fingers exactly for a skin without steps, round the point between them', () => {
    const v = view(1300, 600);
    v.constrain(built); v.cam.z = 20;
    const before = v.toWorld(400, 200);
    v.pinch(400, 200, 1.5);
    expect(v.cam.z).toBeCloseTo(30);
    const after = v.toWorld(400, 200);
    expect(after.x).toBeCloseTo(before.x); expect(after.y).toBeCloseTo(before.y);
    v.pinch(400, 200, NaN); v.pinch(400, 200, 0);                                // two fingers on the same spot
    expect(v.cam.z).toBeCloseTo(30);
  });

  it('leaves the zoom free for a skin without steps', () => {
    const v = view(1300, 600);
    v.constrain(built); v.cam.z = 22;
    v.zoomAt(650, 300, 1.1);
    v.glide(1 / 60);
    expect(v.cam.z).toBeCloseTo(24.2);
    expect(v.resting).toBe(true);
  });
});

describe('the level of a skin seen through a camera', () => {
  const eyed = { id: 'eyed', eye: { heightOf: () => 0 }, ground: () => {}, pieces: () => {}, top: () => {}, minimap: () => {} };
  const eyeView = () => { const v = new FactoryView({ getContext: () => null, clientWidth: 800, clientHeight: 600, width: 0, height: 0 } as unknown as HTMLCanvasElement, eyed); v.resize(); return v; };

  it('zoomed out to the map, the camera looks straight down, and turns back as it was when zoomed in', () => {
    const v = eyeView(); Object.assign(v.cam, { x: 10, y: 10, z: 60, yaw: 0.5, tilt: 0.7 });
    v.settle(false); v.cam.z = MAP_Z * 0.5; v.settle(false);
    expect(v.level).toBe('map'); expect(v.cam.yaw).toBe(0); expect(v.cam.tilt).toBe(TILT_MAX);
    v.orbit(0.3, -0.2); v.straighten(); expect(v.cam.yaw).toBe(0); expect(v.cam.tilt).toBe(TILT_MAX);
    v.cam.z = 60; v.settle(false);
    expect(v.level).toBe('close'); expect(v.cam.yaw).toBe(0.5); expect(v.cam.tilt).toBe(0.7);
  });
  it('entering build mode at map zoom gives the camera back', () => {
    const v = eyeView(); Object.assign(v.cam, { x: 10, y: 10, z: MAP_Z * 0.5, yaw: 0.5, tilt: 0.7 });
    v.settle(false); v.settle(true);
    expect(v.level).toBe('close'); expect(v.cam.yaw).toBe(0.5); expect(v.cam.tilt).toBe(0.7);
  });
  it('a flat skin has no level and leaves the camera alone', () => {
    const v = view(800, 600); v.cam.z = MAP_Z * 0.5; v.cam.yaw = 0.4; v.settle(false);
    expect(v.level).toBeNull(); expect(v.cam.yaw).toBe(0.4);
  });

  const pinned = (pinAt: (sx: number, sy: number) => { ids: string[]; key: string; fanned?: boolean } | null) => {
    const skin = { ...eyed, eye: { heightOf: () => 0, pinAt } };
    const v = new FactoryView({ getContext: () => null, clientWidth: 800, clientHeight: 600, width: 0, height: 0 } as unknown as HTMLCanvasElement, skin); v.resize(); return v;
  };
  const st = (edit = false) => ({ layout: layout(), tickets: [], arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit, ghost: null, drag: null }) as unknown as Parameters<FactoryView['pick']>[2];
  it('at the map a pin of several answers the pointer as a group', () => {
    const v = pinned(() => ({ ids: ['a', 'b'], key: 'box:z' })); v.cam.z = MAP_Z * 0.5; v.settle(false);
    expect(v.pick(100, 100, st(), true)).toEqual({ ticketId: 'a', group: ['a', 'b'], pin: 'box:z' });
  });
  it('a pin of one is that ticket', () => {
    const v = pinned(() => ({ ids: ['a'], key: 'a' })); v.cam.z = MAP_Z * 0.5; v.settle(false);
    expect(v.pick(100, 100, st(), true)).toEqual({ ticketId: 'a' });
  });
  it('in build mode pins are not asked', () => {
    const v = pinned(() => ({ ids: ['a'], key: 'a' })); v.cam.z = MAP_Z * 0.5; v.settle(true);
    expect(v.pick(100, 100, st(true), false)).toBeNull();
  });
  it('at the map a click off the pins does not take a hidden crate', () => {
    const skin = { ...eyed, eye: { heightOf: () => 0, pinAt: () => null, seat: () => ({ x: 10, y: 10, h: 0.2, box: { r: 0.5, d: 0.4 } }) } };
    const v = new FactoryView({ getContext: () => null, clientWidth: 800, clientHeight: 600, width: 0, height: 0 } as unknown as HTMLCanvasElement, skin); v.resize();
    Object.assign(v.cam, { x: 10, y: 10, z: MAP_Z * 0.5 }); v.settle(false);
    const s0 = { ...(st() as object), tickets: [{ ticketId: 'a', machineId: null, info: null }] } as unknown as Parameters<FactoryView['pick']>[2];
    expect(v.pick(400, 300, s0, true)).toBeNull();
  });
  it('a fast arm behind the camera is not painted (its ring would be stroked over the whole screen)', () => {
    const v = eyeView(); Object.assign(v.cam, { x: 21, y: 12, z: 60, yaw: 0.5, tilt: 0.6 });
    const B = v.basis(), len = Math.hypot(B.fx, B.fy);
    /* on the floor, along the line of sight, at that depth from the camera (just in front of it, or behind it) */
    const at = (depth: number) => { const t = (depth + B.eh * B.fh) / len; return { x: B.ex + (B.fx / len) * t, y: B.ey + (B.fy / len) * t }; };
    for (const depth of [0.01, -1]) {
      const widths: number[] = [];
      const ctx = { save() {}, restore() {}, setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, stroke() { widths.push(this.lineWidth); }, lineWidth: 1, globalAlpha: 1, strokeStyle: '', lineCap: '' };
      const p = at(depth), arm = { m: { id: 'f' + depth, fast: true }, bx: p.x, by: p.y, hx: p.x, hy: p.y };
      (v as unknown as { fastArmsSeen: (a: unknown[], c: unknown) => void }).fastArmsSeen([arm], ctx);
      expect(widths.every((w) => w < 50)).toBe(true);
    }
  });
  it('a fanned pin answers as itself alone, so it is dragged alone', () => {
    const v = pinned(() => ({ ids: ['a'], key: 'a', fanned: true })); v.cam.z = MAP_Z * 0.5; v.settle(false);
    expect(v.pick(100, 100, st(), true)).toEqual({ ticketId: 'a', fanned: true });
  });
});
