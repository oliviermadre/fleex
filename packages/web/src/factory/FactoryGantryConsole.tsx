import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { cn } from '../lib/cn';
import { useTicketStore } from '../stores/ticketStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useFactoryStore } from './factoryStore';
import type { FactoryView } from './renderer';
import { CloseButton, FactoryConsolePopup, Plate, SectionHead } from './FactoryConsolePopup';
import { FactoryArmForm } from './FactoryArmForm';
import { CommitInput } from './FactoryMachinePopup';
import { FIcon } from './icons';
import {
  blankOp, choicesFor, incompleteOp, opText, plateLines, REPO_OP_LABEL, REPO_OPS, SET_FIELD_ICON, SET_FIELD_LABEL, SET_FIELDS, TAG_OP_HINT, TAG_OP_LABEL,
  type AnyField, type Choice, type SetOp,
} from './setOps';
import { TAG_OPS } from './tags';
import { DX, DY, type BeltSpec, type Dir, type MachineSpec } from './types';

/**
 * A Set gantry or a toll, opened from the floor: the console of a station, for a machine that has no run. Its plate,
 * then what it does as a line of steps, one tile a step, each with its icon and its value chosen as chips where the
 * choice is short; a toolbox of what can be added; and, beside, the plate it carries on the floor, as it reads there,
 * and for a toll what it rejects and to which side, drawn as the two ways across the belt.
 */
const SIDE = ['east', 'south', 'west', 'north'] as const;
const ARROW = ['→', '↓', '←', '↑'] as const;
/** A choice this short is chips; a longer one (complexity, a board) is a list. */
const CHIPS_UP_TO = 8;

const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('flex min-w-0 flex-col gap-3 fx-card rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg-base)]/40 p-3.5', className)}>{children}</div>
);
const Hint = ({ children }: { children: ReactNode }) => <p className="text-xs text-[var(--theme-text-muted)]">{children}</p>;

