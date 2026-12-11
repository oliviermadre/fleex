import { describe, it, expect } from 'vitest';
import { isOpen, nextChange, lastGreenSlot, lastRedSlot, nextGreenSlot, slotCron, slotError } from '../../src/factory/zoneHours.js';
import type { ZoneSlot } from '../../src/factory/types.js';

// Monday to Thursday 09:00-19:00, closed on Friday to Sunday.
const office = ['mon', 'tue', 'wed', 'thu'].map(() => '0'.repeat(9) + '1'.repeat(10) + '0'.repeat(5)).concat(['0'.repeat(24), '0'.repeat(24), '0'.repeat(24)]);

describe('zone opening hours', () => {
  it('is open where the grid is green, in the zone’s time zone', () => {
    expect(isOpen(office, 'Europe/Paris', Date.parse('2026-12-10T08:30:00Z'))).toBe(true);  // thu 09:30 Paris
    expect(isOpen(office, 'Europe/Paris', Date.parse('2026-12-10T07:30:00Z'))).toBe(false); // thu 08:30
    expect(isOpen(undefined, 'UTC', 0)).toBe(true);
  });
  it('opens at 9 local on both sides of a clock change', () => {
    expect(isOpen(office, 'Europe/Paris', Date.parse('2027-03-29T07:00:00Z'))).toBe(true);  // mon 09:00 CEST
    expect(isOpen(office, 'Europe/Paris', Date.parse('2026-10-26T08:00:00Z'))).toBe(true);  // mon 09:00 CET
  });
  it('says when the zone changes next, and never for a grid all red', () => {
    expect(nextChange(office, 'UTC', Date.parse('2026-12-10T18:30:00Z'))).toBe(Date.parse('2026-12-10T19:00:00Z'));
    expect(nextChange(office, 'UTC', Date.parse('2026-12-10T20:00:00Z'))).toBe(Date.parse('2026-12-14T09:00:00Z')); // fri closed -> mon
    expect(nextChange(Array(7).fill('0'.repeat(24)), 'UTC', 0)).toBeNull();
    expect(nextChange(undefined, 'UTC', 0)).toBeNull();
  });
});

describe('zone slots against the opening hours', () => {
  it('skips a slot in red and finds the next green one', () => {
    const every2: ZoneSlot[] = [{ kind: 'every', hours: 2 }];
    const thu20 = Date.parse('2026-12-10T20:00:30Z');
    expect(lastGreenSlot(every2, office, 'UTC', thu20)).toBe(Date.parse('2026-12-10T18:00:00Z'));
    expect(lastRedSlot(every2, office, 'UTC', thu20)).toBe(Date.parse('2026-12-10T20:00:00Z'));
    expect(nextGreenSlot(every2, office, 'UTC', thu20)).toBe(Date.parse('2026-12-14T10:00:00Z'));
  });
  it('has no red slot when the latest one was green', () => {
    expect(lastRedSlot([{ kind: 'every', hours: 2 }], office, 'UTC', Date.parse('2026-12-10T18:00:30Z'))).toBeNull();
  });
  it('reads a time on some days', () => {
    const slots: ZoneSlot[] = [{ kind: 'at', time: '18:00', days: ['mon', 'tue', 'wed', 'thu'] }, { kind: 'at', time: '15:00', days: ['wed'] }];
    expect(nextGreenSlot(slots, undefined, 'UTC', Date.parse('2026-12-09T12:00:00Z'))).toBe(Date.parse('2026-12-09T15:00:00Z')); // wed
    expect(nextGreenSlot(slots, undefined, 'UTC', Date.parse('2026-12-11T12:00:00Z'))).toBe(Date.parse('2026-12-14T18:00:00Z')); // fri -> mon
  });
  it('finds nothing without a slot', () => {
    expect(lastGreenSlot(undefined, office, 'UTC', 0)).toBeNull();
    expect(nextGreenSlot([], office, 'UTC', 0)).toBeNull();
  });
});

