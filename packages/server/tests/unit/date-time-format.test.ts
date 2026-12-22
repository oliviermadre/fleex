import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { dateTimeFormat } from '../../src/domain/services/date-time-format.js';
import { inClockWindow } from '../../src/factory/conditions.js';
import { dayStart, zoneOf } from '../../src/factory/cost.js';
import { isValidTimezone } from '../../src/domain/services/routine-schedule.js';

afterEach(() => vi.restoreAllMocks());

describe('dateTimeFormat', () => {
  it('hands out the same formatter for the same options, another for others', () => {
    const a = dateTimeFormat('en-US', { timeZone: 'Europe/Paris' });
    expect(dateTimeFormat('en-US', { timeZone: 'Europe/Paris' })).toBe(a);
    expect(dateTimeFormat('en-US', { timeZone: 'Asia/Tokyo' })).not.toBe(a);
    expect(dateTimeFormat('en-GB', { timeZone: 'Europe/Paris' })).not.toBe(a);
  });

  it('throws on an unknown time zone, every time', () => {
    for (let i = 0; i < 2; i++) expect(() => dateTimeFormat('en-US', { timeZone: 'Nowhere/Land' })).toThrow(RangeError);
  });

  it('builds nothing on the paths read several times a second, once warm', () => {
    const now = Date.UTC(2026, 11, 22, 14, 0);
    const read = () => { inClockWindow(['*', '09:00', '18:00', 'Europe/Paris'], now); dayStart(now, zoneOf('Europe/Paris'), 6); isValidTimezone('Europe/Paris'); };
    read();
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    for (let i = 0; i < 20; i++) read();
    expect(built).not.toHaveBeenCalled();
  });

  it('is the only place of the server that builds one', () => {
    const src = resolve(__dirname, '../../src');
    const files = execFileSync('grep', ['-rlE', 'new Intl\\.DateTimeFormat\\(', src, '--include=*.ts'], { encoding: 'utf8' }).trim().split('\n').map((f) => f.slice(src.length + 1));
    expect(files).toEqual(['domain/services/date-time-format.ts']);
  });
});