/** A short choice, as pills: a radio group. */
function Chips({ label, value, options, onChange }: { label: string; value: string; options: Choice[]; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className={cn('fx-display rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]',
              on ? 'border-[var(--mc)] bg-[color-mix(in_srgb,var(--mc)_22%,transparent)] text-[var(--theme-text-primary)]' : 'border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:border-[var(--theme-border-input)]')}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** What one step sets, edited where it stands. */
function StepValue({ o, i, boards, repos, onChange }: { o: SetOp; i: number; boards: { id: string; name: string }[]; repos: string[]; onChange: (o: SetOp) => void }) {
  if (o.field === 'tag') {
    return (
      <div className="flex flex-col gap-1.5">
        <Chips label="What to do with the tag" value={o.op} options={TAG_OPS.map((t) => ({ value: t, label: TAG_OP_LABEL[t] }))} onChange={(op) => onChange({ ...o, op: op as typeof o.op })} />
        <CommitInput id={`f-set-value-${i}`} label="" value={o.value} placeholder={TAG_OP_HINT[o.op]} onCommit={(v) => onChange({ ...o, value: v.trim() })} />
      </div>
    );
  }
  if (o.field === 'repo') {
    const known = [...new Set([...repos, ...(o.value ? [o.value] : [])])];
    return (
      <div className="flex flex-col gap-1.5">
        <Chips label="Link or unlink" value={o.op} options={REPO_OPS.map((r) => ({ value: r, label: REPO_OP_LABEL[r] }))} onChange={(op) => onChange({ ...o, op: op as typeof o.op })} />
        {known.length
          ? <Select id={`f-set-value-${i}`} aria-label="Repository" value={o.value} onChange={(e) => onChange({ ...o, value: e.target.value })}
              options={[...(o.value ? [] : [{ value: '', label: 'choose a repository' }]), ...known.map((r) => ({ value: r, label: r }))]} />
          : <CommitInput id={`f-set-value-${i}`} label="" value={o.value} placeholder="org/name" onCommit={(v) => onChange({ ...o, value: v.trim() })} />}
      </div>
    );
  }
  const choices = choicesFor(o.field, boards) ?? [];
  const all = [...choices, ...(o.value && !choices.some((c) => c.value === o.value) ? [{ value: o.value, label: o.value }] : [])];
  return all.length <= CHIPS_UP_TO && o.field !== 'board'
    ? <Chips label={`${SET_FIELD_LABEL[o.field]} to set`} value={o.value} options={all} onChange={(value) => onChange({ ...o, value })} />
    : <Select id={`f-set-value-${i}`} aria-label={`${SET_FIELD_LABEL[o.field]} to set`} value={o.value} onChange={(e) => onChange({ ...o, value: e.target.value })} options={all} />;
}

export function FactoryGantryConsole({ m, view, onClose, onPatch, onRemove }: {
  m: BeltSpec & { set: SetOp[] }; view: FactoryView; onClose: () => void; onPatch: (patch: Partial<MachineSpec>) => void; onRemove: () => void;
}) {
  const layout = useFactoryStore((s) => s.layout);
  const boardsRaw = useTicketStore((s) => s.boards), boards = useMemo(() => boardsRaw.map((b) => ({ id: b.id, name: b.name })), [boardsRaw]);
  const repos = useSettingsStore((s) => (s.settings as { resolvedRepositories?: string[] }).resolvedRepositories) ?? [];
  const toll = m.toll ?? null, ops = m.set;
  const savedKey = JSON.stringify(ops);
  const [rows, setRows] = useState<SetOp[]>(ops);
  /* follow the floor when it changes under the popup, unless that is this popup's own save coming back */
  useEffect(() => { setRows((cur) => (JSON.stringify(cur.filter((o) => !incompleteOp(o))) === savedKey ? cur : (JSON.parse(savedKey) as SetOp[]))); }, [savedKey]);
  const commit = (next: SetOp[]) => { setRows(next); const complete = next.filter((o) => !incompleteOp(o)); if (JSON.stringify(complete) !== savedKey) onPatch({ set: complete }); };
  const patch = (i: number, o: SetOp) => commit(rows.map((r, k) => (k === i ? o : r)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const next = [...rows]; [next[i], next[j]] = [next[j]!, next[i]!]; commit(next); };
  const boardName = (id: string) => boards.find((b) => b.id === id)?.name ?? id;
  const plate = plateLines(rows.filter((o) => !incompleteOp(o)).map((o) => opText(o, boardName)), 12);
  const name = toll ? 'Toll' : 'Set gantry';
  const sideName = (d: number) => { const there = view.at(m.x + DX[d]!, m.y + DY[d]!); return there ? ('name' in there && there.name) || there.kind : 'the floor'; };

  return (
    <FactoryConsolePopup label="Machine" colour={toll ? '#c0453a' : '#c98a1a'} onClose={onClose} size="large" maxWidth="max-w-[1080px]"
      plate={(
        <Plate icon={toll ? 'toll' : 'set'} name={name} kind={<>Over a belt going {SIDE[m.dir]} · no agent runs here</>}
          counters={[{ value: ops.length, label: 'changes' }, ...(toll ? [{ value: toll.when.length, label: 'conditions' }] : [])]}
          actions={<>
            <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => { onRemove(); onClose(); }} title="Remove this belt from the floor">
              <FIcon name="trash" size={13} /><span className="@max-[700px]:hidden">Remove</span>
            </Button>
            <CloseButton onClose={onClose} />
          </>} />
      )}>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
        <div className="grid grid-cols-1 gap-3 @min-[700px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-3">
            <Card>
              <SectionHead icon={toll ? 'toll' : 'set'}>On every ticket, in this order</SectionHead>
              {rows.length === 0 && (
                <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-[var(--theme-border-input)] px-4 py-6 text-center">
                  <span className="text-[var(--theme-text-muted)] opacity-55" aria-hidden><FIcon name="set" size={34} /></span>
                  <span className="text-sm text-[var(--theme-text-secondary)]">Nothing yet: tickets go under it unchanged</span>
                  <span className="text-xs text-[var(--theme-text-muted)]">Pick what it sets from the toolbox below.</span>
                </div>
              )}
              <ol className="flex flex-col">
                {rows.map((o, i) => (
                  <li key={i} className="flex flex-col items-stretch">
                    {i > 0 && <span aria-hidden className="ml-[26px] h-3 w-0.5 bg-[color-mix(in_srgb,var(--mc)_45%,transparent)]" />}
                    <div role="group" aria-label={`Operation ${i + 1}`}
                      className={cn('flex gap-3 rounded-xl border p-2.5', incompleteOp(o) ? 'border-dashed border-[var(--theme-warning)]' : 'border-[var(--theme-border)] bg-[var(--theme-bg-surface)]/60')}>
                      <div className="relative flex h-[38px] w-[38px] flex-none items-center justify-center rounded-lg border-2 text-[var(--mc)]" aria-hidden
                        style={{ borderColor: 'color-mix(in srgb, var(--mc) 55%, transparent)', background: 'color-mix(in srgb, var(--mc) 14%, var(--theme-bg-surface))' }}>
                        <FIcon name={SET_FIELD_ICON[o.field]} size={20} />
                        <span className="fx-display absolute -left-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--mc)] px-1 text-[9.5px] font-bold text-[var(--theme-bg-base)]">{i + 1}</span>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex items-center gap-1">
                          <span className="fx-display flex-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--theme-text-secondary)]">{SET_FIELD_LABEL[o.field]}</span>
                          <Button size="sm" variant="ghost" aria-label={`Move operation ${i + 1} earlier`} disabled={i === 0} onClick={() => move(i, -1)}>↑</Button>
                          <Button size="sm" variant="ghost" aria-label={`Move operation ${i + 1} later`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>↓</Button>
                          <Button size="sm" variant="ghost" aria-label={`Remove operation ${i + 1}`} title="Remove this operation" onClick={() => commit(rows.filter((_, k) => k !== i))}>×</Button>
                        </div>
                        <StepValue o={o} i={i} boards={boards} repos={repos} onChange={(next) => patch(i, next)} />
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
              {rows.some((o) => incompleteOp(o)) && <p className="text-xs text-[var(--theme-warning)]">A dashed step has nothing to set yet: it is not applied. A value on a key is written key:value, a repository org/name.</p>}
            </Card>
            <Card>
              <SectionHead icon="build">Toolbox</SectionHead>
              <div className="grid grid-cols-3 gap-1.5 @min-[560px]:grid-cols-5">
                {SET_FIELDS.map((f: AnyField) => (
                  <button key={f} type="button" aria-label={`Add ${SET_FIELD_LABEL[f]}`} title={`Add a step that sets the ${SET_FIELD_LABEL[f].toLowerCase()}`} onClick={() => commit([...rows, blankOp(f, boards)])}
                    className="group flex flex-col items-center gap-1 rounded-lg border border-[var(--theme-border)] px-2 py-2.5 outline-none hover:border-[var(--mc)] hover:bg-[color-mix(in_srgb,var(--mc)_10%,transparent)] focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]">
                    <span className="text-[var(--theme-text-muted)] group-hover:text-[var(--mc)]"><FIcon name={SET_FIELD_ICON[f]} size={20} /></span>
                    <span className="fx-display text-[11px] font-medium">{SET_FIELD_LABEL[f]}</span>
                  </button>
                ))}
              </div>
              <Hint>A repository linked here gets its worktree, as when it is linked from the ticket. A tag written key:value has one value per key; an arm or a dispatch can then sort on it.</Hint>
            </Card>
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <Card>
              <SectionHead icon="label">The plate on the floor</SectionHead>
              <div className="rounded-lg border-2 p-3 font-mono text-[12px] leading-relaxed" style={{ borderColor: 'color-mix(in srgb, var(--mc) 50%, transparent)', background: 'color-mix(in srgb, var(--mc) 6%, var(--theme-bg-base))' }}>
                <div className="fx-display mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--mc)]">{toll ? 'TOLL' : 'SET'}</div>
                {plate.length ? plate.map((l, i) => <div key={i} className="truncate">{l}</div>) : <div className="text-[var(--theme-text-muted)]">{toll ? 'sets nothing' : 'nothing set yet'}</div>}
              </div>
              <Hint>A ticket stops under it the time these changes are written, then goes on along the belt.</Hint>
            </Card>
            {toll && layout && (
              <Card>
                <SectionHead icon="toll">What it rejects</SectionHead>
                <FactoryArmForm arm={{ id: m.id, kind: 'arm', x: m.x, y: m.y, w: 1, h: 1, dir: m.dir, when: toll.when }} view={view} layout={layout} mode={toll.mode === 'pass' ? 'pass' : 'reject'}
                  onMode={(mode) => { const { mode: _, ...rest } = toll; onPatch({ toll: mode === 'pass' ? { ...rest, mode } : rest }); }}
                  onChange={(when) => onPatch({ toll: { ...toll, when } })} />
                <div role="radiogroup" aria-label="Rejects to" className="grid grid-cols-2 gap-1.5">
                  {[(m.dir + 3) % 4, (m.dir + 1) % 4].map((d) => {
                    const on = toll.out === d;
                    return (
                      <button key={d} type="button" role="radio" aria-checked={on} onClick={() => onPatch({ toll: { ...toll, out: d as Dir } })}
                        className={cn('flex flex-col items-center gap-0.5 rounded-lg border px-2 py-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]',
                          on ? 'border-[var(--mc)] bg-[color-mix(in_srgb,var(--mc)_14%,transparent)]' : 'border-[var(--theme-border)] hover:border-[var(--theme-border-input)]')}>
                        <span className={cn('text-2xl leading-none', on ? 'text-[var(--mc)]' : 'text-[var(--theme-text-muted)]')} aria-hidden>{ARROW[d]}</span>
                        <span className="fx-display text-[11px] font-semibold uppercase tracking-wide">{SIDE[d]}</span>
                        <span className="max-w-full truncate text-[11px] text-[var(--theme-text-muted)]">{sideName(d)}</span>
                      </button>
                    );
                  })}
                </div>
                <Hint>Its own arm takes what it rejects off the belt, to that side. The changes come first: "add 1 to passes" then "passes above 3" lets a ticket round a loop three times.</Hint>
              </Card>
            )}
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" onClick={() => onPatch(toll ? { set: undefined, toll: undefined } : { set: undefined })} title="The belt stays, without it">
                {toll ? 'Remove the toll' : 'Remove the gantry'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </FactoryConsolePopup>
  );
}
