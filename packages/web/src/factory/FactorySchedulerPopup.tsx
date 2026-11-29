import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { TICKET_PRIORITIES, TICKET_TYPE_LABELS, TICKET_TYPES } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { MultiSelect } from '../components/ui/MultiSelect';
import { ModelSelect } from '../components/agents/ModelSelect';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { useTicketStore } from '../stores/ticketStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useUIStore } from '../stores/uiStore';
import * as api from '../services/api';
import { cn } from '../lib/cn';
import { toast } from '../lib/toast';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { FactoryPopup } from './FactoryPopup';
import { FactoryPromptEditor } from './FactoryPromptEditor';
import { FIcon } from './icons';
import { armTag } from './armRules';
import { CommitInput } from './FactoryMachinePopup';
import { hhmm, outcomeWord, schedulerDock, TRIGGER_LABEL } from './schedulerDock';
import { SCHEDULER_COLOR } from './machineArt';
import { money } from './format';
import type { FactoryView } from './renderer';
import type { ArmSpec, MachineSpec, SchedulerRun, SchedulerSchedule, SchedulerSpec, SchedulerState } from './types';

/** The example a new Scheduler's prompt shows (spec, section 9): the agent gives its ticket in its answer. */
export const PROMPT_EXAMPLE = 'You are the product manager of Fleex. Find one improvement worth doing in Fleex. Give the ticket in your answer: a title a user understands, the problem, who has it, and what done looks like. If nothing is worth a ticket tonight, give no ticket and say why. If you want to avoid duplicates, list the open tickets of the board first.';

