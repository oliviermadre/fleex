import { useEffect, useId, useRef, useState } from 'react';
import { money, span } from './format';
import { periodLabel } from './FactoryStatsBits';
import type { SeriesPoint, StatsBucket, StatsMetric } from './types';

/** How each total is read from a bucket, named, coloured (theme tokens only) and written in a tooltip. */
export const METRICS: Record<StatsMetric, { label: string; value: (p: SeriesPoint) => number | null; color: string; say: (v: number | null) => string }> = {
  shipped: { label: 'Shipped', value: (p) => p.shipped, color: 'var(--theme-success)', say: (v) => `${v ?? 0} shipped` },
  lead: { label: 'Lead time', value: (p) => p.avgLeadMs, color: 'var(--theme-accent)', say: (v) => (v === null ? 'no ticket shipped' : `Lead time ${span(v)}`) },
  cost: { label: 'Cost', value: (p) => p.costUsd, color: 'var(--theme-accent)', say: (v) => money(v ?? 0) },
  runs: { label: 'Runs', value: (p) => p.runs, color: 'var(--theme-accent)', say: (v) => `${v ?? 0} run${v === 1 ? '' : 's'}` },
  failed: { label: 'Failed', value: (p) => p.failed, color: 'var(--theme-danger)', say: (v) => `${v ?? 0} failed` },
  human: { label: 'Human wait', value: (p) => p.humanMs, color: 'var(--theme-warning)', say: (v) => `Human wait ${span(v ?? 0)}` },
};

