import { useEffect, useMemo, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { MultiSelect } from '../components/ui/MultiSelect';
import { Select } from '../components/ui/Select';
import { useTicketStore } from '../stores/ticketStore';
import { useSettingsStore } from '../stores/settingsStore';
import { TagInput } from '../components/ui/TagInput';
import { cn } from '../lib/cn';
import { arity, blank, conditionsOf, FIELD_LABEL, FIELDS, incomplete, LINK_FIELD_LIST, opLabel, OPS_BY_FIELD, optionsFor, withOp } from './armRules';
import { contradiction, linkSentence, PR_GROUPS } from './linkRules';
import { DAY_LABEL, readClock, readDuration, TIME_FIELD_LIST, timeSentence, UNITS, validZone, WEEK_DAYS, writeClock } from './timeRules';
import type { FactoryView } from './renderer';
import { DX, DY, type ArmCondition, type ArmField, type ArmOp, type ArmSpec, type FactoryLayout, type TollMode } from './types';

const list = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);

/** Free text for one value of a Tag value condition (its key, what it is compared to): saved when left, or on Enter. */
function TextValues({ id, values, onCommit, label, placeholder }: { id: string; values: string[]; onCommit: (v: string[]) => void; label: string; placeholder: string }) {
  /* follows what is saved when it changes, not when the same values come back in a new array (a poll, a ticket that moves) */
  const saved = values.join(', ');
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  return (
    <Input id={id} aria-label={label} placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (list(draft).join() !== values.join()) onCommit(list(draft)); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

/** A chip that is on or off: the values of a repository condition, the ticks of a pull request condition. */
function Chip({ on, onClick, children, disabled }: { on: boolean; onClick?: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick}
      className={cn('rounded-full border px-2 py-0.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)] disabled:cursor-default disabled:opacity-60',
        on ? 'border-[var(--theme-accent)] bg-[color-mix(in_srgb,var(--theme-accent)_16%,transparent)] text-[var(--theme-text-primary)]' : 'border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:border-[var(--theme-border-input)]')}>
      {children}
    </button>
  );
}
const toggle = (values: string[], v: string) => (values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);
const Help = ({ children }: { children: React.ReactNode }) => <div className="text-[11px] text-[var(--theme-text-muted)]">{children}</div>;
/** A whole number, saved as it is typed; empty when it is not one. */
function Count({ id, value, label, onChange }: { id: string; value: string; label: string; onChange: (v: string) => void }) {
  return <Input id={id} aria-label={label} type="number" min={0} step={1} inputMode="numeric" placeholder="0" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />;
}

/** A time zone, by its IANA name: saved when left, if it is one the browser knows. */
function ZoneInput({ id, value, onCommit }: { id: string; value: string; onCommit: (tz: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const bad = !validZone(draft.trim());
  return (
    <div className="flex flex-col gap-1">
      <Input id={id} aria-label="Time zone" placeholder="Europe/Paris" value={draft} aria-invalid={bad} onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { const tz = draft.trim(); if (validZone(tz) && tz !== value) onCommit(tz); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      {bad && <div className="text-[11px] text-[var(--theme-warning)]">Not a time zone: use a name such as Europe/Paris or UTC.</div>}
    </div>
  );
}

/* a condition's fields are small, all of one height, and so are its keys */
const FIELD = 'h-7 w-full !px-2 !py-0 !text-xs', SQUARE = 'h-7 w-7 flex-none !p-0';
/**
 * What an arm takes: a list of conditions, all of which must hold. Each one is
 * a field, an operator the field makes sense with, and values picked from the
 * list of what that field can be whenever that list is finite.
 *
 * A condition that has nothing to compare to yet stays in this form only: the
 * floor is saved with the complete ones, so a half-filled row never changes
 * what the arm does.
 */
export function FactoryArmForm({ arm, view, layout, onChange, heading: ownHeading, any: ownAny = false, mode, onMode, links = true, compact = false }: {
  arm: ArmSpec; view: FactoryView; layout: FactoryLayout; onChange: (when: ArmCondition[]) => void;
  /** What the conditions are for, when it is not an arm that takes. */ heading?: string;
  /** One condition is enough (a toll), where an arm needs them all. */ any?: boolean;
  /** A toll: how it reads its conditions, and how that is changed. "Pass if" needs them all, as an arm does. */ mode?: TollMode; onMode?: (mode: TollMode) => void;
  /** Whether the links of the ticket are offered: not in a dispatch station, which cannot wait for GitHub. */ links?: boolean;
  /** A line of a table (a dispatch rule): no heading, no frame round a condition, and adding one is a key at the end of the last. */ compact?: boolean;
}) {
  const toll = mode !== undefined, pass = mode === 'pass';
  const any = toll ? !pass : ownAny;
  const heading = toll ? (pass ? 'Lets the ticket through when' : 'Then rejects the ticket when') : ownHeading ?? 'Takes a ticket when';
  const boards = useTicketStore((s) => s.boards);
  const repos = useSettingsStore((s) => (s.settings as { resolvedRepositories?: string[] } | null)?.resolvedRepositories) ?? [];
  const saved = conditionsOf(arm), savedKey = JSON.stringify(saved);
  const [rows, setRows] = useState<ArmCondition[]>(saved);
  /* follow the floor when it changes under the form (an undo, another tab), unless that is just this form's own save coming back */
  useEffect(() => { setRows((cur) => (JSON.stringify(cur.filter((c) => !incomplete(c))) === savedKey ? cur : (JSON.parse(savedKey) as ArmCondition[]))); }, [savedKey]);

  const src = view.at(arm.x - DX[arm.dir], arm.y - DY[arm.dir]);
  const source = useMemo(() => (src?.kind === 'station' ? src.outcomes : []), [src]);
  const ctx = useMemo(() => ({ boards: boards.map((b) => ({ id: b.id, name: b.name })), layout, source, repos }), [boards, layout, source, repos]);
  /* how long a ticket has waited is known where it stands: an arm reads it, a toll (it sees tickets go by) and a dispatch station (it decides at once) do not */
  const timeFields = TIME_FIELD_LIST.filter((f) => f !== 'waited' || (!toll && links));
  const fieldOptions = [...FIELDS.map((f) => ({ value: f, label: FIELD_LABEL[f], ...(links ? { group: 'Ticket' } : {}) })), ...(links ? LINK_FIELD_LIST.map((f) => ({ value: f, label: FIELD_LABEL[f], group: 'Links of the ticket' })) : []),
    ...timeFields.map((f) => ({ value: f, label: FIELD_LABEL[f], ...(links ? { group: 'Time' } : {}) }))];
  const nIncomplete = rows.filter(incomplete).length;

  const commit = (next: ArmCondition[]) => {
    setRows(next);
    const complete = next.filter((c) => !incomplete(c));
    if (JSON.stringify(complete) !== savedKey) onChange(complete);
  };
  const patch = (i: number, c: ArmCondition) => commit(rows.map((r, k) => (k === i ? c : r)));
  /* a field already used is still offered: "priority at least High" and "priority is not Urgent" go together */
  const add = () => commit([...rows, blank(src?.kind === 'station' && !rows.some((r) => r.field === 'outcome') ? 'outcome' : 'type')]);

  return (
    <div className={cn('flex flex-col', compact ? 'gap-1' : 'gap-2')}>
      {toll && onMode && (
        <div role="radiogroup" aria-label="Mode" className="grid grid-cols-2 gap-1 rounded-md border border-[var(--theme-border)] p-0.5">
          {(['reject', 'pass'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => onMode(m)}
              className={cn('rounded px-2 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]', mode === m ? 'bg-[var(--theme-bg-hover)] text-[var(--theme-text-primary)]' : 'text-[var(--theme-text-secondary)]')}>
              {m === 'reject' ? 'Reject if' : 'Pass if'}
            </button>
          ))}
        </div>
      )}
      {!compact && <div className="text-xs font-medium text-[var(--theme-text-secondary)]">{heading}</div>}
      {compact && rows.length === 0 && (
        <div className="flex h-7 items-center justify-between gap-1.5">
          <span className="text-xs italic text-[var(--theme-text-muted)]">no condition: anything</span>
          <Button size="sm" variant="ghost" className={SQUARE} aria-label="Add a condition" title="Add a condition" onClick={add}>+</Button>
        </div>
      )}
      {!compact && rows.length === 0 && <p className="text-xs text-[var(--theme-text-muted)]">{toll ? (pass ? 'No condition: every ticket goes through.' : 'No condition: it rejects nothing, every ticket goes on.') : any ? 'No condition: it rejects nothing, every ticket goes on.' : 'No condition: it takes anything, or what the conditions of the arms next to it leave.'}</p>}
      {rows.map((c, i) => {
        const options = optionsFor(c.field, c.op, ctx), n = arity(c.field, c.op), label = (v: string) => options?.find((o) => o.value === v)?.label ?? v;
        const pick = (id: string, value: string, set: (v: string) => void, what: string) => (
          <Select className={FIELD} id={id} aria-label={what} value={value} onChange={(e) => set(e.target.value)}
            options={[{ value: '', label: 'choose' }, ...(options ?? []), ...(value && !options?.some((o) => o.value === value) ? [{ value, label: value }] : [])]} />
        );
        return (
          <div key={i} className={cn('flex flex-col gap-1.5', !compact && 'rounded-md border border-[var(--theme-border)] p-2')} role="group" aria-label={`Condition ${i + 1}`}>
            <div className="flex items-start gap-1.5">
              {i > 0 && <span className="mt-2 flex-none text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">{any ? 'or' : 'and'}</span>}
              {/* what it looks at, how it compares, and what to: one line where there is room, wrapping where there is not;
                  what takes more than a field (days and hours, a PR's states, repositories) goes under it */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <div className="min-w-[5.5rem] flex-1">
                  <Select className={FIELD} id={`f-cond-field-${i}`} aria-label="What the arm looks at" value={c.field} onChange={(e) => patch(i, blank(e.target.value as ArmField))} options={fieldOptions} />
                </div>
                {n !== 'duration' && <div className="min-w-[5.5rem] flex-1"><Select className={FIELD} id={`f-cond-op-${i}`} aria-label="How it compares" value={c.op} onChange={(e) => patch(i, withOp(c, e.target.value as ArmOp))} options={OPS_BY_FIELD[c.field].map((op) => ({ value: op, label: opLabel(c.field, op) }))} /></div>}
                {n === 'one' && <div className="min-w-[7rem] flex-[1.4]">{pick(`f-cond-value-${i}`, c.values[0] ?? '', (v) => patch(i, { ...c, values: v ? [v] : [] }), 'Compared to')}</div>}
                {n === 'count' && <div className="min-w-[6rem] flex-1"><Count id={`f-cond-count-${i}`} label="Compared to" value={c.values[0] ?? ''} onChange={(v) => patch(i, { ...c, values: v ? [v] : [] })} /></div>}
                {c.field !== 'repo' && n === 'many' && options && <div className="flex min-w-[7rem] flex-[1.4] items-center gap-2"><MultiSelect label={FIELD_LABEL[c.field]} allLabel={options.length ? 'Choose' : 'Nothing to choose from yet'} values={c.values} options={options} onChange={(values) => patch(i, { ...c, values })} searchable={options.length > 8} />{c.values.length > 0 && <span className="min-w-0 truncate text-[11px] text-[var(--theme-text-secondary)]" title={c.values.map(label).join(', ')}>{c.values.map(label).join(c.op === 'is_not' ? ', nor ' : ' or ')}</span>}</div>}
                {n === 'many' && !options && <div className="min-w-[7rem] flex-[1.4]"><TagInput id={`f-cond-values-${i}`} ariaLabel="Values" tags={c.values} onChange={(values) => patch(i, { ...c, values })} placeholder="a tag, or key:value" commitOnBlur /></div>}
              </div>
              <Button size="sm" variant="ghost" className={SQUARE} aria-label={`Remove condition ${i + 1}`} title="Remove this condition" onClick={() => commit(rows.filter((_, k) => k !== i))}>×</Button>
              {compact && (i === rows.length - 1
                ? <Button size="sm" variant="ghost" className={SQUARE} aria-label="Add a condition" title="Add a condition: all must hold" onClick={add}>+</Button>
                : <span aria-hidden className="w-7 flex-none" />)}
            </div>
            {n === 'duration' && (() => {
              const d = readDuration(c.values[0]);
              return (
                <>
                  <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-1.5">
                    <span className="text-xs text-[var(--theme-text-secondary)]">at least</span>
                    <Count id={`f-cond-wait-${i}`} label="How long" value={d.n} onChange={(v) => patch(i, { ...c, values: [`${v}${d.unit}`] })} />
                    <Select id={`f-cond-unit-${i}`} aria-label="Unit" value={d.unit} onChange={(e) => patch(i, { ...c, values: [`${d.n}${e.target.value}`] })} options={UNITS.map((u) => ({ value: u.value, label: u.label }))} />
                  </div>
                  <Help>Counted from when the ticket came to stand where the arm takes it: when it entered the zone, or when the station was done with it. The arm leaves it there until then.</Help>
                </>
              );
            })()}
            {n === 'clock' && (() => {
              const w = readClock(c.values), set = (next: Partial<typeof w>) => patch(i, { ...c, values: writeClock({ ...w, ...next }) });
              return (
                <>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
                    {WEEK_DAYS.map((d) => <Chip key={d} on={w.days.includes(d)} onClick={() => set({ days: WEEK_DAYS.filter((x) => (x === d ? !w.days.includes(d) : w.days.includes(x))) })}>{DAY_LABEL[d]}</Chip>)}
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                    <Input id={`f-cond-open-${i}`} aria-label="From" type="time" value={w.from} onChange={(e) => set({ from: e.target.value })} />
                    <span className="text-xs text-[var(--theme-text-muted)]">to</span>
                    <Input id={`f-cond-shut-${i}`} aria-label="To" type="time" value={w.to} onChange={(e) => set({ to: e.target.value })} />
                  </div>
                  <ZoneInput id={`f-cond-tz-${i}`} value={w.tz} onCommit={(tz) => set({ tz })} />
                  <div className="text-[11px] text-[var(--theme-text-secondary)]">{timeSentence(c)}</div>
                  <Help>{w.from === w.to ? 'The same hour twice: the whole day.' : w.from > w.to ? 'It shuts before it opens: the window runs past midnight, and belongs to the day it opened on.' : 'From the first hour, up to the second, not included.'}{toll || !links ? '' : ' Outside it, the ticket waits where it is.'}</Help>
                </>
              );
            })()}
            {c.field === 'repo' && n === 'many' && (
              <>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Repositories">
                  {(options ?? []).map((o) => <Chip key={o.value} on={c.values.includes(o.value)} onClick={() => patch(i, { ...c, values: toggle(c.values, o.value) })}>{o.label}</Chip>)}
                  {!repos.length && <Chip on={false} disabled>Nothing to choose from yet</Chip>}
                </div>
                {c.values.length > 0 && <div className="text-[11px] text-[var(--theme-text-secondary)]">{c.values.map(label).join(c.op === 'any_of' ? ' or ' : c.op === 'none_of' ? ', nor ' : ' and ')}</div>}
              </>
            )}
            {n === 'tokens' && (() => {
              const clash = contradiction(c.values);
              return (
                <>
                  {PR_GROUPS.map((g) => (
                    <div key={g.label} className="flex flex-wrap items-center gap-1" role="group" aria-label={g.label}>
                      <span className="w-12 flex-none text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">{g.label}</span>
                      {g.tokens.map((t) => <Chip key={t.value} on={c.values.includes(t.value)} onClick={() => patch(i, { ...c, values: toggle(c.values, t.value) })}>{t.chip}</Chip>)}
                    </div>
                  ))}
                  <div className="text-[11px] text-[var(--theme-text-secondary)]">{linkSentence(c)}</div>
                  {clash && <div className="text-[11px] text-[var(--theme-warning)]" role="status">No PR can be both {clash[0]} and {clash[1]}: this condition never holds. It is saved anyway.</div>}
                  {c.values.some((v) => v.startsWith('merge_')) && <Help>The merge state is read on GitHub. While GitHub computes it, the ticket waits.</Help>}
                </>
              );
            })()}
            {n === 'count2' && (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                <Count id={`f-cond-from-${i}`} label="From" value={c.values[0] ?? ''} onChange={(v) => patch(i, { ...c, values: [v, c.values[1] ?? ''] })} />
                <span className="text-xs text-[var(--theme-text-muted)]">and</span>
                <Count id={`f-cond-to-${i}`} label="To" value={c.values[1] ?? ''} onChange={(v) => patch(i, { ...c, values: [c.values[0] ?? '', v] })} />
              </div>
            )}
            {c.field === 'prcount' && <Help>Counts open PRs, drafts included. Merged and closed PRs are not counted.</Help>}
            {(c.field === 'issue' || c.field === 'slack') && <Help>Only whether the ticket has the link. An item (not a ticket) never has one.</Help>}
            {/* tags, one chip each: added on Enter, a comma or a space, or when the field is left; saved at once */}
            {n === 'keyed' && (
              <div className="grid grid-cols-2 gap-1.5">
                <TextValues id={`f-cond-key-${i}`} label="Key" placeholder="key, such as passes" values={c.values[0] ? [c.values[0]] : []} onCommit={(v) => patch(i, { ...c, values: [(v[0] ?? '').replace(/:.*$/, ''), c.values[1] ?? ''] })} />
                <TextValues id={`f-cond-keyval-${i}`} label="Compared to" placeholder="a value, such as 3" values={c.values[1] ? [c.values[1]] : []} onCommit={(v) => patch(i, { ...c, values: [c.values[0] ?? '', v[0] ?? ''] })} />
              </div>
            )}
            {n === 'two' && (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                {pick(`f-cond-from-${i}`, c.values[0] ?? '', (v) => patch(i, { ...c, values: [v, c.values[1] ?? ''] }), 'From')}
                <span className="text-xs text-[var(--theme-text-muted)]">and</span>
                {pick(`f-cond-to-${i}`, c.values[1] ?? '', (v) => patch(i, { ...c, values: [c.values[0] ?? '', v] }), 'To')}
              </div>
            )}
            {incomplete(c) && <div className="text-[11px] text-[var(--theme-warning)]">{n === 'duration' ? 'Give a duration' : n === 'clock' ? 'Choose at least one day, two hours and a time zone' : 'Choose what to compare to'}: until then this condition is not applied.</div>}
            {c.field === 'tagkey' && <div className="text-[11px] text-[var(--theme-text-muted)]">The value of a tag written key:value. Compared as numbers when both are; a ticket without that key counts as 0.</div>}
            {(c.field === 'complexity' && c.op !== 'is' && c.op !== 'is_not') && <div className="text-[11px] text-[var(--theme-text-muted)]">A ticket that is not estimated is neither above nor below: it does not pass.</div>}
          </div>
        );
      })}
      {!compact && <div><Button size="sm" onClick={add}>Add a condition</Button></div>}
      {nIncomplete > 0 && <p className="text-xs text-[var(--theme-warning)]">{nIncomplete} incomplete condition(s) are kept in this form only: the floor is saved without them.</p>}
      {toll && pass && <p className="text-xs text-[var(--theme-text-muted)]">All the conditions must hold for the ticket to go through. Otherwise it is rejected.</p>}
      {!compact && (!toll || !pass) && rows.length > 1 && <p className="text-xs text-[var(--theme-text-muted)]">{any ? 'One condition that holds is enough to reject the ticket.' : 'All the conditions must hold. For "either this or that", use one arm for each.'}</p>}
    </div>
  );
}
