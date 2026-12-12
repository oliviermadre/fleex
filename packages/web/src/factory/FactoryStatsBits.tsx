import { Select } from '../components/ui/Select';
import { cn } from '../lib/cn';
import { useFactoryStore } from './factoryStore';
import { money, span } from './format';
import { trendChip, type Sense, type TrendTone } from './trend';
import { useCountUp } from './useCountUp';
import { useFloors } from './useFloors';
import type { MachineStats } from './types';

const PERIODS = [{ value: '1', label: 'Last 24 hours' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }];
export const periodLabel = (days: number): string => PERIODS.find((p) => p.value === String(days))?.label ?? `Last ${days} days`;

/** The period every Factory figure is read over. One setting for the whole page. */
export function PeriodSelect({ id, className }: { id: string; className?: string }) {
  const days = useFactoryStore((s) => s.statsDays), loadStats = useFactoryStore((s) => s.loadStats);
  return <Select id={id} className={className} aria-label="Period" value={String(days)} onChange={(e) => void loadStats(Number(e.target.value))} options={PERIODS} />;
}

/**
 * The floor the Stats, Exits and Archived views read, resolved: `all` (the whole factory, when it has several floors),
 * or a floor's id; the floor shown when nothing else was chosen, or the one chosen no longer exists.
 */
export function useStatsScope(): { scope: string | null; all: boolean; shown: boolean; several: boolean; floorName: (id: string | null | undefined) => string } {
  const choice = useFactoryStore((s) => s.statsScope), shownId = useFactoryStore((s) => s.floorId), { floors, several } = useFloors();
  const valid = choice === 'all' ? several : !!choice && floors.some((f) => f.id === choice);
  const scope = valid ? choice : shownId;
  const floorName = (id: string | null | undefined) => floors.find((f) => f.id === id)?.name ?? '';
  return { scope, all: scope === 'all', shown: scope === shownId, several, floorName };
}

/**
 * Which floor a view reads: All floors, or one. Shown only in a factory of several floors. By default the choice of the
 * Stats, Exits and Archived views (kept for the page); `value` and `onChange` give a view a choice of its own, `null`
 * standing for the floor shown.
 */
export function FloorScopeSelect({ id, value, onChange, className }: { id: string; value?: string | null; onChange?: (scope: string | null) => void; className?: string }) {
  const shownId = useFactoryStore((s) => s.floorId), setStatsScope = useFactoryStore((s) => s.setStatsScope), { floors, several } = useFloors(), stats = useStatsScope();
  const scope = value === undefined ? stats.scope : value ?? shownId, setScope = onChange ?? setStatsScope;
  if (!several) return null;
  const options = [{ value: 'all', label: 'All floors' }, ...floors.map((f) => ({ value: f.id, label: f.id === shownId ? `${f.name} (this floor)` : f.name }))];
  /* the floor shown is chosen as "the floor shown": it follows the page to another floor */
  return <Select id={id} className={className} aria-label="Floor" value={scope ?? ''} onChange={(e) => setScope(e.target.value === shownId ? null : e.target.value)} options={options} />;
}

const TREND_TONE: Record<TrendTone, string> = { good: 'text-[var(--theme-success)]', bad: 'text-[var(--theme-danger)]', neutral: 'text-[var(--theme-text-muted)]', none: 'text-[var(--theme-text-muted)]' };

/** How a figure moved since the period before, coloured by whether that is better; the figure before in its tooltip. */
export function TrendChip({ trend, className }: { trend: ReturnType<typeof trendChip>; className?: string }) {
  return <span title={trend.title} aria-label={trend.label} className={cn('truncate font-mono text-[10px]', TREND_TONE[trend.tone], className)}>{trend.text}</span>;
}