const utc = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const dayMonth = (iso: string) => `${new Date(iso).getUTCDate()} ${utc(iso, { month: 'short' })}`;
const hourOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const localDay = (iso: string) => { const d = new Date(iso); return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}`; };

/** A bucket's date in a tooltip: `Tue 3 Dec`, `Tue 3 Dec, 14:00` (local hour), `Week of Mon 1 Dec`. Days and weeks are UTC, as the server cuts them. */
export function bucketDate(iso: string, bucket: StatsBucket): string {
  if (bucket === 'hour') return `${localDay(iso)}, ${hourOf(iso)}`;
  const day = `${utc(iso, { weekday: 'short' })} ${dayMonth(iso)}`;
  return bucket === 'week' ? `Week of ${day}` : day;
}
/** A bucket's date under the axis: `14:00`, `3 Dec`, `w/c 1 Dec`. */
export const axisDate = (iso: string, bucket: StatsBucket): string => (bucket === 'hour' ? hourOf(iso) : bucket === 'week' ? `w/c ${dayMonth(iso)}` : dayMonth(iso));
const PER: Record<StatsBucket, string> = { hour: 'hour', day: 'day', week: 'week' };

/** What the graph says to a screen reader: `Shipped per day, last 7 days, max 9 on 3 Dec`. */
export function graphSummary(series: SeriesPoint[], metric: StatsMetric, bucket: StatsBucket, days: number, fmt: (n: number | null) => string): string {
  const m = METRICS[metric], head = `${m.label} per ${PER[bucket]}, ${periodLabel(days).toLowerCase()}`;
  let top: SeriesPoint | null = null, max = 0;
  for (const p of series) { const v = m.value(p); if (v !== null && v > max) { max = v; top = p; } }
  if (!top) return `${head}, nothing`;
  const when = bucket === 'hour' ? `at ${dayMonth(top.t)}, ${hourOf(top.t)}` : bucket === 'week' ? `in week of ${dayMonth(top.t)}` : `on ${dayMonth(top.t)}`;
  return `${head}, max ${fmt(max)} ${when}`;
}

/** Which buckets are labelled under the axis: 2 to 4, spread from the first to the last. */
export function axisTicks(n: number): number[] {
  if (n <= 0) return [];
  if (n === 1) return [0];
  const k = Math.min(4, n);
  return [...new Set(Array.from({ length: k }, (_, j) => Math.round((j * (n - 1)) / (k - 1))))];
}

/** Bar width and gap for `n` bars over `width` px: the gap shrinks (2, 1, 0) so that each bar keeps 1 px at least. */
export function barGeometry(width: number, n: number): { slot: number; bar: number; gap: number } {
  const slot = n ? width / n : width;
  const gap = slot - 2 >= 1 ? 2 : slot - 1 >= 1 ? 1 : 0;
  return { slot, bar: Math.max(1, slot - gap), gap };
}

const DAY_MS = 86_400_000;
/**
 * The last `n` days of a day series, for the floor sheet: the server cuts its 7-day window into 8 UTC days (the first
 * one partial), so what comes before the `n` days is added to the oldest of them, and the bars sum to the week's total.
 * A shorter series is padded on the left with empty days. `carried`: the start of the oldest day added, if any.
 */
export function lastDays(series: readonly SeriesPoint[], n: number): { series: SeriesPoint[]; carried: string | null } {
  if (series.length <= n) {
    const first = Date.parse(series[0]?.t ?? new Date().toISOString().slice(0, 10));
    const pad = Array.from({ length: n - series.length }, (_, i): SeriesPoint => ({ t: new Date(first - (n - series.length - i) * DAY_MS).toISOString(), shipped: 0, runs: 0, failed: 0, costUsd: 0, humanMs: 0, avgLeadMs: null }));
    return { series: [...pad, ...series], carried: null };
  }
  const extra = series.slice(0, series.length - n), [oldest, ...rest] = series.slice(-n);
  /* the lead time of the oldest day stays its own: the sheet never shows it */
  const folded = extra.reduce((a, p) => ({ ...a, shipped: a.shipped + p.shipped, runs: a.runs + p.runs, failed: a.failed + p.failed, costUsd: a.costUsd + p.costUsd, humanMs: a.humanMs + p.humanMs }), oldest!);
  return { series: [folded, ...rest], carried: extra[0]!.t };
}

/**
 * The floor's production over the period, bucket by bucket, as Factorio's production screen shows it: one bar per
 * bucket of the total the tile chosen names, coloured as that tile. An empty bucket is a 1 px line (the gap shows);
 * the bucket in progress is hatched and pulses. Hover or arrow keys show a crosshair and the bucket's figure. The bars
 * rise in a cascade each time `animKey` changes (period, scope, metric, cut), not when the same view is refreshed.
 *
 * `compact` (the floor sheet's week): bars in `color`, as tall as the room left to them, the initial of each day under
 * its bar (today's in bold) instead of the max and the dates, the day's cost in the tooltip. `carried`: the start of a
 * day added to the first bar (`lastDays`), said in its tooltip. A week where nothing happened is 7 flat grey bars.
 */
export function ProductionGraph({ series, metric, bucket, days, since, fmt, animKey, compact }: {
  series: SeriesPoint[]; metric: StatsMetric; bucket: StatsBucket; days: number; since: string; fmt: (n: number | null) => string; animKey: string;
  compact?: { color: string; carried: string | null };
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 96 });
  const [at, setAt] = useState<number | null>(null);
  const hatch = `hatch-${useId().replace(/:/g, '')}`;
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height }); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setAt((i) => (i !== null && i >= series.length ? null : i)); }, [series.length]);

  const m = METRICS[metric], n = series.length, values = series.map(m.value), color = compact?.color ?? m.color;
  const max = values.reduce<number | null>((a, v) => (v === null ? a : Math.max(a ?? 0, v)), null);
  const dead = !!compact && !max;   /* nothing at all over the period: flat grey bars, nothing pulses */
  const { slot, bar } = barGeometry(size.w, n);
  const top = 2, base = size.h - 1, room = base - top;
  const stagger = n ? Math.max(0, Math.min(15, 300 / n)) : 0;
  const tip = at !== null && series[at] ? `${bucketDate(series[at].t, bucket)} · ${m.say(values[at] ?? null)}${compact ? ` · ${money(series[at].costUsd)}` : ''}${at === n - 1 ? ' · so far' : ''}${at === 0 && bucket === 'week' && series[0]!.t < since ? ' · partial' : ''}${at === 0 && compact?.carried ? ` · incl. end of ${bucketDate(compact.carried, bucket)}` : ''}` : null;

  const pick = (x: number) => setAt(Math.max(0, Math.min(n - 1, Math.floor(x / slot))));
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); setAt((i) => Math.max(0, (i ?? n) - 1)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); setAt((i) => Math.min(n - 1, (i ?? -1) + 1)); }
    else if (e.key === 'Escape') setAt(null);
  };
  const ticks = axisTicks(n);

  return (
    <div className={compact ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-0.5' : 'flex min-w-0 flex-col gap-1'} data-testid="production-graph">
      {!compact && <div className="font-mono text-[10px] leading-none text-[var(--theme-text-muted)]" data-testid="graph-max">{fmt(max)}</div>}
      <div ref={box} className={compact ? 'relative min-h-0 w-full min-w-0 flex-1' : 'relative h-[72px] w-full min-w-0 sm:h-24'}>
        <svg
          role="img" aria-label={graphSummary(series, metric, bucket, days, fmt)} tabIndex={0} width="100%" height="100%"
          className="block overflow-visible rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-[var(--theme-accent)]"
          onMouseMove={(e) => pick(e.clientX - e.currentTarget.getBoundingClientRect().left)} onMouseLeave={() => setAt(null)}
          onKeyDown={onKey} onBlur={() => setAt(null)}
        >
          <defs>
            <pattern id={hatch} patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">
              <rect width="2" height="4" style={{ fill: color }} />
            </pattern>
            {/* the light a bar catches from above, on the floor sheet's screen */}
            <linearGradient id={`${hatch}-gloss`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="white" stopOpacity="0.24" /><stop offset="0.5" stopColor="white" stopOpacity="0.04" /><stop offset="1" stopColor="black" stopOpacity="0.08" />
            </linearGradient>
          </defs>
          <g key={animKey}>
            {series.map((p, i) => {
              const v = values[i] ?? null, live = i === n - 1 && !dead, hatched = live && !!v;   /* an empty live bar is a 1 px line: hatching would hide it */
              const h = dead ? 2 : v && max ? Math.max(1, (v / max) * room) : 1;
              const x = i * slot + (slot - bar) / 2;
              return (
                <g key={p.t} className={live ? 'factory-bar-live' : undefined} data-bar={i} data-empty={!v || undefined}>
                  <rect
                    className={dead ? undefined : 'factory-bar-rise'} x={x} y={base - h} width={bar} height={h}
                    style={dead ? { fill: 'var(--theme-border-input)', opacity: 1 } : { fill: hatched ? `url(#${hatch})` : color, stroke: hatched ? color : undefined, strokeWidth: hatched ? 0.5 : undefined, opacity: v ? 1 : 0.45, animationDelay: `${Math.round(i * stagger)}ms` }}
                  />
                  {compact && !dead && !!v && !hatched && (
                    <rect aria-hidden="true" data-bar-gloss="" className="factory-bar-rise pointer-events-none" x={x} y={base - h} width={bar} height={h} style={{ fill: `url(#${hatch}-gloss)`, animationDelay: `${Math.round(i * stagger)}ms` }} />
                  )}
                </g>
              );
            })}
          </g>
          <line x1={0} x2={size.w} y1={base + 0.5} y2={base + 0.5} style={{ stroke: 'var(--theme-border)' }} />
          {at !== null && <line data-testid="graph-crosshair" x1={at * slot + slot / 2} x2={at * slot + slot / 2} y1={0} y2={base} style={{ stroke: 'var(--theme-text-muted)', strokeDasharray: '2 2' }} />}
        </svg>
        {tip && at !== null && (
          <div
            role="tooltip"
            className="pointer-events-none absolute -top-7 z-10 whitespace-nowrap rounded border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--theme-text-primary)] shadow"
            style={{ left: `${((at + 0.5) / n) * 100}%`, transform: `translateX(${at < n / 4 ? '-10%' : at > (3 * n) / 4 ? '-90%' : '-50%'})` }}
          >{tip}</div>
        )}
      </div>
      {compact ? (
        <div className="flex h-2.5 flex-none text-[10px] leading-none" aria-hidden="true" data-testid="graph-days">
          {series.map((p, i) => <span key={p.t} className={i === n - 1 ? 'flex-1 text-center font-semibold text-[var(--theme-text-primary)]' : 'flex-1 text-center text-[var(--theme-text-muted)]'}>{utc(p.t, { weekday: 'narrow' })}</span>)}
        </div>
      ) : (
      <div className="relative h-3 text-[10px] leading-none text-[var(--theme-text-muted)]" aria-hidden="true">
        {ticks.map((i, j) => (
          <span key={i} className="absolute whitespace-nowrap" style={{ left: `${((i + 0.5) / n) * 100}%`, transform: `translateX(${j === 0 && ticks.length > 1 ? '-0%' : j === ticks.length - 1 && ticks.length > 1 ? '-100%' : '-50%'})` }}>
            {axisDate(series[i]!.t, bucket)}
          </span>
        ))}
      </div>
      )}
    </div>
  );
}
