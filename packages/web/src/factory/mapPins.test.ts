import { describe, expect, it } from 'vitest';
import { fanAt, fanRadius, pinsOf, unplaced, type PinIn } from './mapPins';

const C = () => ({ x: 10, y: 5 });
const T = (id: string, box: string | null, o: Partial<PinIn> = {}): PinIn => ({ id, box, x: 1, y: 2, alone: false, selected: false, ...o });

describe('pinsOf', () => {
  it('the tickets at rest in one box make one pin at its centre', () => {
    expect(pinsOf([T('a', 'z'), T('b', 'z'), T('c', 'z')], C)).toEqual([{ key: 'box:z', ids: ['a', 'b', 'c'], x: 10, y: 5, box: 'z', fan: null }]);
  });
  it('one ticket in a box is its own pin', () => {
    expect(pinsOf([T('a', 'z')], C)).toEqual([{ key: 'a', ids: ['a'], x: 10, y: 5, box: 'z', fan: null }]);
  });
  it('never grouped: waits for you, found or named, on the move', () => {
    const p = pinsOf([T('a', 'z'), T('b', 'z'), T('y', 'z', { alone: true }), T('m', null)], C);
    expect(p.map((q) => q.ids)).toEqual([['a', 'b'], ['y'], ['m']]);
    expect(p[1]).toMatchObject({ x: 1, y: 2 });
    expect(p[2]).toMatchObject({ x: 1, y: 2, box: null });
  });
  it('the selected tickets of a box fan out round its centre', () => {
    const p = pinsOf([T('a', 'z', { selected: true }), T('b', 'z', { selected: true }), T('c', 'z')], C);
    expect(p.map((q) => [q.key, q.fan])).toEqual([['a', { i: 0, n: 3 }], ['b', { i: 1, n: 3 }], ['c', null]]);
  });
  it('one selected ticket alone in its box sits at the centre, not fanned', () => {
    expect(pinsOf([T('a', 'z', { selected: true })], C)).toEqual([{ key: 'a', ids: ['a'], x: 10, y: 5, box: 'z', fan: null }]);
  });
});

describe('what the map must not lose', () => {
  it('a fanned pin keeps its place when the selection shrinks to it: a double-click lands on it', () => {
    const all = pinsOf([T('a', 'z', { selected: true }), T('b', 'z', { selected: true }), T('c', 'z', { selected: true })], C);
    const one = pinsOf([T('a', 'z'), T('b', 'z', { selected: true }), T('c', 'z')], C);
    expect(one.find((q) => q.key === 'b')!.fan).toEqual(all.find((q) => q.key === 'b')!.fan);
  });
  it('group pins come first, so a ticket that must show is drawn over them and found first', () => {
    const p = pinsOf([T('y', 'z', { alone: true }), T('a', 'z'), T('b', 'z')], C);
    expect(p.map((q) => q.key)).toEqual(['box:z', 'y']);
  });
  it('the tickets a box holds beyond what is drawn are still on the map', () => {
    const ts = [{ ticketId: 'a', machineId: 'z' }, { ticketId: 'b', machineId: 'z' }, { ticketId: 'c', machineId: 'belt' }, { ticketId: 'd', machineId: null }];
    expect(unplaced(ts, new Set(['a']), new Set(['z'])).map((t) => t.ticketId)).toEqual(['b']);
  });
});

describe('fanAt', () => {
  it('spreads n pins on a circle, the first up', () => {
    expect(fanAt(0, 4)).toEqual({ dx: 0, dy: -1 });
    const pts = [0, 1, 2].map((i) => fanAt(i, 3));
    expect(new Set(pts.map((p) => `${p.dx.toFixed(3)},${p.dy.toFixed(3)}`)).size).toBe(3);
  });
});

describe('fanRadius', () => {
  it('ten pins of 26 px spread without touching; a few stay close', () => {
    expect(fanRadius(3, 26)).toBe(30);
    const r = fanRadius(10, 26);
    expect(2 * r * Math.sin(Math.PI / 10)).toBeGreaterThanOrEqual(30);
  });
});
