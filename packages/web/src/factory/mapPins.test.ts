import { describe, expect, it } from 'vitest';
import { fanAt, pinsOf, type PinIn } from './mapPins';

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
    expect(p.map((q) => [q.key, q.fan])).toEqual([['a', 0], ['b', 1], ['c', null]]);
  });
  it('one selected ticket alone in its box sits at the centre, not fanned', () => {
    expect(pinsOf([T('a', 'z', { selected: true })], C)).toEqual([{ key: 'a', ids: ['a'], x: 10, y: 5, box: 'z', fan: null }]);
  });
});

describe('fanAt', () => {
  it('spreads n pins on a circle, the first up', () => {
    expect(fanAt(0, 4)).toEqual({ dx: 0, dy: -1 });
    const pts = [0, 1, 2].map((i) => fanAt(i, 3));
    expect(new Set(pts.map((p) => `${p.dx.toFixed(3)},${p.dy.toFixed(3)}`)).size).toBe(3);
  });
});
