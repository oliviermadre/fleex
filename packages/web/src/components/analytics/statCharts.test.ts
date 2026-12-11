import { describe, it, expect } from 'vitest';
import { bucketLabel } from './statCharts';

describe('bucketLabel', () => {
  it('writes a day in full, year first', () => {
    expect(bucketLabel('2026-12-08', 'day')).toBe('2026-12-08');
  });

  it('writes a week as the days it covers, Monday to Sunday, with its ISO week', () => {
    expect(bucketLabel('2026-12-07', 'week')).toBe('2026-12-07 to 2026-12-13 FW50');
    // the first days of January still belong to the last week of the year before
    expect(bucketLabel('2026-12-28', 'week')).toBe('2026-12-28 to 2027-01-03 FW53');
  });

  it('a range that starts mid-week opens on a shorter week, up to its Sunday', () => {
    expect(bucketLabel('2026-12-05', 'week')).toBe('2026-12-05 to 2026-12-06 FW49');
    expect(bucketLabel('2026-12-06', 'week')).toBe('2026-12-06 to 2026-12-06 FW49');
  });

  it('cuts the last week at the end of the range', () => {
    expect(bucketLabel('2026-12-07', 'week', '2026-12-09T22:59:59.999Z')).toBe('2026-12-07 to 2026-12-09 FW50');
    expect(bucketLabel('2026-11-30', 'week', '2026-12-09T22:59:59.999Z')).toBe('2026-11-30 to 2026-12-06 FW49');
  });

  it('writes a month as year-month', () => {
    expect(bucketLabel('2026-12', 'month')).toBe('2026-12');
  });
});
