import { useEffect, useRef, useState } from 'react';
import { Tooltip } from '../components/ui/Tooltip';
import { cn } from '../lib/cn';
import { HAZARD, HAZARD_INK } from './FactoryBuildFrame';
import { HUD_EDGE, SHEEN } from './FactoryConsole';
import { FRAME } from './FactoryFloorFrame';
import { shadowInk, useLightTheme } from './FactoryHudShadow';
import { reduced, useCountUp } from './useCountUp';

/**
 * What the Factory's top bar held, as overlays on the floor (picked on `docs/factory/hud-overlay.html`): the counters
 * top right, on a tab hung in the corner, and the strip over the command card that holds the emergency stop and the
 * switch that puts the console away.
 */

export interface Counts { tickets: number; items: number; running: number; maxRunning: number; runsHour: number; maxRunsHour: number; waiting: number }

const ICON = {
  ticket: <path d="M3 8a2 2 0 0 0 0 8v3h18v-3a2 2 0 0 1 0-8V5H3zM14 6v12" />,
  item: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  running: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l6-3.5z" fill="currentColor" /></>,
  runs: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  waiting: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
} as const;
/*
 * each counter its own ink, as resources are told apart in a game; the one that waits for you in the warning colour.
 * The theme's tints, which are dark enough on a light floor and bright enough on a dark one, and a halo of the floor's
 * own colour rather than a black shadow (which smears on a light floor).
 */
const INK: Record<keyof typeof ICON, string> = { ticket: 'var(--tint-purple-text)', item: 'var(--tint-blue-text)', running: 'var(--tint-green-text)', runs: 'var(--tint-orange-text)', waiting: 'var(--theme-warning)' };

/**
 * What a counter's change shows, as a resource gained in a game: the real gap ("+3" when three tickets come at once),
 * up or down. Nothing when the figure first shows (no previous value) or did not move. The minus is a true minus (U+2212).
 */
export function counterDelta(prev: number | undefined, next: number): { text: string; tone: 'up' | 'down' } | null {
  if (prev === undefined || prev === next) return null;
  return next > prev ? { text: `+${next - prev}`, tone: 'up' } : { text: `\u2212${prev - next}`, tone: 'down' };
}

const DELTA_INK = { up: 'var(--theme-success)', down: 'var(--theme-text-muted)' } as const;

/**
 * The delta a counter shows on its last change, until its rise ends: a new change replaces it (a fresh key restarts the
 * animation) rather than piling up. None for who asked for less motion.
 */
function useCounterDelta(value: number) {
  const prev = useRef<number | undefined>(undefined), seq = useRef(0);
  const [delta, setDelta] = useState<{ text: string; tone: 'up' | 'down'; key: number } | null>(null);
  useEffect(() => {
    const d = counterDelta(prev.current, value);
    prev.current = value;
    if (d && !reduced()) setDelta({ ...d, key: ++seq.current });
  }, [value]);
  return [delta, () => setDelta(null)] as const;
}

/** How full a counter with a ceiling is, 0 to 1, and the colour that says it: its own ink, the warning from 70%, the danger when full. */
export function gaugeOf(value: number, of: number, ink: string): { fill: number; color: string } {
  const fill = of > 0 ? Math.max(0, Math.min(1, value / of)) : 0;
  return { fill, color: fill >= 1 ? 'var(--theme-danger)' : fill >= 0.7 ? 'var(--theme-warning)' : ink };
}

/**
 * One counter, as a resource in a game: its icon on a small token in its own ink (a cap in relief, the only raised
 * thing here), its figure bare on the tab. One with a ceiling draws how near it is in a thin line under its figure;
 * the one that waits for someone lights its token.
 */
function Counter({ icon, name, label, value, of, hot }: { icon: keyof typeof ICON; name: string; label: string; value: number; of?: number; hot?: boolean }) {
  const shown = useCountUp(value) ?? value, [delta, clear] = useCounterDelta(value);
  const gauge = of !== undefined ? gaugeOf(value, of, INK[icon]) : null;
  return (
    <Tooltip placement="bottom" label={<span className="flex flex-col gap-1"><span className="font-bold text-[var(--theme-text-primary)]">{name}</span><span className="text-[var(--theme-text-secondary)]">{label}</span></span>}>
      <span tabIndex={0} aria-label={label} className={cn('relative flex items-center gap-1.5 font-mono text-sm font-bold tabular-nums', hot ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-primary)]')}>
        <span aria-hidden="true" data-counter-token="" className={cn('fx-token grid h-[22px] w-[22px] flex-none place-items-center rounded-full', hot && 'fx-led')} style={{ '--token': INK[icon], '--led': INK[icon] } as React.CSSProperties}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={INK[icon]} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ color: INK[icon] }}>{ICON[icon]}</svg>
        </span>
        <span className="relative">
          {Math.round(shown)}
          {delta && (
            <span key={delta.key} aria-hidden="true" data-counter-delta={delta.tone} onAnimationEnd={clear} style={{ color: DELTA_INK[delta.tone] }}
              className="counter-delta pointer-events-none absolute left-full top-[-4px] ml-px whitespace-nowrap font-mono text-[10px] font-bold leading-none">{delta.text}</span>
          )}
        </span>
        {of !== undefined && <small className="text-[11px] font-medium text-[var(--theme-text-secondary)]">/{of}</small>}
        {gauge && (
          <span aria-hidden="true" data-counter-gauge="" className="absolute -bottom-[3px] left-[28px] right-0 h-[2px] overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--theme-text-primary)_10%,transparent)]">
            <span className="block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${gauge.fill * 100}%`, background: gauge.color }} />
          </span>
        )}
      </span>
    </Tooltip>
  );
}

