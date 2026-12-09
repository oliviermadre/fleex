/** Mirrors `packages/server/tests/unit/factory-arm-letters.test.ts`: the page letters the arms as the server does. */
import { describe, it, expect } from 'vitest';
import { armLabel, resolveArm, zoneArmLetters, zoneExits } from './armLetters';
import type { ArmSpec, Dir, MachineSpec } from './types';

const arm = (id: string, x: number, y: number, dir: Dir, name?: string): ArmSpec => ({ id, kind: 'arm', x, y, w: 1, h: 1, dir, ...(name !== undefined ? { name } : {}) });
const zone = { x: 1, y: 1, w: 3, h: 2 };

describe('zone arm letters', () => {
  it('letters the arms that take out of the zone clockwise, from the top, and leaves the others out', () => {
    const arms = [arm('left', 0, 2, 2), arm('bottom', 1, 3, 1), arm('stray', 9, 9, 0), arm('right', 4, 1, 0), arm('top', 2, 0, 3)];
    expect(Object.fromEntries(zoneArmLetters(zone, arms))).toEqual({ top: 'A', right: 'B', bottom: 'C', left: 'D' });
  });

  it('down the right side top first, along the bottom right first', () => {
    expect(Object.fromEntries(zoneArmLetters(zone, [arm('r2', 4, 2, 0), arm('r1', 4, 1, 0)]))).toEqual({ r1: 'A', r2: 'B' });
    expect(Object.fromEntries(zoneArmLetters(zone, [arm('b1', 1, 3, 1), arm('b3', 3, 3, 1)]))).toEqual({ b3: 'A', b1: 'B' });
  });

  it('an arm next to the zone that points into it is not one of its exits', () => {
    expect(zoneArmLetters(zone, [arm('in', 4, 1, 2)]).size).toBe(0);
  });

  it('past Z, numbers', () => {
    const many = Array.from({ length: 28 }, (_, i) => arm(`t${i}`, i, 0, 3));
    const letters = zoneArmLetters({ x: 0, y: 1, w: 28, h: 1 }, many);
    expect(letters.get('t25')).toBe('Z');
    expect(letters.get('t26')).toBe('27');
  });
});

describe('arm label', () => {
  it('its name when it has one, else its letter, or nothing', () => {
    expect(armLabel(arm('a', 0, 0, 0, 'Splitter'), 'A')).toBe('Splitter');
    expect(armLabel(arm('a', 0, 0, 0), 'B')).toBe('B');
    expect(armLabel(arm('a', 0, 0, 0, 'Splitter'))).toBe('Splitter');
    expect(armLabel(arm('a', 0, 0, 0))).toBe('');
  });
});

describe('resolve arm', () => {
  const arms = [arm('top', 2, 0, 3), arm('right', 4, 1, 0), arm('stray', 9, 9, 0)];
  it('takes an id or a letter, any case, of an arm out of this zone only', () => {
    expect(resolveArm(zone, arms, 'b')).toBe('right');
    expect(resolveArm(zone, arms, 'B')).toBe('right');
    expect(resolveArm(zone, arms, 'right')).toBe('right');
    expect(resolveArm(zone, arms, 'stray')).toBeNull();
    expect(resolveArm(zone, [...arms, arm('named', 1, 3, 1, 'Go to Split')], ' go to split ')).toBe('named');
    expect(resolveArm(zone, arms, 'Z')).toBeNull();
  });
});

describe('zone exits (the page only)', () => {
  it('the arms out of a zone in letter order, each with how it is called and the machine it drops on', () => {
    const machines = [
      { id: 'z', kind: 'zone', x: 1, y: 1, w: 3, h: 2, name: 'Stock', release: 'manual' },
      arm('u', 1, 3, 1), arm('r', 4, 1, 0, 'Ship'),
      { id: 's', kind: 'station', x: 5, y: 0, w: 5, h: 4, name: 'Splitter', exec: 'split', outcomes: ['ok'], cap: 2 },
    ] as MachineSpec[];
    expect(zoneExits(machines, 'z')).toEqual([{ id: 'r', letter: 'A', label: 'Ship', to: 'Splitter' }, { id: 'u', letter: 'B', label: 'B', to: 'the next tile' }]);
    expect(zoneExits(machines, 's')).toEqual([]);
  });
});
