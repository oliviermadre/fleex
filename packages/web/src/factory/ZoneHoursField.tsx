import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { cn } from '../lib/cn';
import { DAY_LABEL, WEEK_DAYS } from './timeRules';

const OPEN_DAY = '1'.repeat(24);
const ALWAYS = Array.from({ length: 7 }, () => OPEN_DAY);
const day = (open: (h: number) => boolean) => Array.from({ length: 24 }, (_, h) => (open(h) ? '1' : '0')).join('');
/** The presets, as weeks (Monday first). `Always open` is no hours at all. */
const PRESETS: { label: string; week: string[] | undefined }[] = [
  { label: 'Always open', week: undefined },
  { label: 'Office hours mon–fri 9–18', week: Array.from({ length: 7 }, (_, d) => (d < 5 ? day((h) => h >= 9 && h < 18) : day(() => false))) },
  { label: 'Closed at night', week: Array.from({ length: 7 }, () => day((h) => h >= 6 && h < 22)) },
];
export const TIME_ZONES = (() => { try { return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []; } catch { return []; } })();
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
/** A week all open is no hours: the zone is always open. */
const asHours = (week: string[]): string[] | undefined => (week.every((d) => d === OPEN_DAY) ? undefined : week);

/**
 * A zone's opening hours: a week of hours, green when tickets may leave by themselves, red when they stay. A drag paints
 * the hours it crosses with the colour opposite to the one it started on (or the paint chosen), and is saved once, when
 * the pointer is let go. A key on an hour turns that hour alone.
 */
export function ZoneHoursField({ hours, timezone, onChange }: { hours?: string[]; timezone: string; onChange: (next: { hours?: string[]; timezone?: string }) => void }) {
  const [paint, setPaint] = useState<'1' | '0' | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const drag = useRef<{ value: '1' | '0'; week: string[] } | null>(null);
  const week = draft ?? hours ?? ALWAYS;

  const set = (w: string[], d: number, h: number, v: string) => w.map((s, i) => (i === d ? s.slice(0, h) + v + s.slice(h + 1) : s));
  const paintAt = (d: number, h: number) => {
    const g = drag.current;
    if (!g || g.week[d]![h] === g.value) return;
    g.week = set(g.week, d, h, g.value);
    setDraft(g.week);
  };
  const start = (e: React.PointerEvent<HTMLButtonElement>, d: number, h: number) => {
    if (e.button > 0 || drag.current) return;   // the main button (or a touch) only, and one stroke at a time
    e.preventDefault();
    /* a touch captures the pointer to the hour it started on: let go of it, so that the hours it crosses hear it */
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const now = week[d]![h]!;
    drag.current = { value: paint ?? (now === '1' ? '0' : '1'), week: [...week] };
    paintAt(d, h);
  };
  useEffect(() => {
    const end = () => {
      const g = drag.current;
      if (!g) return;
      drag.current = null;
      setDraft(null);
      onChange({ hours: asHours(g.week), timezone });
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
  }, [onChange, timezone]);

  const paints: { value: '1' | '0'; label: string; tone: string }[] = [{ value: '1', label: 'Paint green', tone: 'var(--theme-success)' }, { value: '0', label: 'Paint red', tone: 'var(--theme-danger)' }];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => <Button key={p.label} size="sm" onClick={() => onChange({ hours: p.week, timezone })}>{p.label}</Button>)}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--theme-text-muted)]">
        <span>Drag over the hours.</span>
        {paints.map((p) => (
          <button key={p.value} type="button" aria-pressed={paint === p.value} onClick={() => setPaint(paint === p.value ? null : p.value)}
            className={cn('flex items-center gap-1 rounded-full border px-1.5 py-px', paint === p.value ? 'border-[var(--theme-text-secondary)] text-[var(--theme-text-primary)]' : 'border-[var(--theme-border)]')}>
            <span aria-hidden className="inline-block h-2 w-2 rounded-sm" style={{ background: p.tone }} />{p.label}
          </button>
        ))}
        {!paint && <span>(the opposite of the first hour you touch)</span>}
      </div>
      <div className="grid select-none grid-cols-[2rem_repeat(24,minmax(0,1fr))] gap-px touch-none" role="group" aria-label="Opening hours">
        <span />
        {Array.from({ length: 24 }, (_, h) => <span key={h} aria-hidden className="text-center font-mono text-[9px] leading-3 text-[var(--theme-text-muted)]">{h % 3 === 0 ? h : ''}</span>)}
        {WEEK_DAYS.map((wd, d) => (
          <div key={wd} className="contents">
            <span className="text-[10px] leading-4 text-[var(--theme-text-muted)]">{DAY_LABEL[wd]}</span>
            {Array.from({ length: 24 }, (_, h) => {
              const open = week[d]![h] === '1';
              return (
                <button key={h} type="button" aria-label={`${wd} ${hh(h)}`} aria-pressed={open} title={`${DAY_LABEL[wd]} ${hh(h)}–${hh(h + 1)} · ${open ? 'open' : 'closed'}`}
                  onPointerDown={(e) => start(e, d, h)} onPointerEnter={() => paintAt(d, h)}
                  onClick={(e) => { if (e.detail === 0) onChange({ hours: asHours(set(week, d, h, open ? '0' : '1')), timezone }); }}
                  className="h-4 min-w-0 rounded-[2px] outline-none focus-visible:ring-1 focus-visible:ring-[var(--theme-accent)]"
                  style={{ background: `color-mix(in srgb, ${open ? 'var(--theme-success)' : 'var(--theme-danger)'} ${open ? 55 : 70}%, transparent)` }} />
              );
            })}
          </div>
        ))}
      </div>
      <Select id="f-zone-tz" label="Time zone" value={timezone} onChange={(e) => onChange({ hours, timezone: e.target.value })} options={[...new Set([timezone, ...TIME_ZONES])].map((z) => ({ value: z, label: z }))} />
    </div>
  );
}
