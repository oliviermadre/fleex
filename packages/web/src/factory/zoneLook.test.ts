/** What a zone shows, by its size (the canvas "Piste A, par taille"): one test a rung of its ladder, for its three zones. */
import { describe, expect, it } from 'vitest';
import { ruleText, slotText, zoneClock, zoneLook, type ZoneLook } from './zoneLook';
import type { ZoneSpec } from './types';

type Rules = Pick<ZoneSpec, 'release' | 'status' | 'needsYou' | 'onRelease' | 'batch' | 'hours'>;
const week = (days: number, from: number, to: number): string[] => Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d < days && h >= from && h < to ? '1' : '0')).join(''));

/* the board's three zones: a release train with everything on, one at a time and closed, and one held by hand */
const TRAIN: Rules = {
  release: 'batch', status: 'todo', needsYou: true, onRelease: { persona: 'release-notes', prompt: 'Write the notes' },
  batch: { size: 10, slots: [{ kind: 'at', time: '18:00', days: ['mon', 'tue', 'wed', 'thu'] }, { kind: 'at', time: '15:00', days: ['wed'] }] },
  hours: week(4, 9, 19),
};
const CLOSED: Rules = { release: 'auto', status: 'todo', hours: week(5, 8, 22) };
const PARKED: Rules = { release: 'manual', status: 'reviewing', needsYou: true };
const ZONES = { train: TRAIN, closed: CLOSED, parked: PARKED };
const SIZES = [[6, 4], [5, 3], [4, 3], [3, 2], [2, 2]] as const;

/** One field of the look, for each zone at each size of the board: `{ train: { '6x4': …, … }, … }`. */
function ladder<K extends keyof ZoneLook>(key: K): Record<string, Record<string, ZoneLook[K]>> {
  return Object.fromEntries(Object.entries(ZONES).map(([name, z]) => [name, Object.fromEntries(SIZES.map(([w, h]) => [`${w}x${h}`, zoneLook(w, h, z)[key]]))]));
}
const same = <T>(v: Record<string, T>): Record<string, Record<string, T>> => ({ train: v, closed: v, parked: v });

describe('what a zone shows, by its size', () => {
  it('shows its agent and its needs you from 4 tiles wide, whether set or not', () => {
    const on = { agent: true, needs: true }, off = { agent: false, needs: false };
    expect(ladder('marks')).toEqual(same({ '6x4': on, '5x3': on, '4x3': on, '3x2': off, '2x2': off }));
  });

  it('writes a second line from 3 tiles high: whole from 5 wide, a dot and the status under it', () => {
    expect(ladder('line2')).toEqual(same({ '6x4': 'full', '5x3': 'full', '4x3': 'compact', '3x2': null, '2x2': null }));
  });

  it('puts the status it sets as a dot before its name when it is too low for a second line', () => {
    expect(ladder('statusDot')).toEqual(same({ '6x4': false, '5x3': false, '4x3': false, '3x2': true, '2x2': true }));
    expect(zoneLook(3, 2, { ...CLOSED, status: '' }).statusDot).toBe(false);
  });

  it('writes the rule of its lot on the second line: whole from 5 wide, short under it', () => {
    expect(ladder('rule')).toEqual({
      train: { '6x4': 'full', '5x3': 'full', '4x3': 'short', '3x2': null, '2x2': null },
      closed: { '6x4': null, '5x3': null, '4x3': null, '3x2': null, '2x2': null },
      parked: { '6x4': null, '5x3': null, '4x3': null, '3x2': null, '2x2': null },
    });
  });

  it('draws its week as a grid from 4 by 3, compact where its next departure takes the room, else as a dot; none when held by hand', () => {
    expect(ladder('week')).toEqual({
      train: { '6x4': 'grid', '5x3': 'gridCompact', '4x3': 'gridCompact', '3x2': 'dot', '2x2': 'dot' },
      closed: { '6x4': 'grid', '5x3': 'grid', '4x3': 'gridCompact', '3x2': 'dot', '2x2': 'dot' },
      parked: { '6x4': null, '5x3': null, '4x3': null, '3x2': null, '2x2': null },
    });
    expect(zoneLook(6, 4, { ...CLOSED, hours: undefined }).week).toBeNull();
    expect(zoneLook(6, 4, { ...CLOSED, release: 'manual' }).week).toBeNull();
  });

  it('writes the state of its week over the grid only where the grid is whole', () => {
    expect(ladder('weekCaption')).toEqual({
      train: { '6x4': true, '5x3': false, '4x3': false, '3x2': false, '2x2': false },
      closed: { '6x4': true, '5x3': true, '4x3': false, '3x2': false, '2x2': false },
      parked: { '6x4': false, '5x3': false, '4x3': false, '3x2': false, '2x2': false },
    });
  });

  it('writes open or closed in a word over a compact week, unless it is a lot on slots: its departure comes first', () => {
    expect(ladder('weekWord')).toEqual({
      train: { '6x4': false, '5x3': false, '4x3': false, '3x2': false, '2x2': false },
      closed: { '6x4': false, '5x3': false, '4x3': true, '3x2': false, '2x2': false },
      parked: { '6x4': false, '5x3': false, '4x3': false, '3x2': false, '2x2': false },
    });
  });

  it('says its next departure, for a lot on slots, from 5 by 3', () => {
    expect(ladder('departure')).toEqual({
      train: { '6x4': true, '5x3': true, '4x3': false, '3x2': false, '2x2': false },
      closed: { '6x4': false, '5x3': false, '4x3': false, '3x2': false, '2x2': false },
      parked: { '6x4': false, '5x3': false, '4x3': false, '3x2': false, '2x2': false },
    });
    expect(zoneLook(6, 4, { ...TRAIN, batch: { size: 10 } }).departure).toBe(false);
  });

  it('lays its stock under the second line, lower when the rule takes two lines', () => {
    expect(ladder('stockTop')).toEqual({
      train: { '6x4': 1.6, '5x3': 1.6, '4x3': 1.45, '3x2': 0.95, '2x2': 0.95 },
      closed: { '6x4': 1.45, '5x3': 1.45, '4x3': 1.45, '3x2': 0.95, '2x2': 0.95 },
      parked: { '6x4': 1.45, '5x3': 1.45, '4x3': 1.45, '3x2': 0.95, '2x2': 0.95 },
    });
    /* a threshold alone is one line */
    expect(zoneLook(6, 4, { ...TRAIN, batch: { size: 10 } }).stockTop).toBe(1.45);
  });
});