const Hint = ({ children, tone }: { children: React.ReactNode; tone?: 'warning' | 'danger' }) => (
  <p className={cn('text-xs', tone === 'danger' ? 'text-[var(--theme-danger)]' : tone === 'warning' ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{children}</p>
);
const Head = ({ children }: { children: React.ReactNode }) => <div className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">{children}</div>;
const dateTime = (iso: string, tz: string | undefined) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const zones = (() => { try { return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []; } catch { return []; } })();

/** The next runs of the schedule being typed, as the server's clock (the routines' cron parser) computes them. */
function usePreview(schedule: SchedulerSchedule | undefined, timezone: string | undefined) {
  const [out, setOut] = useState<{ error: string | null; runs: string[] } | null>(null);
  const key = JSON.stringify([schedule, timezone]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => { factoryApi.schedulerPreview(schedule, timezone).then((r) => { if (live) setOut(r); }, () => { if (live) setOut(null); }); }, 200);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return out;
}

/**
 * A Scheduler, opened from the floor: its switch, Run now and Resume in the bar; its settings (persona, model, prompt,
 * repositories, when it runs, the ticket's defaults) saved as each field is left; and its history. A schedule being
 * typed is kept here until it is valid: an invalid cron is never saved (the one before stays in use).
 */
export function FactorySchedulerPopup({ m, view, onClose, onPatch, onRemove, onOpenTicket, onOpenMachine }: {
  m: SchedulerSpec; view: FactoryView; onClose: () => void; onPatch: (patch: Partial<MachineSpec>) => void; onRemove: () => void;
  onOpenTicket: (ticketId: string) => void; onOpenMachine: (machineId: string) => void;
}) {
  const state = useFactoryStore((s) => s.snapshot?.schedulers?.[m.id] ?? null);
  const apply = useFactoryStore((s) => s.refresh);
  const [tab, setTab] = useState<'settings' | 'history'>('settings');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const d = schedulerDock(m, state, now), gap = state?.gap ?? null, paused = !!state?.paused;

  const runNow = async () => {
    setRefusal(null);
    try { await factoryApi.runScheduler(m.id); await apply(); } catch (err) { setRefusal(err instanceof Error ? err.message : String(err)); }
  };
  const resume = async () => { try { await factoryApi.resumeScheduler(m.id); await apply(); toast.success(`${m.name || 'Scheduler'} resumed`, { detail: 'The next run follows the schedule' }); } catch { /* toasted */ } };

  const bar = (
    <>
      <span className="flex-none" style={{ color: SCHEDULER_COLOR }}><FIcon name="scheduler" size={20} /></span>
      <span className="min-w-0 flex-1 truncate text-sm">
        <b className="text-[var(--theme-text-primary)]">{m.name || 'Scheduler'}</b>
        <span className="ml-2 text-xs text-[var(--theme-text-muted)]">Scheduler · {d.line1}{d.line2 ? ` · ${d.line2}` : ''}</span>
      </span>
      <label className={cn('flex flex-none items-center gap-1.5 text-xs', gap ? 'opacity-50' : '')} title={gap ? `Set it up first: ${gap}` : m.on ? 'Switch off: no slot runs; Run now still works' : 'Switch on: it runs at the times set'}>
        <input type="checkbox" aria-label="Switched on" checked={m.on === true} disabled={!!gap} onChange={(e) => onPatch({ on: e.target.checked || undefined } as Partial<SchedulerSpec>)} />
        {m.on ? 'On' : 'Off'}
      </label>
      {paused && <Button size="sm" variant="primary" onClick={resume} title="Failures back to 0; nothing runs now, the next run follows the schedule">Resume</Button>}
      <Button size="sm" variant={paused ? 'secondary' : 'primary'} disabled={paused || !!gap} onClick={runNow}
        title={paused ? 'Paused after 3 failures: Resume it first' : gap ? `Set it up first: ${gap}` : 'Start a run now, beside those running'}>Run now</Button>
      <Button size="sm" variant="ghost" onClick={() => { onRemove(); onClose(); }} title="Remove this Scheduler: its runs in flight are stopped and create nothing">Remove</Button>
    </>
  );

  return (
    <FactoryPopup label="Scheduler" onClose={onClose} bar={bar} size="large" maxWidth="max-w-5xl">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex gap-1 border-b border-[var(--theme-border)] px-4 pt-2" role="tablist">
          {(['settings', 'history'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)}
              className={cn('-mb-px border-b-2 px-3 py-1.5 text-xs font-medium', tab === t ? 'border-[var(--theme-accent)] text-[var(--theme-text-primary)]' : 'border-transparent text-[var(--theme-text-muted)]')}>
              {t === 'settings' ? 'Settings' : 'History'}
            </button>
          ))}
        </div>
        <Banner m={m} d={d} state={state} refusal={refusal} onOpenTicket={onOpenTicket} />
        {tab === 'settings'
          ? <SchedulerSettings m={m} view={view} onPatch={onPatch} onOpenMachine={onOpenMachine} />
          : <SchedulerHistory m={m} onOpenTicket={onOpenTicket} onRunNow={runNow} canRun={!paused && !gap} />}
      </div>
    </FactoryPopup>
  );
}

