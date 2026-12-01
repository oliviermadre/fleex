/** The padlock of a zone: where it answers the pointer is where it is drawn, and a click turns it. */
import { describe, expect, it } from 'vitest';
import { LOCK_K, lockAnchor, lockAt, lockBox, lockHint, toggledRelease } from './zoneLock';
import type { MachineSpec, ZoneSpec } from './types';

const zone = (release: 'manual' | 'auto', over: Partial<ZoneSpec> = {}): ZoneSpec => ({ id: 'z', kind: 'zone', x: 0, y: 0, w: 4, h: 4, name: 'Zone', status: '', release, ...over });

describe('the padlock of a zone', () => {
  it('covers what is drawn: shut, its shackle and body; open, the shackle raised and the chevrons', () => {
    const shut = lockBox(zone('manual')), open = lockBox(zone('auto'));
    expect(lockAnchor(zone('manual'))).toEqual({ x: 3.48, y: 0.2 });
    expect(shut).toMatchObject({ x: 3.48, w: 11 * LOCK_K });
    expect(open.x).toBeCloseTo(3.14); expect(open.w).toBeCloseTo(24 * LOCK_K);
    /* from the top of the shackle, raised, to the bottom of the body */
    expect(shut.y).toBeCloseTo(0.2 - 2.5 * LOCK_K); expect(shut.y + shut.h).toBeCloseTo(0.2 + 14 * LOCK_K);
  });

  it('answers the pointer on it and a little round it, not elsewhere in the zone', () => {
    const z = zone('manual'), machines: MachineSpec[] = [z];
    expect(lockAt(machines, 3.6, 0.4, 0.05)?.id).toBe('z');
    expect(lockAt(machines, 3.45, 0.4, 0.05)?.id).toBe('z');
    expect(lockAt(machines, 2, 2, 0.05)).toBeNull();
    expect(lockAt([{ id: 's', kind: 'station', x: 0, y: 0, w: 4, h: 4, name: 'S', exec: 'agent', outcomes: ['ok'], cap: 2 } as MachineSpec], 3.6, 0.4, 0.05)).toBeNull();
  });

  it('a click turns it: held becomes let out by itself, and back', () => {
    expect(toggledRelease(zone('manual'))).toBe('auto');
    expect(toggledRelease(zone('auto'))).toBe('manual');
    expect(lockHint(zone('manual'))).toBe('Click: let tickets out by themselves');
    expect(lockHint(zone('auto'))).toBe('Click: hold tickets here until you release them');
  });
});
