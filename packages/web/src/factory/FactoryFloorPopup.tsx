import { useEffect, useState } from 'react';
import { cn } from '../lib/cn';
import { useFactoryStore } from './factoryStore';
import { RunLimits } from './FactoryLimits';
import { FactoryPopup } from './FactoryPopup';
import { factoryApi } from './factoryApi';
import { count, FloorScopeSelect, PeriodSelect, TotalTile, TrendChip, useStatsScope } from './FactoryStatsBits';
import { money, span } from './format';
import { standing } from './lens';
import { trendChip } from './trend';
import type { FactoryStats } from './types';

const Head = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-2"><h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">{children}</h3>{right}</div>
);
/** Tiles write `null` as nothing, as `span` does. */
const countOf = (n: number | null): string => (n === null ? '–' : count(n)), moneyOf = (n: number | null): string => (n === null ? '–' : money(n));
const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-[var(--theme-text-muted)]">{children}</p>;

/**
 * The floor as a whole, opened from the command card when nothing is selected: what it did over the period, machine
 * by machine, where tickets stand right now, and its safety limits. A row leads to its machine on the floor. What it did
 * can be read over another floor or the whole factory (the choice the Exits and Archived views share); where tickets
 * stand is the floor shown's.
 */
export function FactoryFloorPopup({ onClose, onGoTo }: { onClose: () => void; onGoTo: (machineId: string) => void }) {
  const snapshot = useFactoryStore((s) => s.snapshot), layout = useFactoryStore((s) => s.layout), here = useFactoryStore((s) => s.stats), days = useFactoryStore((s) => s.statsDays);
  const { scope, shown, all, floorName } = useStatsScope();
  useEffect(() => { if (!useFactoryStore.getState().stats) void useFactoryStore.getState().loadStats(); }, []);
  /* another floor or the whole factory: read here, the floor shown's figures stay the store's (the floor's counters follow them) */
  const [other, setOther] = useState<FactoryStats | null>(null);
  useEffect(() => {
    if (shown || !scope) return;
    let live = true;
    setOther(null);
    factoryApi.stats(days, scope).then((s) => { if (live) setOther(s); }, () => {});
    return () => { live = false; };
  }, [shown, scope, days]);
  const stats = shown ? here : other;
  if (!snapshot || !layout) return null;
  const jams = standing(layout, snapshot.tickets, snapshot.serverTime);
  const t = stats?.totals, p = stats?.previous;
  const ran = stats ? stats.machines.filter((q) => q.runs > 0).sort((a, b) => b.costUsd - a.costUsd || b.runs - a.runs) : [];
  const go = (machineId: string) => { onGoTo(machineId); onClose(); };
  return (
    <FactoryPopup label="Factory floor" onClose={onClose} size="fit" maxWidth="max-w-6xl" bar={<b className="min-w-0 flex-1 truncate text-sm text-[var(--theme-text-primary)]">Factory floor</b>}>
      <div className="grid min-h-0 grid-cols-1 divide-y divide-[var(--theme-border)] overflow-y-auto lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:divide-x lg:divide-y-0">
        <div className="flex min-w-0 flex-col gap-3 p-4">
          <Head right={<div className="flex gap-2"><div className="w-36"><FloorScopeSelect id="factory-floor-scope" /></div><PeriodSelect id="factory-floor-period" /></div>}>{all ? 'What the factory did' : shown ? 'What the floor did' : `What ${floorName(scope)} did`}</Head>
          {!stats || !t ? <Hint>Loading</Hint> : (
            <>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                <TotalTile label="Shipped" value={t.shipped} prev={p?.shipped} sense="up" days={days} fmt={countOf} />
                <TotalTile label="Lead time" value={t.avgLeadMs} prev={p?.avgLeadMs} sense="down" days={days} fmt={span} />
                <TotalTile label="Cost" value={t.costUsd} prev={p?.costUsd} sense="down" days={days} fmt={moneyOf} />
                <TotalTile label="Runs" value={t.runs} prev={p?.runs} sense="neutral" days={days} fmt={countOf} />
                <TotalTile label="Failed" value={t.failed} prev={p?.failed} sense="down" days={days} fmt={countOf} tone={t.failed ? 'danger' : undefined} />
                <TotalTile label="Human wait" value={t.humanMs} prev={p?.humanMs} sense="down" days={days} fmt={span} />
              </div>
              {t.shipped > 0 && t.costUsd > 0 && (
                <Hint>
                  {money(t.costUsd / t.shipped)} per ticket shipped.
                  {p && <> <TrendChip trend={trendChip(t.costUsd / t.shipped, p.shipped > 0 && p.costUsd > 0 ? p.costUsd / p.shipped : null, 'down', days, money)} /></>}
                </Hint>
              )}
              {ran.length === 0 ? <Hint>Nothing ran over this period.</Hint> : (
                <table className="w-full text-left text-xs">
                  <thead><tr className="text-[10px] uppercase tracking-wider text-[var(--theme-text-muted)]">
                    <th className="w-full py-1 font-semibold">Machine</th><th className="whitespace-nowrap px-2 py-1 text-right font-semibold">Runs</th><th className="whitespace-nowrap px-2 py-1 text-right font-semibold">Failed</th>
                    <th className="whitespace-nowrap px-2 py-1 text-right font-semibold">Questions</th><th className="whitespace-nowrap px-2 py-1 text-right font-semibold">Avg run</th><th className="whitespace-nowrap px-2 py-1 text-right font-semibold">Human wait</th><th className="py-1 pl-2 text-right font-semibold">Cost</th>
                  </tr></thead>
                  <tbody>
                    {ran.map((q) => (
                      <tr key={q.machineId} className="border-t border-[var(--theme-border)]">
                        <td className="w-full max-w-0 truncate py-1.5">
                          {all && q.floor && <span className="mr-1.5 text-[var(--theme-text-muted)]">{q.floor} ·</span>}
                          {q.onFloor && (shown || q.floorId === snapshot.floor.id) ? <button type="button" className="max-w-full truncate text-[var(--theme-text-primary)] hover:underline" title="Go to this machine" onClick={() => go(q.machineId)}>{q.name}</button>
                            : <span className="text-[var(--theme-text-muted)]">{q.name}{q.onFloor ? '' : ' (removed)'}</span>}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono text-[var(--theme-text-secondary)]">{q.runs}</td>
                        <td className={cn('px-2 py-1.5 text-right font-mono', q.failed ? 'text-[var(--theme-danger)]' : 'text-[var(--theme-text-muted)]')}>{q.failed}</td>
                        <td className={cn('px-2 py-1.5 text-right font-mono', q.questions ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{q.questions}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-[var(--theme-text-secondary)]">{q.avgRunMs ? span(q.avgRunMs) : '–'}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-[var(--theme-text-secondary)]">{q.humanWaits ? span(q.humanMs) : '–'}</td>
                        <td className="py-1.5 pl-2 text-right font-mono text-[var(--theme-text-primary)]">{money(q.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3 p-4">
          <Head>{shown ? 'Where tickets stand' : 'Where tickets stand on this floor'}</Head>
          {jams.length === 0 && <Hint>Nothing stands in a station or a zone.</Hint>}
          {jams.slice(0, 8).map((j) => (
            <button key={j.machineId} type="button" onClick={() => go(j.machineId)} title="Go to this machine" className="flex w-full flex-col rounded-md border border-[var(--theme-border)] px-2 py-1.5 text-left hover:bg-[var(--theme-bg-overlay)]">
              <span className="flex items-baseline justify-between gap-2 text-xs"><span className="min-w-0 truncate font-medium text-[var(--theme-text-primary)]">{j.name}</span><span className="flex-none font-mono text-[var(--theme-text-secondary)]">{j.count} · {span(j.oldestMs)}</span></span>
              <span className={cn('text-[11px]', j.human ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{j.why}</span>
            </button>
          ))}
          {jams.length > 0 && <Hint>Count, and how long the oldest has been there. The worst first.</Hint>}
          <Head>Safety limits</Head>
          <RunLimits idPrefix="f" />
        </div>
      </div>
    </FactoryPopup>
  );
}