/** What the Scheduler is doing, in a sentence or two, over the tabs (spec, section 12). */
function Banner({ m, d, state, refusal, onOpenTicket }: { m: SchedulerSpec; d: ReturnType<typeof schedulerDock>; state: SchedulerState | null; refusal: string | null; onOpenTicket: (id: string) => void }) {
  const tz = m.timezone, lines: { text: React.ReactNode; tone?: 'warning' | 'danger' }[] = [];
  if (refusal) lines.push({ text: refusal, tone: 'danger' });
  if (state?.paused) lines.push({ text: `Paused after 3 failures in a row (${dateTime(state.paused.at, tz)}). Last reason: ${state.paused.reason ?? 'unknown'}. Nothing runs, slots are skipped, until you Resume.`, tone: 'danger' });
  else if (state?.running.length) lines.push({ text: `${state.running.length === 1 ? 'A run is' : `${state.running.length} runs are`} in flight. Each can create 1 ticket. Run now stays available.` });
  const last = state?.last;
  if (last && !state?.running.length && !state?.paused) {
    if (last.outcome === 'ticket' && last.ticketId) lines.push({ text: <>The last run ({TRIGGER_LABEL[last.trigger]}, {dateTime(last.startedAt, tz)}) created a ticket from the agent's answer. <button type="button" className="underline" onClick={() => onOpenTicket(last.ticketId!)}>Open the ticket</button></> });
    else if (last.outcome === 'failed') lines.push({ text: `The last run failed: ${last.reason ?? 'unknown'}. Failures in a row: ${state.failures} of 3. A run that ends normally without a ticket is not a failure.`, tone: 'warning' });
    else if (last.outcome === 'skipped') lines.push({ text: `The slot of ${last.dueAt ? hhmm(last.dueAt, tz) : '—'} was skipped: ${last.reason}. Nothing was queued.`, tone: 'warning' });
    else if (last.outcome === 'missed') lines.push({ text: `Missed: ${last.reason}. Slots older than 12 hours are not run late.`, tone: 'warning' });
    else if (last.trigger === 'catch_up') lines.push({ text: `The server was off at ${last.dueAt ? hhmm(last.dueAt, tz) : '—'}: the run happened late, at ${hhmm(last.startedAt, tz)}.` });
  }
  if (!lines.length) return null;
  return (
    <div className="flex flex-col gap-1 border-b border-[var(--theme-border)] px-4 py-2">
      {lines.map((l, i) => <p key={i} className={cn('text-xs', l.tone === 'danger' ? 'text-[var(--theme-danger)]' : l.tone === 'warning' ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-secondary)]')}>{l.text}</p>)}
      <p className="sr-only">{d.line1}</p>
    </div>
  );
}

function SchedulerSettings({ m, view, onPatch, onOpenMachine }: { m: SchedulerSpec; view: FactoryView; onPatch: (patch: Partial<MachineSpec>) => void; onOpenMachine: (id: string) => void }) {
  const personas = useAgentPersonaStore((s) => s.personas), boards = useTicketStore((s) => s.boards);
  const repos = useSettingsStore((s) => s.settings.resolvedRepositories ?? s.settings.repositories) ?? [];
  const persona = personas.find((p) => p.name === m.persona) ?? null;
  const settings = useFactoryStore((s) => s.snapshot?.floor.settings);
  const state = useFactoryStore((s) => s.snapshot?.schedulers?.[m.id] ?? null);
  const [editing, setEditing] = useState(false);
  /* the schedule as typed: saved only once it is valid */
  const [draft, setDraft] = useState<SchedulerSchedule>(m.schedule ?? { mode: 'daily', time: '04:00' });
  const [tz, setTz] = useState(m.timezone ?? 'UTC');
  useEffect(() => { if (m.schedule) setDraft(m.schedule); }, [m.schedule]);
  useEffect(() => { if (m.timezone) setTz(m.timezone); }, [m.timezone]);
  const preview = usePreview(draft, tz);
  const commit = useCallback((schedule: SchedulerSchedule, timezone: string) => {
    if (JSON.stringify(schedule) === JSON.stringify(m.schedule) && timezone === m.timezone) return;
    factoryApi.schedulerPreview(schedule, timezone).then((r) => { if (!r.error) onPatch({ schedule, timezone } as Partial<SchedulerSpec>); }, () => undefined);
  }, [m.schedule, m.timezone, onPatch]);
  const takers = view.takersOf(m) as ArmSpec[];
  const d = m.defaults ?? {};
  const setDefault = (k: 'boardId' | 'type' | 'priority', v: string) => {
    const next = { ...d, [k]: v || undefined };
    for (const key of Object.keys(next) as (keyof typeof next)[]) if (!next[key]) delete next[key];
    onPatch({ defaults: Object.keys(next).length ? next : undefined } as Partial<SchedulerSpec>);
  };
  const tzOptions = useMemo(() => [...new Set([tz, ...zones])].map((z) => ({ value: z, label: z })), [tz]);

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--theme-border)] overflow-y-auto lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      <div className="flex flex-col gap-3 p-4">
        <CommitInput id="f-sched-name" label="Name" value={m.name ?? ''} placeholder="Scheduler" onCommit={(v) => onPatch({ name: v.trim().slice(0, 80) })} />
        <Hint>{m.slug ? <>Tag: <span className="font-mono">scheduler:{m.slug}</span>. It stays the same if you rename the Scheduler.</> : 'The tag its tickets carry is set from the first name you save.'}</Hint>
        <Select id="f-sched-persona" label="Persona" value={m.persona ?? ''} onChange={(e) => onPatch({ persona: e.target.value || undefined } as Partial<SchedulerSpec>)}
          options={[{ value: '', label: 'choose' }, ...[...new Set([m.persona ?? '', ...personas.map((p) => p.name)])].filter(Boolean).map((r) => ({ value: r, label: r }))]} />
        {!m.persona && <Hint tone="danger">Choose the persona that runs.</Hint>}
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-[var(--theme-text-secondary)]">Model</span>
          <ModelSelect id="f-sched-model" ariaLabel="Model this Scheduler runs on" value={m.model ?? ''} onChange={(v) => onPatch({ model: v || undefined } as Partial<SchedulerSpec>)}
            leadingOption={{ value: '', label: persona?.model ? `The persona's own (${persona.model})` : "The persona's own" }} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-[var(--theme-text-secondary)]">Prompt</span>
          <button type="button" onClick={() => setEditing(true)} className="max-h-[180px] overflow-hidden rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] px-3 py-2 text-left font-mono text-xs leading-relaxed">
            {m.prompt ? <span className="whitespace-pre-wrap break-words">{m.prompt}</span> : <span className="font-sans text-[var(--theme-text-muted)]">{PROMPT_EXAMPLE}</span>}
          </button>
          {!m.prompt && <Hint tone="warning">No prompt yet: the example above is a placeholder, not saved.</Hint>}
          {editing && <FactoryPromptEditor title={m.name || 'Scheduler'} value={m.prompt ?? ''} onSave={(v) => onPatch({ prompt: v.trim() ? v : undefined } as Partial<SchedulerSpec>)} onClose={() => setEditing(false)} colour={SCHEDULER_COLOR} />}
        </div>
        <MultiSelect label="Repositories read" values={m.repos ?? []} options={[...new Set([...(m.repos ?? []), ...repos])].map((r) => ({ value: r, label: r }))}
          onChange={(v) => onPatch({ repos: v.length ? v : undefined } as Partial<SchedulerSpec>)} searchable />
        <Hint>Sent with every run: the prompt, the repositories and the answer format (one ticket at most). Nothing about earlier tickets: the Scheduler does not know what became of them.</Hint>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <Head>When</Head>
        <Select id="f-sched-mode" label="Runs" value={draft.mode} onChange={(e) => {
          const next: SchedulerSchedule = e.target.value === 'cron' ? { mode: 'cron', cron: draft.mode === 'daily' ? `${Number(draft.time.split(':')[1])} ${Number(draft.time.split(':')[0])} * * *` : draft.cron } : { mode: 'daily', time: '04:00' };
          setDraft(next); commit(next, tz);
        }} options={[{ value: 'daily', label: 'Every day at' }, { value: 'cron', label: 'Cron' }]} />
        {draft.mode === 'daily'
          ? <Input id="f-sched-time" type="time" label="Time" value={draft.time} onChange={(e) => { const next = { mode: 'daily' as const, time: e.target.value }; setDraft(next); }} onBlur={() => commit(draft, tz)} />
          : <Input id="f-sched-cron" label="Cron (minute hour day month weekday)" value={draft.cron}
            onChange={(e) => setDraft({ mode: 'cron', cron: e.target.value })} onBlur={() => commit(draft, tz)} onKeyDown={(e) => { if (e.key === 'Enter') commit(draft, tz); }} />}
        {draft.mode === 'cron' && preview?.error && <Hint tone="danger">{preview.error}</Hint>}
        <Select id="f-sched-tz" label="Time zone" value={tz} onChange={(e) => { setTz(e.target.value); commit(draft, e.target.value); }} options={tzOptions} />
        <div className="flex flex-col gap-1" aria-label="Next 3 runs">
          <span className="text-xs font-medium text-[var(--theme-text-secondary)]">Next 3 runs</span>
          {preview && !preview.error && preview.runs.length
            ? preview.runs.map((r) => <span key={r} className="font-mono text-xs text-[var(--theme-text-primary)]">{dateTime(r, tz)}</span>)
            : <Hint tone={preview?.error ? 'danger' : undefined}>{preview?.error ? 'None: the schedule is not valid, and is not saved. The one before stays in use.' : '—'}</Hint>}
        </div>
        <div className="rounded-md border border-[var(--theme-border)] px-3 py-2">
          <div className="text-xs font-semibold text-[var(--theme-text-primary)]">1 ticket per run</div>
          <Hint>The agent's answer holds one ticket at most; the Factory creates it. A run that ends without a ticket is not a failure. A run stops after 15 minutes; 3 failures in a row pause the Scheduler.</Hint>
        </div>
        <Head>Ticket defaults</Head>
        <Select id="f-sched-board" label="Board" value={d.boardId ?? ''} onChange={(e) => setDefault('boardId', e.target.value)}
          options={[{ value: '', label: 'choose' }, ...boards.map((b) => ({ value: b.id, label: b.name }))]} />
        {!d.boardId && <Hint tone="danger">Choose the board its tickets go to.</Hint>}
        <div className="grid grid-cols-2 gap-2">
          <Select id="f-sched-type" label="Type" value={d.type ?? ''} onChange={(e) => setDefault('type', e.target.value)}
            options={[{ value: '', label: 'none' }, ...TICKET_TYPES.map((t) => ({ value: t, label: TICKET_TYPE_LABELS[t] ?? t }))]} />
          <Select id="f-sched-priority" label="Priority" value={d.priority ?? ''} onChange={(e) => setDefault('priority', e.target.value)}
            options={[{ value: '', label: 'none' }, ...TICKET_PRIORITIES.filter((p) => p !== 'none').map((p) => ({ value: p, label: p }))]} />
        </div>
        <Hint>Always on this board. Type and priority apply when the agent does not set them.</Hint>
        <Head>Leaves through {takers.length} arm{takers.length === 1 ? '' : 's'}</Head>
        {takers.length === 0 && <Hint tone="danger">No arm takes from here: its tickets pile up on the dock, and runs go on. Put an arm against one of its sides.</Hint>}
        {takers.map((a) => <button key={a.id} type="button" className="text-left text-xs text-[var(--theme-text-secondary)] hover:underline" onClick={() => onOpenMachine(a.id)}>arm · {armTag(a, takers) || 'anything'}</button>)}
        {state && state.running.length > 0 && (
          <>
            <Head>Runs in flight</Head>
            {state.running.map((r) => <span key={r.runId} className="font-mono text-xs">Started {new Date(r.startedAt).toLocaleTimeString()} · {TRIGGER_LABEL[r.trigger]}</span>)}
          </>
        )}
        {settings && <Hint>Floor: {useFactoryStore.getState().snapshot?.running ?? 0} of {settings.maxConcurrentRuns} runs at once · 1 ticket per run</Hint>}
      </div>
    </div>
  );
}

/** The history: one line per run or skipped slot, the latest first, 50 at a time; a click unfolds what happened. */
function SchedulerHistory({ m, onOpenTicket, onRunNow, canRun }: { m: SchedulerSpec; onOpenTicket: (id: string) => void; onRunNow: () => void; canRun: boolean }) {
  const [rows, setRows] = useState<SchedulerRun[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const tickets = useFactoryStore((s) => s.snapshot?.tickets);
  const openDeliverable = useUIStore((s) => s.openDeliverableOverlay);
  /* a run's deliverable has no ticket: read by its id, as a station's visit to an item opens its own */
  const showDeliverable = async (id: string) => { try { openDeliverable(await api.fetchDeliverable(id)); } catch { /* the API helper raised a toast */ } };
  const last = useFactoryStore((s) => s.snapshot?.schedulers?.[m.id]?.last?.id ?? '');
  const running = useFactoryStore((s) => s.snapshot?.schedulers?.[m.id]?.running.length ?? 0);
  useEffect(() => {
    let live = true;
    factoryApi.schedulerHistory(m.id, 50).then((r) => { if (live) { setRows(r); setMore(r.length === 50); } }, () => { if (live) setRows([]); });
    return () => { live = false; };
  }, [m.id, last, running]);
  const loadMore = async () => {
    const before = rows?.[rows.length - 1]?.startedAt;
    const next = await factoryApi.schedulerHistory(m.id, 50, before).catch(() => []);
    setRows((r) => [...(r ?? []), ...next]); setMore(next.length === 50);
  };
  if (!rows) return <div className="p-4"><Hint>Loading…</Hint></div>;
  if (!rows.length) return (
    <div className="flex flex-col items-center gap-3 p-10">
      <Hint>No run yet</Hint>
      <Button variant="primary" disabled={!canRun} onClick={onRunNow}>Run now</Button>
    </div>
  );
  const tz = m.timezone;
  const titleOf = (id: string) => tickets?.find((t) => t.ticketId === id)?.info;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <table className="w-full text-left text-xs">
        <thead className="text-[var(--theme-text-muted)]"><tr><th className="py-1">When</th><th>Trigger</th><th>Outcome</th><th>Ticket</th><th>Duration</th><th className="text-right">Cost</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const info = r.ticketId ? titleOf(r.ticketId) : null;
            const dur = r.finishedAt && r.outcome !== 'skipped' && r.outcome !== 'missed' ? Math.round((Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000) : null;
            return (
              <Fragment key={r.id}>
                <tr className="cursor-pointer border-t border-[var(--theme-border)] hover:bg-[var(--theme-bg-hover)]" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <td className="py-1.5 font-mono">{dateTime(r.dueAt && r.trigger !== 'run_now' && r.outcome !== 'missed' ? r.startedAt : r.dueAt ?? r.startedAt, tz)}</td>
                  <td>{TRIGGER_LABEL[r.trigger]}</td>
                  <td className={r.outcome === 'failed' ? 'text-[var(--theme-danger)]' : r.outcome === 'skipped' || r.outcome === 'missed' ? 'text-[var(--theme-warning)]' : ''}>{outcomeWord(r, tz).toLowerCase().replace(/^./, (c) => c.toUpperCase())}</td>
                  <td>{r.ticketId ? <button type="button" className="hover:underline" onClick={(e) => { e.stopPropagation(); onOpenTicket(r.ticketId!); }}>{info ? `#${info.displayId} ${info.title}` : 'Open the ticket'}</button> : '—'}</td>
                  <td className="font-mono">{dur == null ? '—' : `${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, '0')}`}</td>
                  <td className="text-right font-mono">{r.costUsd == null ? '—' : money(r.costUsd)}</td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={6} className="pb-2 text-[var(--theme-text-secondary)]">
                    {r.outcome === 'ticket' && <>The Factory created the ticket from the agent's answer.{r.reason ? ` ${r.reason}.` : ''}</>}
                    {r.outcome === 'nothing' && <>Agent's reason: “{r.reason}”</>}
                    {(r.outcome === 'failed' || r.outcome === 'skipped' || r.outcome === 'missed') && <>{r.reason}</>}
                    {r.deliverableId && <> · <button type="button" className="underline" onClick={(e) => { e.stopPropagation(); void showDeliverable(r.deliverableId!); }}>Open deliverable</button></>}
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {more && <div className="mt-2"><Button size="sm" onClick={loadMore}>Show more</Button></div>}
    </div>
  );
}