/**
 * The counters' tab: as tall as the floor's, and a narrow column down the right edge of the view, deeper by `drop`.
 * `drop` is the cut's own height: the column's corner is cut from the very foot of the tab, with no upright stretch of
 * line between the two.
 */
export const COUNTERS_NOTCH = { height: 38, cut: 14, column: 28, drop: 14 } as const;

/**
 * The counters' tab as a shape: flush with the top and the right of the view, its lower left corner cut; along the
 * right edge a column hangs lower, its own lower left corner cut, as the console's side blocks stand over its middle.
 */
export function countersNotchShape(height: number = COUNTERS_NOTCH.height, column: number = COUNTERS_NOTCH.column, cut: number = COUNTERS_NOTCH.cut): string {
  const R = (n: number) => `calc(100% - ${n}px)`;
  return `polygon(0 0, 100% 0, 100% 100%, ${R(column - cut)} 100%, ${R(column)} ${R(cut)}, ${R(column)} ${height}px, ${cut}px ${height}px, 0 ${height - cut}px)`;
}

/**
 * The factory's counters (every floor's), the way a game shows its resources, on a tab hung in the top right corner of the view: its
 * line, in the floor's colour (`edge`), runs along its left side and its foot and meets the floor's frame at the
 * view's edges. Without a floor colour (a factory of one floor), the console's own edge colour.
 */