describe('the rule of a lot, in words', () => {
  const slots = TRAIN.batch!.slots!;
  it('a threshold, or its slots', () => {
    expect(ruleText({ size: 10, slots }, false)).toEqual({ head: 'LOT ≥ 10', slots: 'OR 18:00 MON–THU · WED 15:00' });
    expect(ruleText({ size: 10 }, false)).toEqual({ head: 'LOT ≥ 10', slots: null });
  });
  it('slots alone', () => {
    expect(ruleText({ slots }, false)).toEqual({ head: 'LOT ON SLOTS', slots: '18:00 MON–THU · WED 15:00' });
  });
  it('short', () => {
    expect(ruleText({ size: 10, slots }, true)).toEqual({ head: '≥10 +2 SLOTS', slots: null });
    expect(ruleText({ size: 10, slots: [slots[0]!] }, true)).toEqual({ head: '≥10 +1 SLOT', slots: null });
    expect(ruleText({ size: 10 }, true)).toEqual({ head: '≥10', slots: null });
    expect(ruleText({ slots }, true)).toEqual({ head: '2 SLOTS', slots: null });
  });
  it('each kind of slot', () => {
    expect(slotText({ kind: 'at', time: '09:30' })).toBe('09:30');
    expect(slotText({ kind: 'at', time: '09:30', days: ['mon', 'fri'] })).toBe('09:30 MON, FRI');
    expect(slotText({ kind: 'every', hours: 2 })).toBe('EVERY 2 H');
    expect(slotText({ kind: 'cron', cron: '0 18 * * 1-4' })).toBe('CRON 0 18 * * 1-4');
  });
});

describe('a zone\'s clock', () => {
  it('reads the day (Monday first) and the hour in its time zone', () => {
    /* Thursday 2026-12-10, 16:30 UTC: 17:30 in Paris */
    const at = Date.parse('2026-12-10T16:30:00Z');
    expect(zoneClock(at, 'Europe/Paris')).toEqual({ day: 3, hour: 17.5, text: 'THU 17:30', hm: '17:30' });
    expect(zoneClock(at, undefined)).toMatchObject({ day: 3, hour: 16.5 });
    /* a zone it cannot read is UTC */
    expect(zoneClock(at, 'Not/AZone')).toMatchObject({ day: 3, hour: 16.5 });
    /* Sunday is the last day */
    expect(zoneClock(Date.parse('2026-12-13T12:00:00Z'), 'UTC').day).toBe(6);
  });
});
