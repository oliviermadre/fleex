import { describe, expect, it } from 'vitest';
import type { FactoryLayout } from '../types';
import { hallOf, propsIn, wallThings, type Prop } from '../decor';
import type { Person } from '../people';
import { botWorker } from './botPaint';
import { crewPerson } from './crewPaint';
import type { FlatDecorPaint } from './flatDecor';
import type { Palette } from './fleex';
import { modelProps, modelWalls, modelWallThing, modelYard, propBox, propMoves, wallThingBox } from './modelDecor';

/** A canvas that only records the colours it is given and how often it is asked to paint. */
function canvas() {
  const colours: unknown[] = [];
  let painted = 0, saved = 0;
  const ctx = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
    get: (o, k) => (k === 'fill' || k === 'stroke' || k === 'fillRect' ? () => { painted++; } : k === 'save' ? () => { saved++; } : k === 'restore' ? () => { saved--; } : k in o ? o[k as string] : () => {}),
    set: (o, k, v) => { if (k === 'fillStyle' || k === 'strokeStyle') colours.push(v); o[k as string] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, colours, painted: () => painted, open: () => saved };
}
const pal = { floor: '#ffffff', light: true, text: '#18181b', text3: '#71717a', ok: '#22c55e', danger: '#ef4444', amber: '#d97706', accent: '#D77655' } as Palette;
const dark = { ...pal, floor: '#18181b', light: false } as Palette;
const good = (colours: unknown[]) => colours.every((c) => typeof c === 'string' && c.length > 0 && !/NaN|undefined/.test(c));

describe("the station's robot", () => {
  it('is drawn in each of its states, on a light and a dark floor, left of or above the origin too', () => {
    for (const p of [pal, dark]) for (const state of ['work', 'wait', 'sleep', 'call', 'ask'] as const) for (const t of [0, 0.4, 1.7, 33.3]) {
      const { ctx, colours, painted, open } = canvas();
      expect(() => botWorker(ctx, -4.45, -2.4, state, t, p, '#4f8fe0', -4 * 31 - 3)).not.toThrow();
      expect(painted()).toBeGreaterThan(10);
      expect(open()).toBe(0);
      expect(good(colours)).toBe(true);
    }
  });
  it('says where its mark is written when it calls or asks, and nowhere otherwise', () => {
    const at = (state: 'work' | 'wait' | 'sleep' | 'call' | 'ask') => botWorker(canvas().ctx, 10, 6, state, 0.2, pal, '#4f8fe0', 3).mark;
    for (const state of ['call', 'ask'] as const) { const m = at(state)!; expect(m.x).toBeGreaterThan(9); expect(m.x).toBeLessThan(10); expect(m.y).toBeGreaterThan(5); expect(m.y).toBeLessThan(6); }
    for (const state of ['work', 'wait', 'sleep'] as const) expect(at(state)).toBeNull();
  });
  it('is drawn in tubes of light for the neon skin: no shadow, nothing but plain colours, its marks at the same place', () => {
    for (const state of ['work', 'wait', 'sleep', 'call', 'ask'] as const) {
      const { ctx, colours, painted, open } = canvas(), plain = canvas();
      const { mark } = botWorker(ctx, 10, 6, state, 0.4, dark, '#4f8fe0', 3, true);
      expect(painted()).toBeGreaterThan(10);
      expect(open()).toBe(0);
      expect(colours.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))).toBe(true);
      expect(colours).toContain('#0b0a16');
      expect(mark).toEqual(botWorker(plain.ctx, 10, 6, state, 0.4, dark, '#4f8fe0', 3).mark);
      /* tubes are not left on for whoever draws next */
      const after = canvas(); botWorker(after.ctx, 10, 6, state, 0.4, dark, '#4f8fe0', 3);
      expect(after.colours).toEqual(plain.colours);
    }
  });
});

describe('the people of the floor, in Fleex\'s skin', () => {
  const person = (o: Partial<Person>): Person => ({ id: 1, role: 'walker', x: 3, y: 4, dir: 1, path: [], wait: 0, stride: 0, shirt: 2, ...o });
  it('are drawn facing each way, walking or standing, a walker or a reviewer who hurries or waits', () => {
    for (const p of [pal, dark]) for (const dir of [0, 1, 2, 3, -1, 7]) for (const id of [0, 1, 2, -5]) for (const o of [{ stride: 0 }, { stride: 2.3 }, { role: 'reviewer' as const, shirt: 6, stride: 1.4, path: [{ x: 9, y: 9 }] }, { role: 'reviewer' as const, shirt: 6 }]) {
      const { ctx, colours, painted, open } = canvas();
      expect(() => crewPerson(ctx, person({ dir, id, ...o }), p, 12.3)).not.toThrow();
      expect(painted()).toBeGreaterThan(10);
      expect(open()).toBe(0);
      expect(good(colours)).toBe(true);
    }
  });
  it('are drawn in tubes of light for the neon skin, each in the light of their shirt', () => {
    for (const dir of [0, 1, 2, 3]) for (const o of [{ stride: 0 }, { stride: 2.3 }, { role: 'reviewer' as const, shirt: 6 }]) {
      const { ctx, colours, painted, open } = canvas();
      crewPerson(ctx, person({ dir, ...o }), dark, 12.3, true);
      expect(painted()).toBeGreaterThan(10);
      expect(open()).toBe(0);
      expect(colours.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))).toBe(true);
      expect(colours).toContain('#0b0a16');
    }
  });
});

