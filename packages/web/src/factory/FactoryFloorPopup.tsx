import { useEffect, useState } from 'react';
import { cn } from '../lib/cn';
import { grainFor, useFactoryStore } from './factoryStore';
import { RunLimits } from './FactoryLimits';
import { FactoryPopup } from './FactoryPopup';
import { factoryApi } from './factoryApi';
import { count, FloorScopeSelect, PeriodSelect, TotalTile, TrendChip, useStatsScope } from './FactoryStatsBits';
import { money, span } from './format';
import { barWidths, nextSort, shareTitle, sortMachines, type MachineSort, type MachineSortKey } from './machineSort';
import { ageTone, MAX_PIPS, pipTone, SHOWN_ROWS, standing, type Standing, type StandingTicket, type Tone } from './lens';
import { machineIcon, PHASE } from './FactoryMachinePopup';
import { FIcon } from './icons';
import { trendChip } from './trend';
import { ProductionGraph } from './ProductionGraph';
import type { FactoryStats, StatsMetric } from './types';
import { stationModel } from './stationModel';
import { ModelBadge } from '../components/agents/ModelBadge';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { useSkillStore } from '../stores/skillStore';
import { usePanelStore } from '../stores/panelStore';

const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-2"><h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">{children}</h3>{right}</div>
);
/** Tiles write `null` as nothing, as `span` does. */
const countOf = (n: number | null): string => (n === null ? '–' : count(n)), moneyOf = (n: number | null): string => (n === null ? '–' : money(n));
/** The machine table's figures, each a column to sort by. Machine is not one: the name already settles ties. */
const COLUMNS: { key: MachineSortKey; label: string; className: string }[] = [
  { key: 'runs', label: 'Runs', className: 'px-2' }, { key: 'failed', label: 'Failed', className: 'px-2' }, { key: 'questions', label: 'Questions', className: 'px-2' },
  { key: 'avgRun', label: 'Avg run', className: 'px-2' }, { key: 'humanWait', label: 'Human wait', className: 'px-2' }, { key: 'cost', label: 'Cost', className: 'pl-2' },
];
/** Each row's share bar takes the tint its column's figures are written in. */
const BAR: Partial<Record<MachineSortKey, string>> = { failed: 'var(--theme-danger)', questions: 'var(--theme-warning)' };
function SortHead({ column, sort, onSort }: { column: (typeof COLUMNS)[number]; sort: MachineSort; onSort: () => void }) {
  const on = sort.key === column.key;
  return (
    <th aria-sort={on ? (sort.dir === 'desc' ? 'descending' : 'ascending') : undefined} className={cn('whitespace-nowrap py-1 text-right font-semibold', column.className)}>
      <button type="button" title={`Sort by ${column.label}`} onClick={onSort} className={cn('whitespace-nowrap uppercase tracking-wider hover:text-[var(--theme-text-primary)]', on && 'text-[var(--theme-text-primary)]')}>
        {column.label}{on && <span aria-hidden className="ml-0.5">{sort.dir === 'desc' ? '▼' : '▲'}</span>}
      </button>
    </th>
  );
}
/** A tone as a background, on the theme's tokens. */
const BG: Record<Tone, string> = { accent: 'bg-[var(--theme-accent)]', warning: 'bg-[var(--theme-warning)]', danger: 'bg-[var(--theme-danger)]', muted: 'bg-[var(--theme-text-muted)]' };
/** A pip by its tone. A muted pip is hollow, the others filled: told apart by shape, not by hue alone, since a theme may draw accent and muted in near shades (Matrix: two greens). */
const PIP: Record<Tone, string> = { ...BG, muted: 'border border-[var(--theme-text-muted)]' };
/** What a pip says on hover: the ticket, what it is doing, and how long it has been here. */
const pipLabel = (t: StandingTicket): string => `${t.title} · ${t.phase === 'held' ? 'held in the zone' : t.phase === 'zone' ? 'released, waiting for an arm' : PHASE[t.phase]} · ${span(t.waitMs)}`;
const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-[var(--theme-text-muted)]">{children}</p>;

