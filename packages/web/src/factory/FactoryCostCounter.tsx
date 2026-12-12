import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '../components/ui/Tooltip';
import { growth, useFactoryCost, watchCost, type CostWindow } from './factoryCost';
import { money } from './format';
import { useCountUp } from './useCountUp';

const INK = 'var(--tint-yellow-text, var(--theme-warning))';

/** A window's line on the card: what it is, what it cost, and how that moved over the stretch before. */
function Line({ name, sub, w }: { name: string; sub: string; w: CostWindow }) {
  const g = growth(w), up = g !== null && g > 0.005, down = g !== null && g < -0.005;
  const tone = up ? 'var(--theme-warning)' : down ? 'var(--theme-success)' : 'var(--theme-text-muted)';
  return (
    <span className="grid grid-cols-[52px_1fr_auto] items-baseline gap-x-3" title={`${sub}: ${money(w.usd)}; the stretch before: ${money(w.previous)}`}>
      <span className="fx-display text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--theme-text-secondary)]">{name}</span>
      <span className="text-right font-mono text-[13px] font-bold tabular-nums text-[var(--theme-text-primary)]">{money(w.usd)}</span>
      <span data-cost-trend={up ? 'up' : down ? 'down' : 'flat'} className="flex min-w-[58px] items-center justify-end gap-1 font-mono text-[11px] font-semibold tabular-nums" style={{ color: tone }}>
        {g === null ? <span className="font-normal text-[var(--theme-text-muted)]">no before</span> : (
          <>
            {(up || down) && <svg aria-hidden width="8" height="7" viewBox="0 0 8 7"><path d={up ? 'M4 0 8 7H0z' : 'M0 0h8L4 7z'} fill="currentColor" /></svg>}
            {up ? '+' : down ? '−' : ''}{Math.abs(g * 100) >= 999.5 ? '999+' : Math.round(Math.abs(g * 100))}%
          </>
        )}
      </span>
    </span>
  );
}

/**
 * What the factory spent this week, on the counters' tab: every floor together, nothing run outside the Factory. Each
 * run that ends having cost something, on whatever floor, rises over it ("+$0.42") and is added. Under the pointer:
 * today, the week and the month, each against the stretch before.
 */
export function FactoryCostCounter() {
  const cost = useFactoryCost((s) => s.cost), ticks = useFactoryCost((s) => s.ticks), drop = useFactoryCost((s) => s.drop);
  useEffect(() => watchCost(), []);
  const shown = useCountUp(cost ? cost.week.usd : null, 700);
  /* the spends fall out of the tab onto the floor: the tab is cut to its shape, so they are drawn over the page, under the figure */
  const figure = useRef<HTMLSpanElement>(null), [under, setUnder] = useState<{ right: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const r = ticks.length ? figure.current?.getBoundingClientRect() : null;
    setUnder(r ? { right: Math.max(4, window.innerWidth - r.right), top: r.bottom + 10 } : null);
  }, [ticks.length]);
  if (!cost) return null;
  const card = (
    <span className="flex w-[236px] flex-col gap-1.5 whitespace-normal">
      <span className="font-bold text-[var(--theme-text-primary)]">What the factory spent</span>
      <span className="flex flex-col gap-1">
        <Line name="Today" sub="Since midnight" w={cost.today} />
        <Line name="7 days" sub="The 6 days before, and today" w={cost.week} />
        <Line name="30 days" sub="The 29 days before, and today" w={cost.month} />
      </span>
      <span className="text-[10.5px] leading-snug text-[var(--theme-text-muted)]">Every floor: stations, Schedulers, zones' agents. Nothing run outside the Factory. Each against the same stretch just before, up to this hour.</span>
    </span>
  );
  return (
    <Tooltip placement="bottom" label={card}>
      <span tabIndex={0} data-factory-cost="" aria-label={`The factory spent ${money(cost.week.usd)} over 7 days, ${money(cost.today.usd)} today`}
        className="relative flex items-center gap-1.5 font-mono text-sm font-bold tabular-nums text-[var(--theme-text-primary)]">
        <span aria-hidden="true" className="fx-token grid h-[22px] w-[22px] flex-none place-items-center rounded-full" style={{ '--token': INK } as React.CSSProperties}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M14.8 9.2c-.5-1-1.500-1.500-2.800-1.500-1.700 0-3 .9-3 2.200 0 3 6 1.400 6 4.300 0 1.300-1.300 2.200-3 2.200-1.400 0-2.500-.6-3-1.600M12 6v1.700M12 16.300V18" /></svg>
        </span>
        <span ref={figure} className="relative">
          {money(shown ?? cost.week.usd)}
          <small className="ml-1 text-[10px] font-medium text-[var(--theme-text-secondary)]">7d</small>
          {under && createPortal(
            <span aria-hidden="true" className="pointer-events-none fixed z-[30] flex flex-col items-end" style={{ right: under.right, top: under.top }}>
              {/* those that come together fall one after the other */}
              {ticks.map((t, i) => (
                <span key={t.key} data-cost-tick="" onAnimationEnd={() => drop(t.key)} style={{ animationDelay: `${i * 160}ms` }}
                  className="cost-tick absolute right-0 top-0 whitespace-nowrap font-mono text-[12px] font-bold leading-none text-[var(--theme-warning)]">+{money(t.usd)}</span>
              ))}
            </span>, document.body)}
        </span>
      </span>
    </Tooltip>
  );
}