describe('the decor as a model', () => {
  const layout = { machines: [{ id: 'a', kind: 'station', x: 10, y: 10, w: 4, h: 3 }], belts: [] } as unknown as FactoryLayout;
  const floor = { x: -20, y: -20, w: 80, h: 70 }, hall = hallOf(layout, floor, 'built'), built = { x: 10, y: 10, w: 4, h: 3 };
  const paintOn = (p: Palette, z = 40) => { const c = canvas(), said: string[] = []; const paint: FlatDecorPaint = { ctx: c.ctx, pal: p, style: 'fleex', z, view: floor, clock: 3, time: new Date(2026, 0, 1, 10, 10, 20), say: (t) => { said.push(t); } }; return { ...c, said, paint }; };
  const KINDS: Prop['kind'][] = ['plant', 'crates', 'barrel', 'pallet', 'cone', 'cooler', 'shelf'];

  it('paints the yard, the walls and what hangs on them, and writes the sign and the way out', () => {
    for (const p of [pal, dark]) for (const live of [false, true]) {
      const { paint, colours, painted, open, said } = paintOn(p);
      expect(() => { modelYard(paint, hall, floor); modelWalls(paint, hall, built, 'FLEEX FACTORY', '#34d399', live); }).not.toThrow();
      expect(painted()).toBeGreaterThan(30);
      expect(open()).toBe(0);
      expect(good(colours)).toBe(true);
      expect(said).toContain('FLEEX FACTORY');
      expect(said).toContain('EXIT');
    }
  });
  it('paints from far the walls only: nothing is written', () => {
    const { paint, said, painted } = paintOn(pal, 4);
    modelYard(paint, hall, floor); modelWalls(paint, hall, built, 'FLEEX FACTORY', null, false);
    expect(painted()).toBeGreaterThan(4);
    expect(said).toEqual([]);
  });
  it('paints what moves on the wall where it says it does: over the wall, not on the floor', () => {
    const things = wallThings(hall, built).filter((t) => t.kind === 'clock' || t.kind === 'vent');
    expect(things.some((t) => t.kind === 'clock')).toBe(true);
    for (const t of things) {
      const { paint, painted, open } = paintOn(pal), b = wallThingBox(hall, t);
      expect(() => modelWallThing(paint, hall, t, 5.5)).not.toThrow();
      expect(painted()).toBeGreaterThan(3);
      expect(open()).toBe(0);
      expect(b.y + b.h).toBeLessThanOrEqual(hall.y);
      expect(b.x).toBeLessThanOrEqual(t.x);
    }
  });
  it('paints each prop, still or moving, faded or not, and leaves the canvas opaque', () => {
    for (const p of [pal, dark]) for (const t of [null, 0, 7.7]) for (const faded of [false, true]) {
      const { paint, ctx, colours, painted, open } = paintOn(p);
      expect(() => modelProps(paint, KINDS.map((kind, i) => ({ kind, x: i * 2 - 3, y: -2 })), faded, t)).not.toThrow();
      expect(painted()).toBeGreaterThan(40);
      expect(open()).toBe(0);
      expect(ctx.globalAlpha).toBe(1);
      expect(good(colours)).toBe(true);
    }
  });
  it('is drawn in tubes of light for the neon skin: walls, what hangs on them, props and trees', () => {
    const c = canvas(), said: string[] = [];
    const paint: FlatDecorPaint = { ctx: c.ctx, pal: dark, style: 'neon', z: 40, view: floor, clock: 3, time: new Date(2026, 0, 1, 10, 10, 20), say: (t) => { said.push(t); } };
    expect(() => { modelYard(paint, hall, floor); modelWalls(paint, hall, built, 'FLEEX FACTORY', null, false); modelProps(paint, KINDS.map((kind, i) => ({ kind, x: i * 2 - 3, y: -2 })), false, 2.2); for (const t of wallThings(hall, built)) modelWallThing(paint, hall, t, 1); }).not.toThrow();
    expect(c.painted()).toBeGreaterThan(80);
    expect(c.open()).toBe(0);
    expect(good(c.colours)).toBe(true);
    expect(c.colours).toContain('#0b0a16');
    /* no daylight on a floor at night */
    expect(c.colours.some((x) => typeof x === 'string' && x.startsWith('rgba(253,230,138'))).toBe(false);
    expect(said).toContain('FLEEX FACTORY');
  });
  it('lets a plant, a cone and a water cooler move, within a box round their tile', () => {
    expect(KINDS.filter((kind) => propMoves({ kind, x: 0, y: 0 }))).toEqual(['plant', 'cone', 'cooler']);
    const b = propBox({ kind: 'plant', x: 4, y: 7 });
    expect(b.x).toBeLessThanOrEqual(4); expect(b.y).toBeLessThanOrEqual(7); expect(b.x + b.w).toBeGreaterThanOrEqual(5); expect(b.y + b.h).toBeGreaterThanOrEqual(8);
    expect(propsIn(layout, hall, floor, 2).length).toBeGreaterThan(0);
  });
});