/**
 * The floor as a whole, opened from the command card when nothing is selected: what it did over the period, machine
 * by machine, where tickets stand right now, and its safety limits. A row leads to its machine on the floor. What it did
 * can be read over another floor or the whole factory (the choice the Exits and Archived views share); where tickets
 * stand is the floor shown's.
 */
export function FactoryFloorPopup({ onClose, onGoTo }: { onClose: () => void; onGoTo: (machineId: string) => void }) {
  const snapshot = useFactoryStore((s) => s.snapshot), layout = useFactoryStore((s) => s.layout), here = useFactoryStore((s) => s.stats), days = useFactoryStore((s) => s.statsDays);
  const metric = useFactoryStore((s) => s.statsMetric), setMetric = useFactoryStore((s) => s.setStatsMetric), chosenGrain = useFactoryStore((s) => s.statsGrain), setGrain = useFactoryStore((s) => s.setStatsGrain);
  const grain = grainFor(days, chosenGrain);
  const { scope, shown, all, floorName } = useStatsScope();
  const sort = useFactoryStore((s) => s.statsSort), setSort = useFactoryStore((s) => s.setStatsSort);
  const personas = useAgentPersonaStore((s) => s.personas), skills = useSkillStore((s) => s.skills), panels = usePanelStore((s) => s.panels);
  useEffect(() => { if (!useFactoryStore.getState().stats) void useFactoryStore.getState().loadStats(); }, []);
  /* another floor or the whole factory: read here, the floor shown's figures stay the store's (the floor's counters follow them) */
  const [other, setOther] = useState<FactoryStats | null>(null);
  /* every row of where tickets stand, once asked: not kept, the popup opens folded again */
  const [unfolded, setUnfolded] = useState(false);
  useEffect(() => {
    if (shown || !scope) return;
    let live = true;
    setOther(null);
    (grain ? factoryApi.stats(days, scope, grain) : factoryApi.stats(days, scope)).then((s) => { if (live) setOther(s); }, () => {});
    return () => { live = false; };
  }, [shown, scope, days, grain]);
  const stats = shown ? here : other;
  if (!snapshot || !layout) return null;
  const jams = standing(layout, snapshot.tickets, snapshot.serverTime);
  /* the gauges read against the oldest of every row, folded ones too: widths do not move on unfolding, and a hidden older jam shows as no full bar */
  const oldest = jams.reduce((a, j) => Math.max(a, j.oldestMs), 0);
  const gauge = (j: Standing): number => (oldest > 0 ? Math.min(100, Math.max(4, (j.oldestMs / oldest) * 100)) : 4);
  const t = stats?.totals, p = stats?.previous;
  const ran = stats ? sortMachines(stats.machines.filter((q) => q.runs > 0), sort) : [], widths = barWidths(ran, sort.key);
  const go = (machineId: string) => { onGoTo(machineId); onClose(); };
  /* the model a station of the floor shown runs on, as written under it on the floor: none for a machine removed, of another floor, or that calls no model */
  const modelOf = (machineId: string): string | null => {
    const m = layout.machines.find((q) => q.id === machineId);
    return m?.kind === 'station' ? stationModel(m, { personas, skills, panels }) : null;
  };
  /* the icon of its kind, as on the floor: that of the machine when it stands on the floor shown, else of what it ran */
  const iconOf = (q: { machineId: string; executor: string }): string => {
    const m = layout.machines.find((x) => x.id === q.machineId);
    return m ? machineIcon(m) : q.executor === 'human_gate' ? 'gate' : q.executor;
  };
  const pick = (m: StatsMetric) => ({ active: metric === m, onSelect: () => setMetric(m) });
  const FMT: Record<StatsMetric, (n: number | null) => string> = { shipped: countOf, lead: span, cost: moneyOf, runs: countOf, failed: countOf, human: span };
  return (
    <FactoryPopup label="Factory floor" onClose={onClose} size="fit" maxWidth="max-w-6xl" bar={<b className="min-w-0 flex-1 truncate text-sm text-[var(--theme-text-primary)]">Factory floor</b>}>
      <div className="grid min-h-0 grid-cols-1 divide-y divide-[var(--theme-border)] overflow-y-auto lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:divide-x lg:divide-y-0">
        <div className="flex min-w-0 flex-col gap-3 p-4">
          <Head right={<div className="flex gap-2"><div className="w-36"><FloorScopeSelect id="factory-floor-scope" /></div><PeriodSelect id="factory-floor-period" /></div>}>{all ? 'What the factory did' : shown ? 'What the floor did' : `What ${floorName(scope)} did`}</Head>
          {!stats || !t ? <Hint>Loading</Hint> : (
            <>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                <TotalTile label="Shipped" value={t.shipped} prev={p?.shipped} sense="up" days={days} fmt={countOf} {...pick('shipped')} />
                <TotalTile label="Lead time" value={t.avgLeadMs} prev={p?.avgLeadMs} sense="down" days={days} fmt={span} {...pick('lead')} />
                <TotalTile label="Cost" value={t.costUsd} prev={p?.costUsd} sense="down" days={days} fmt={moneyOf} {...pick('cost')} />
                <TotalTile label="Runs" value={t.runs} prev={p?.runs} sense="neutral" days={days} fmt={countOf} {...pick('runs')} />
                <TotalTile label="Failed" value={t.failed} prev={p?.failed} sense="down" days={days} fmt={countOf} tone={t.failed ? 'danger' : undefined} {...pick('failed')} />
                <TotalTile label="Human wait" value={t.humanMs} prev={p?.humanMs} sense="down" days={days} fmt={span} {...pick('human')} />
              </div>
              {stats.series && stats.bucket && stats.series.length > 0 && (
                <div className="flex flex-col gap-1">
                  {days >= 30 && (
                    <div className="flex justify-end">
                      <div role="group" aria-label="Graph by" className="flex overflow-hidden rounded border border-[var(--theme-border)] text-[10px]">
                        {(['day', 'week'] as const).map((g) => {
                          const on = (chosenGrain ?? stats.bucket) === g;
                          return <button key={g} type="button" aria-pressed={on} onClick={() => setGrain(g)} className={cn('px-1.5 py-0.5 capitalize', on ? 'bg-[var(--theme-accent)] text-[var(--theme-bg-base)]' : 'text-[var(--theme-text-muted)] hover:bg-[var(--theme-bg-overlay)]')}>{g}</button>;
                        })}
                      </div>
                    </div>
                  )}
                  <ProductionGraph series={stats.series} metric={metric} bucket={stats.bucket} days={days} since={stats.since} fmt={FMT[metric]} animKey={`${days}|${scope}|${metric}|${stats.bucket}`} />
                </div>
              )}
              {t.shipped > 0 && t.costUsd > 0 && (
                <Hint>
                  {money(t.costUsd / t.shipped)} per ticket shipped.
                  {p && <> <TrendChip trend={trendChip(t.costUsd / t.shipped, p.shipped > 0 && p.costUsd > 0 ? p.costUsd / p.shipped : null, 'down', days, money)} /></>}
                </Hint>
              )}
              {ran.length === 0 ? <Hint>Nothing ran over this period.</Hint> : (
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead><tr className="text-[10px] uppercase tracking-wider text-[var(--theme-text-muted)]">
                      <th className="w-full py-1 font-semibold">Machine</th>
                      {COLUMNS.map((c) => <SortHead key={c.key} column={c} sort={sort} onSort={() => setSort(nextSort(sort, c.key))} />)}
                    </tr></thead>
                    <tbody>
                      {ran.map((q, i) => {
                        const share = (key: MachineSortKey) => (key === sort.key ? shareTitle(q, ran, key) : undefined);
                        return (
                          <tr key={q.machineId} className="relative z-0 border-t border-[var(--theme-border)]">
                            <td className="w-full max-w-0 truncate py-1.5">
                              <span data-testid="machine-bar" aria-hidden className="pointer-events-none absolute inset-y-0 left-0 -z-10 transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${widths[i]}%`, background: `color-mix(in srgb, ${BAR[sort.key] ?? 'var(--theme-accent)'} 15%, transparent)` }} />
                              <span data-icon={iconOf(q)} className="mr-1.5 inline-block align-[-3px] text-[var(--theme-text-muted)]"><FIcon name={iconOf(q)} size={14} /></span>
                              {all && q.floor && <span className="mr-1.5 text-[var(--theme-text-muted)]">{q.floor} ·</span>}
                              {q.onFloor && (shown || q.floorId === snapshot.floor.id) ? <><button type="button" className="max-w-full truncate text-[var(--theme-text-primary)] hover:underline" title="Go to this machine" onClick={() => go(q.machineId)}>{q.name}</button>{(() => { const model = modelOf(q.machineId); return model && <ModelBadge modelId={model} className="ml-1.5 align-middle" />; })()}</>
                                : <span className="text-[var(--theme-text-muted)]">{q.name}{q.onFloor ? '' : ' (removed)'}</span>}
                            </td>
                            <td title={share('runs')} className="px-2 py-1.5 text-right font-mono text-[var(--theme-text-secondary)]">{q.runs}</td>
                            <td title={share('failed')} className={cn('px-2 py-1.5 text-right font-mono', q.failed ? 'text-[var(--theme-danger)]' : 'text-[var(--theme-text-muted)]')}>{q.failed}</td>
                            <td title={share('questions')} className={cn('px-2 py-1.5 text-right font-mono', q.questions ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{q.questions}</td>
                            <td className="px-2 py-1.5 text-right font-mono text-[var(--theme-text-secondary)]">{q.avgRunMs ? span(q.avgRunMs) : '–'}</td>
                            <td title={share('humanWait')} className="px-2 py-1.5 text-right font-mono text-[var(--theme-text-secondary)]">{q.humanWaits ? span(q.humanMs) : '–'}</td>
                            <td title={share('cost')} className="py-1.5 pl-2 text-right font-mono text-[var(--theme-text-primary)]">{money(q.costUsd)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3 p-4">
          <Head>{shown ? 'Where tickets stand' : 'Where tickets stand on this floor'}</Head>
          {jams.length === 0 && <Hint>Nothing stands in a station or a zone.</Hint>}
          {(unfolded ? jams : jams.slice(0, SHOWN_ROWS)).map((j) => {
            const pips = j.tickets.length > MAX_PIPS ? j.tickets.slice(0, MAX_PIPS - 1) : j.tickets, more = j.tickets.length - pips.length;
            return (
              <button key={j.machineId} type="button" onClick={() => go(j.machineId)} title="Go to this machine" data-standing={j.machineId} className="flex w-full flex-col gap-1 overflow-hidden rounded-md border border-[var(--theme-border)] px-2 pb-0 pt-1.5 text-left hover:bg-[var(--theme-bg-overlay)]">
                <span className="flex items-baseline justify-between gap-2 text-xs"><span className="min-w-0 truncate font-medium text-[var(--theme-text-primary)]">{j.name}</span><span className="flex-none font-mono text-[var(--theme-text-secondary)]">{j.count} · {span(j.oldestMs)}</span></span>
                <span className="flex flex-wrap items-center gap-1">
                  {pips.map((t) => {
                    const tone = pipTone(t.phase), label = pipLabel(t);
                    return <span key={t.id} data-pip={tone} title={label} aria-label={label} className={cn('h-2 w-2 flex-none rounded-sm', PIP[tone], tone === 'accent' && 'motion-safe:animate-pulse')} />;
                  })}
                  {more > 0 && <span data-pip="more" title={`${more} more tickets`} className="flex-none font-mono text-[10px] leading-[8px] text-[var(--theme-text-muted)]">+{more}</span>}
                </span>
                <span className={cn('text-[11px]', j.human ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{j.why}</span>
                <span className="-mx-2 mt-0.5 block h-[3px] bg-[var(--theme-border)]"><span data-gauge={ageTone(j.oldestMs)} className={cn('block h-full transition-[width] duration-300 motion-reduce:transition-none', BG[ageTone(j.oldestMs)])} style={{ width: `${gauge(j)}%` }} /></span>
              </button>
            );
          })}
          {!unfolded && jams.length > SHOWN_ROWS && <button type="button" onClick={() => setUnfolded(true)} className="self-start text-xs text-[var(--theme-text-muted)] hover:underline">+{jams.length - SHOWN_ROWS} more</button>}
          {jams.length > 0 && <Hint>Count, and how long the oldest has been there. The worst first.</Hint>}
          <Head>Safety limits</Head>
          <RunLimits idPrefix="f" />
        </div>
      </div>
    </FactoryPopup>
  );
}