describe('slot validity', () => {
  it('turns a slot into a cron', () => {
    expect(slotCron({ kind: 'at', time: '18:00', days: ['sun', 'mon'] })).toBe('0 18 * * 0,1');
    expect(slotCron({ kind: 'every', hours: 3 })).toBe('0 */3 * * *');
  });
  it('accepts a good slot and says why a bad one fails', () => {
    expect(slotError({ kind: 'at', time: '18:00' }, 'Europe/Paris')).toBeNull();
    expect(slotError({ kind: 'cron', cron: 'not a cron' }, 'UTC')).toEqual(expect.any(String));
    expect(slotError({ kind: 'at', time: '18:00' }, undefined)).toBe('no time zone');
  });
  it('rejects an unknown time zone readably', () => {
    expect(slotError({ kind: 'at', time: '18:00' }, 'Mars/Olympus')).toMatch(/Mars\/Olympus.*time ?zone/i);
  });
});

describe('boundaries and cost', () => {
  const allRed = Array(7).fill('0'.repeat(24)) as string[];
  it('closes exactly at the end of the last green hour', () => {
    expect(isOpen(office, 'UTC', Date.parse('2026-12-10T18:59:59Z'))).toBe(true);
    expect(isOpen(office, 'UTC', Date.parse('2026-12-10T19:00:00Z'))).toBe(false);
  });
  it('counts a slot at exactly `at` as passed, not as next', () => {
    const slots: ZoneSlot[] = [{ kind: 'at', time: '10:00' }];
    const at = Date.parse('2026-12-10T10:00:00Z');
    expect(lastGreenSlot(slots, undefined, 'UTC', at)).toBe(at);
    expect(nextGreenSlot(slots, undefined, 'UTC', at)).toBe(Date.parse('2026-12-11T10:00:00Z'));
  });
  it('finds no green slot over a grid all red', () => {
    const every2: ZoneSlot[] = [{ kind: 'every', hours: 2 }];
    expect(lastGreenSlot(every2, allRed, 'UTC', Date.parse('2026-12-10T20:00:30Z'))).toBeNull();
    expect(nextGreenSlot(every2, allRed, 'UTC', Date.parse('2026-12-10T20:00:30Z'))).toBeNull();
  });
  it('does not walk the occurrences of a minute cron inside a closed stretch', () => {
    const minute: ZoneSlot[] = [{ kind: 'cron', cron: '* * * * *' }];
    const sat = Date.parse('2026-12-12T12:00:30Z');
    const t0 = performance.now();
    expect(lastGreenSlot(minute, allRed, 'UTC', sat)).toBeNull();
    expect(nextGreenSlot(minute, allRed, 'UTC', sat)).toBeNull();
    expect(lastRedSlot(minute, allRed, 'UTC', sat)).toBe(Date.parse('2026-12-12T12:00:00Z'));
    // over the weekend of the office grid: back to Thursday 18:59, forward to Monday 09:00
    expect(lastGreenSlot(minute, office, 'UTC', sat)).toBe(Date.parse('2026-12-10T18:59:00Z'));
    expect(nextGreenSlot(minute, office, 'UTC', sat)).toBe(Date.parse('2026-12-14T09:00:00Z'));
    expect(performance.now() - t0).toBeLessThan(200);
  });
  it('finds the next green slot across a clock change', () => {
    const nine: ZoneSlot[] = [{ kind: 'at', time: '09:00' }];
    expect(nextGreenSlot(nine, office, 'Europe/Paris', Date.parse('2027-03-26T12:00:00Z'))).toBe(Date.parse('2027-03-29T07:00:00Z')); // mon 09:00 CEST
  });
  it('reads an unknown time zone as open and never throws', () => {
    expect(isOpen(office, 'Mars/Olympus', Date.parse('2026-12-12T12:00:00Z'))).toBe(true);
    expect(nextChange(office, 'Mars/Olympus', 0)).toBeNull();
    expect(nextGreenSlot([{ kind: 'every', hours: 2 }], office, 'Mars/Olympus', 0)).toBeNull();
  });
});
