/**
 * A trend chip says whether the floor did better than the period before. Its colour follows the figure's good sense
 * (more shipped is good, more cost is bad), never the arrow alone: a red ▼ on Shipped and a green ▼ on Cost.
 */
import { describe, it, expect } from 'vitest';
import { money, span } from './format';
import { trend, trendChip } from './trend';

describe('trend', () => {
  it('a rise is good where more is better, bad where less is better, grey where neither is', () => {
    expect(trend(118, 100, 'up')).toEqual({ text: '▲ 18%', tone: 'good' });
    expect(trend(118, 100, 'down')).toEqual({ text: '▲ 18%', tone: 'bad' });
    expect(trend(80, 100, 'down')).toEqual({ text: '▼ 20%', tone: 'good' });
    expect(trend(80, 100, 'up')).toEqual({ text: '▼ 20%', tone: 'bad' });
    expect(trend(118, 100, 'neutral')).toEqual({ text: '▲ 18%', tone: 'neutral' });
  });

  it('with nothing before, gives the gap itself, written as the tile writes it: a percentage of nothing means nothing', () => {
    expect(trend(3, 0, 'up')).toEqual({ text: '▲ 3', tone: 'good' });
    expect(trend(4.2, 0, 'down', money)).toEqual({ text: '▲ $4.20', tone: 'bad' });
    expect(trend(2 * 3_600_000 + 5 * 60_000, 0, 'down', span).text).toBe('▲ 2h 05m');
  });

  it('has nothing to compare when neither period has a figure, or one of them has none (nothing shipped: no lead time)', () => {
    expect(trend(0, 0, 'up')).toEqual({ text: '–', tone: 'none' });
    expect(trend(null, null, 'down')).toEqual({ text: '–', tone: 'none' });
    expect(trend(null, 3_600_000, 'down')).toEqual({ text: '–', tone: 'none' });
    expect(trend(3_600_000, null, 'down')).toEqual({ text: '–', tone: 'none' });
  });

  it('says = when it did not move, or by less than half a percent: no noise', () => {
    expect(trend(100, 100, 'up')).toEqual({ text: '=', tone: 'neutral' });
    expect(trend(100.2, 100, 'up')).toEqual({ text: '=', tone: 'neutral' });
  });

  it('caps a huge rise so the tile keeps its width', () => {
    expect(trend(5000, 1, 'up').text).toBe('▲ >999%');
  });
});

describe('trendChip', () => {
  it('shows the figure before in its tooltip, and says the arrow in words for a screen reader', () => {
    expect(trendChip(42.6, 36.1, 'down', 7, money)).toEqual({ text: '▲ 18%', tone: 'bad', title: 'Previous 7 days: $36.10', label: 'Up 18% vs previous 7 days ($36.10)' });
    expect(trendChip(5, 5, 'up', 1).title).toBe('Previous 24 hours: 5');
    expect(trendChip(null, null, 'down', 30, span)).toMatchObject({ text: '–', title: 'Previous 30 days: –', label: 'Nothing to compare with vs previous 30 days (–)' });
  });
});
