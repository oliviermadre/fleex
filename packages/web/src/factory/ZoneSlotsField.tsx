import { useEffect, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { cn } from '../lib/cn';
import { CommitInput } from './FactoryMachinePopup';
import { FIcon } from './icons';
import { DAY_LABEL, WEEK_DAYS } from './timeRules';
import type { Weekday, ZoneBatch, ZoneSlot } from './types';

const LOT_SIZE_MAX = 200;
const EVERY = Array.from({ length: 12 }, (_, i) => i + 1);

/** A cron slot's five fields, saved when the field is left. */
function CronSlot({ cron, index, onCommit }: { cron: string; index: number; onCommit: (cron: string) => void }) {
  const [draft, setDraft] = useState(cron);
  useEffect(() => setDraft(cron), [cron]);
  const commit = () => { const v = draft.trim(); if (v && v !== cron) onCommit(v); else setDraft(cron); };
  return <Input id={`f-slot-${index}-cron`} aria-label="Cron (minute hour day month weekday)" value={draft} className="font-mono" onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

/** The weekdays of an `at` slot: none said is every day; the last one left cannot be turned off. */
function Days({ days, onChange }: { days: Weekday[] | undefined; onChange: (days: Weekday[] | undefined) => void }) {
  const on = new Set<Weekday>(days?.length ? days : WEEK_DAYS);
  const flip = (d: Weekday) => {
    const next = WEEK_DAYS.filter((w) => (w === d ? !on.has(w) : on.has(w)));
    if (!next.length) return;
    onChange(next.length === 7 ? undefined : next);
  };
  return (
    <span className="flex flex-wrap gap-0.5" role="group" aria-label="On days">
      {WEEK_DAYS.map((d) => (
        <button key={d} type="button" aria-pressed={on.has(d)} onClick={() => flip(d)}
          className={cn('rounded border px-1 py-px text-[10.5px]', on.has(d) ? 'border-[var(--mc,var(--theme-accent))] bg-[color-mix(in_srgb,var(--mc,var(--theme-accent))_14%,transparent)]' : 'border-[var(--theme-border)] text-[var(--theme-text-muted)]')}>
          {DAY_LABEL[d]}
        </button>
      ))}
    </span>
  );
}

/**
 * When a lot forms: from a number of tickets waiting (none when empty), and at each of a list of slots (a time on some
 * days, every N hours from midnight, or a cron), whichever comes first.
 */
export function ZoneSlotsField({ batch, onChange }: { batch: ZoneBatch; onChange: (b: ZoneBatch) => void }) {
  const slots = batch.slots ?? [];
  const save = (next: ZoneSlot[]) => { const { slots: _s, ...rest } = batch; onChange(next.length ? { ...rest, slots: next } : rest); };
  const put = (i: number, s: ZoneSlot) => save(slots.map((x, j) => (j === i ? s : x)));
  return (
    <div className="flex flex-col gap-2">
      <CommitInput id="f-lot-size" label="From this many tickets waiting (empty: no threshold)" value={batch.size ? String(batch.size) : ''}
        onCommit={(v) => { const n = Math.floor(Number(v)); const { size: _n, ...rest } = batch; onChange(v.trim() && n >= 1 ? { ...rest, size: Math.min(LOT_SIZE_MAX, n) } : rest); }} />
      <ul className="flex flex-col gap-1.5" aria-label="Slots">
        {slots.map((s, i) => (
          <li key={i} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--theme-border)] px-2 py-1.5 text-xs">
            {s.kind === 'at' && (
              <>
                <span className="text-[var(--theme-text-muted)]">At</span>
                <Input id={`f-slot-${i}-time`} type="time" aria-label="Time" value={s.time} className="w-28" onChange={(e) => { if (/^\d\d:\d\d$/.test(e.target.value)) put(i, { ...s, time: e.target.value }); }} />
                <Days days={s.days} onChange={(days) => { const { days: _d, ...rest } = s; put(i, days ? { ...rest, days } : rest); }} />
              </>
            )}
            {s.kind === 'every' && (
              <>
                <span className="text-[var(--theme-text-muted)]">Every</span>
                <Select id={`f-slot-${i}-every`} aria-label="Hours" value={String(s.hours)} onChange={(e) => put(i, { kind: 'every', hours: Number(e.target.value) })} options={EVERY.map((n) => ({ value: String(n), label: `${n} h` }))} />
                <span className="text-[var(--theme-text-muted)]">from midnight</span>
              </>
            )}
            {s.kind === 'cron' && (
              <>
                <span className="text-[var(--theme-text-muted)]">Cron</span>
                <span className="min-w-0 flex-1"><CronSlot cron={s.cron} index={i} onCommit={(cron) => put(i, { kind: 'cron', cron })} /></span>
              </>
            )}
            <button type="button" aria-label="Remove this slot" title="Remove this slot" onClick={() => save(slots.filter((_, j) => j !== i))} className="ml-auto text-[var(--theme-text-muted)] hover:text-[var(--theme-danger)]"><FIcon name="trash" size={14} /></button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => save([...slots, { kind: 'at', time: '18:00' }])}>+ At a time, on days</Button>
        <Button size="sm" onClick={() => save([...slots, { kind: 'every', hours: 2 }])}>+ Every N hours</Button>
        <Button size="sm" onClick={() => save([...slots, { kind: 'cron', cron: '0 9 * * 1' }])}>+ Cron</Button>
      </div>
    </div>
  );
}