/** A figure under its label. With `onSelect`, a toggle (`active`: pressed, accent border): the floor's tiles choose what its graph draws. */
export function Tile({ label, value, tone, trend, active, onSelect }: { label: string; value: string | number; tone?: 'danger' | 'warning'; trend?: ReturnType<typeof trendChip>; active?: boolean; onSelect?: () => void }) {
  const body = (
    <>
      <div className="truncate text-[10px] uppercase tracking-wider text-[var(--theme-text-muted)]">{label}</div>
      <div className={cn('truncate font-mono text-sm', tone === 'danger' ? 'text-[var(--theme-danger)]' : tone === 'warning' ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-primary)]')}>{value}</div>
      {trend && <TrendChip trend={trend} className="block" />}
    </>
  );
  if (!onSelect) return <div className="min-w-0 rounded-md border border-[var(--theme-border)] px-1.5 py-1.5 text-center">{body}</div>;
  return (
    <button
      type="button" aria-pressed={!!active} onClick={() => { if (!active) onSelect(); }} title={active ? 'Drawn in the graph below' : 'Draw this in the graph below'}
      className={cn('min-w-0 rounded-md border px-1.5 py-1.5 text-center transition-colors hover:bg-[var(--theme-bg-overlay)]', active ? 'border-[var(--theme-accent)]' : 'border-[var(--theme-border)]')}
    >{body}</button>
  );
}

/** A count, written whole while it counts up. */
export const count = (n: number): string => String(Math.round(n));

/**
 * One of the floor's totals: its value counting up as it shows or changes, and, when the period before is known, how it
 * moved since (`prev` undefined: no chip).
 */
export function TotalTile({ label, value, prev, sense, days, fmt, tone, active, onSelect }: { label: string; value: number | null; prev?: number | null; sense: Sense; days: number; fmt: (n: number | null) => string; tone?: 'danger' | 'warning'; active?: boolean; onSelect?: () => void }) {
  const shown = useCountUp(value);
  return <Tile label={label} value={fmt(shown)} tone={tone} trend={prev === undefined ? undefined : trendChip(value, prev, sense, days, fmt)} active={active} onSelect={onSelect} />;
}

/** What one machine did over the period: its runs, how they ended, what they took and cost. */
export function MachineFigures({ m, gate, className }: { m: MachineStats | null; gate: boolean; className?: string }) {
  if (!m) return <p className="text-xs text-[var(--theme-text-muted)]">Nothing ran here over this period.</p>;
  const outcomes = Object.entries(m.outcomes).sort((a, b) => b[1] - a[1]), left = outcomes.reduce((n, [, c]) => n + c, 0);
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="grid grid-cols-3 gap-2">
        <Tile label={gate ? 'Decisions' : 'Runs'} value={m.runs} />
        {gate ? <Tile label="Avg decision" value={span(m.avgHumanMs)} tone={m.avgHumanMs ? 'warning' : undefined} /> : <Tile label="Avg run" value={span(m.avgRunMs)} />}
        {gate ? <Tile label="Human wait" value={span(m.humanMs)} /> : <Tile label="Cost" value={money(m.costUsd)} />}
        {!gate && <Tile label="Failed" value={m.failed} tone={m.failed ? 'danger' : undefined} />}
        {!gate && <Tile label="Questions" value={m.questions} tone={m.questions ? 'warning' : undefined} />}
        {!gate && <Tile label="Human wait" value={m.humanWaits ? span(m.humanMs) : '–'} />}
      </div>
      {left > 0 && (
        <div className="flex flex-col gap-1">
          <div className="flex h-2 overflow-hidden rounded-full bg-[var(--theme-bg-overlay)]" role="img" aria-label={outcomes.map(([o, c]) => `${o}: ${c}`).join(', ')}>
            {outcomes.map(([o, c], i) => <span key={o} style={{ width: `${(c / left) * 100}%`, opacity: 1 - i * 0.28 }} className="h-full bg-[var(--theme-accent)]" />)}
          </div>
          <div className="flex flex-wrap gap-x-3 text-[11px] text-[var(--theme-text-secondary)]">
            {outcomes.map(([o, c]) => <span key={o}><span className="font-mono text-[var(--theme-text-primary)]">{o}</span> {c} · {Math.round((c / left) * 100)}%</span>)}
          </div>
        </div>
      )}
    </div>
  );
}
