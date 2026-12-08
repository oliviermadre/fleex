/** Which way a figure is better: up (shipped), down (cost, time, failures), or neither (runs). */
export type Sense = 'up' | 'down' | 'neutral';
/** How a trend reads: better, worse, moved without a better way, or nothing to compare with. */
export type TrendTone = 'good' | 'bad' | 'neutral' | 'none';
export interface Trend { text: string; tone: TrendTone }

/**
 * How a figure moved since the period before: `▲ 18%` when there was something before, `▲ 3` (the gap, written as the
 * figure is) when there was nothing, `=` when it did not move, `–` when there is nothing to compare. Its tone says
 * whether that is better, by the figure's sense, not by the arrow.
 */
export function trend(cur: number | null, prev: number | null, sense: Sense, fmt: (n: number) => string = String): Trend {
  if (prev === null || cur === null || (prev === 0 && cur === 0)) return { text: '–', tone: 'none' };
  const up = cur > prev;
  const toned = (text: string): Trend => ({ text, tone: sense === 'neutral' ? 'neutral' : up === (sense === 'up') ? 'good' : 'bad' });
  if (prev === 0) return toned(`▲ ${fmt(cur)}`);
  const pct = Math.round((Math.abs(cur - prev) / prev) * 100);
  if (pct === 0) return { text: '=', tone: 'neutral' };
  return toned(`${up ? '▲' : '▼'} ${pct > 999 ? '>999' : pct}%`);
}

/** The period before, as the tooltips say it: `Previous 24 hours`, `Previous 7 days`. */
export const previousLabel = (days: number): string => (days === 1 ? 'Previous 24 hours' : `Previous ${days} days`);

/** A tile's trend chip: the trend, the figure before (its tooltip), and what a screen reader says instead of the arrows. */
export function trendChip(cur: number | null, prev: number | null, sense: Sense, days: number, fmt: (n: number) => string = String): Trend & { title: string; label: string } {
  const t = trend(cur, prev, sense, fmt), period = previousLabel(days), before = prev === null ? '–' : fmt(prev);
  const said = t.text === '–' ? 'Nothing to compare with' : t.text === '=' ? 'No change' : `${t.text.startsWith('▲') ? 'Up' : 'Down'} ${t.text.slice(2)}`;
  return { ...t, title: `${period}: ${before}`, label: `${said} vs ${period.toLowerCase()} (${before})` };
}