export function FactoryCounters({ c, edge, cost }: { c: Counts; edge?: string | null; /** What the factory spent, beside what waits for you (`FactoryCostCounter`). */ cost?: React.ReactNode }) {
  const light = useLightTheme(), N = COUNTERS_NOTCH, clip = countersNotchShape();
  return (
    <div className="pointer-events-auto absolute right-0 top-0 z-[5]" style={{ height: N.height + N.drop }} data-counters-notch="">
      {/* its shadow on the floor, as the floor's tab casts one */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{ filter: `blur(${light ? 8 : 10}px)`, opacity: light ? (edge ? 0.45 : 0.32) : 0.9, transform: 'translateY(5px)' }}>
        <div className="absolute inset-0" style={{ clipPath: clip, background: shadowInk(edge) }} />
      </div>
      <div className="relative h-full" data-edge={edge ?? 'none'} style={{ clipPath: clip, background: edge ?? HUD_EDGE }}>
        <div className="h-full bg-[var(--theme-bg-surface)]" style={{ margin: `0 0 ${FRAME}px ${FRAME}px`, height: `calc(100% - ${FRAME}px)`, clipPath: countersNotchShape(N.height - FRAME, N.column - FRAME, N.cut - 1), backgroundImage: SHEEN }}>
          <div className="fx-engraved-row flex items-center gap-[22px]" style={{ height: N.height - FRAME, paddingLeft: N.cut + 12, paddingRight: 16 }} aria-label="Factory counters">
            <Counter icon="ticket" name="Tickets in the factory" value={c.tickets} label={`${c.tickets} ticket${c.tickets === 1 ? '' : 's'} in the factory`} />
            <Counter icon="item" name="Items" value={c.items} label={`${c.items} item${c.items === 1 ? '' : 's'} in the factory (mail, messages, notifications)`} />
            <Counter icon="running" name="Runs in progress / max" value={c.running} of={c.maxRunning} label={`${c.running} run${c.running === 1 ? '' : 's'} in progress, ${c.maxRunning} at most at once`} />
            <Counter icon="runs" name="Runs this hour / max" value={c.runsHour} of={c.maxRunsHour} label={`${c.runsHour} run${c.runsHour === 1 ? '' : 's'} started this hour, ${c.maxRunsHour} at most per hour`} />
            {cost}
            <Counter icon="waiting" name="Waiting for you" value={c.waiting} hot={c.waiting > 0} label={c.waiting ? `${c.waiting} wait${c.waiting === 1 ? 's' : ''} for you: the list top left, N goes through them` : 'Nothing waits for you'} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** How long the stop is held before the floor stops: a stray click does nothing. */
export const HOLD_MS = 1000;

const chip = 'fx-key fx-key-sm relative flex h-[26px] items-center gap-1.5 overflow-hidden rounded-md border px-2.5 font-mono text-[11px] font-semibold';
const plainChip = 'border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]';
/* the stop is a red cap on a red skirt, and its press is haloed in red: an emergency button, not one key among others */
const STOP_KEY = { '--key-edge': 'color-mix(in srgb, var(--theme-danger) 62%, black)', '--key-halo': 'var(--theme-danger)', '--lit': 'var(--theme-danger)' } as React.CSSProperties;

/**
 * The emergency stop, as a button of the strip: a red power sign and a hazard edge. Held for a second, it stops the
 * floor (a red fill runs across it meanwhile; let go before, nothing happens). Stopped, it is a plain click to restart.
 * Space or Enter held do the same as the pointer.
 */
export function StopChip({ halted, onHalt }: { halted: boolean; onHalt: (on: boolean) => void }) {
  const [held, setHeld] = useState(0);
  const timer = useRef<{ raf: number; t0: number } | null>(null);
  const stop = () => { if (timer.current) cancelAnimationFrame(timer.current.raf); timer.current = null; setHeld(0); };
  useEffect(() => stop, []);
  const start = () => {
    if (halted || timer.current) return;
    const t0 = performance.now();
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / HOLD_MS);
      setHeld(p);
      if (p >= 1) { stop(); onHalt(true); return; }
      timer.current = { raf: requestAnimationFrame(step), t0 };
    };
    timer.current = { raf: requestAnimationFrame(step), t0 };
  };
  if (halted) {
    return (
      <button type="button" style={STOP_KEY} className={cn(chip, 'fx-lit border-[var(--theme-danger)] bg-[color-mix(in_srgb,var(--theme-danger)_22%,var(--theme-bg-surface))] text-[var(--theme-text-primary)]')}
        onClick={() => onHalt(false)} title="The floor is stopped. Restart it: belts, arms and stations carry on from where they stood; the runs that were cut start again">
        Stopped
        <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7z" fill="var(--theme-success)" /></svg>
        <span className="text-[var(--theme-success)]">Restart</span>
      </button>
    );
  }
  return (
    <button type="button" style={STOP_KEY} className={cn(chip, 'border-[color-mix(in_srgb,var(--theme-danger)_55%,var(--theme-border-input))] bg-[color-mix(in_srgb,var(--theme-danger)_12%,var(--theme-bg-overlay))] pl-3.5')} aria-label="Emergency stop: hold to stop the floor"
      title="Emergency stop: hold for a second. Every belt, arm and station stops at once, and the runs in progress are cut; they start again when the floor is restarted"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); start(); }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } }} onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') stop(); }}
      onClick={(e) => e.preventDefault()}>
      <span className="absolute inset-y-0 left-0 w-[5px]" style={{ background: `repeating-linear-gradient(-45deg, ${HAZARD} 0 3px, ${HAZARD_INK} 3px 6px)` }} aria-hidden="true" />
      <span className="absolute inset-y-0 left-0 bg-[color-mix(in_srgb,var(--theme-danger)_40%,transparent)]" style={{ width: `${held * 100}%` }} data-testid="stop-fill" aria-hidden="true" />
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--theme-danger)" strokeWidth="2.6" strokeLinecap="round" className="relative" aria-hidden="true"><path d="M12 3v8" /><path d="M6.3 7.5a8 8 0 1 0 11.4 0" /></svg>
      <span className="relative text-[var(--theme-danger)]">Stop</span>
      <span className="relative font-medium text-[var(--theme-text-muted)]">hold</span>
    </button>
  );
}

/** The strip over the command card: the stop, the switch that puts the console away (U), and the main menu (Esc), last. */
export function ConsoleStrip({ halted, onHalt, hidden, onHide, onMenu, className }: { halted: boolean; onHalt: (on: boolean) => void; hidden: boolean; onHide: () => void; onMenu: () => void; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2 rounded-t-lg border border-b-0 border-[var(--theme-border)] bg-[var(--theme-bg-surface)] px-2 pb-2 pt-1.5', className)} role="toolbar" aria-label="Floor controls">
      <StopChip halted={halted} onHalt={onHalt} />
      <button type="button" onClick={onHide} aria-expanded={!hidden} aria-label={hidden ? 'Show the console' : 'Hide the console'} className={cn(chip, plainChip)}
        title={hidden ? 'Bring the console back (U)' : 'Hide the console and give the floor the whole page (U). The keys of the command card still work.'}>
        <kbd className="font-mono">U</kbd>{hidden ? 'show' : 'hide'}
      </button>
      <button type="button" onClick={onMenu} aria-haspopup="dialog" className={cn(chip, plainChip)}
        title="Main menu: every other place of Fleex (Esc, when nothing on the floor is selected)">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        Menu
      </button>
    </div>
  );
}
