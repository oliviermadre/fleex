import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { SCHED_TAB, SCHED_TABS, type SchedTab } from './popupTabs';
import { TICKET_PRIORITIES, TICKET_TYPE_LABELS, TICKET_TYPES } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { MultiSelect } from '../components/ui/MultiSelect';
import { TagInput } from '../components/ui/TagInput';
import { ModelSelect } from '../components/agents/ModelSelect';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { useTicketStore } from '../stores/ticketStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useUIStore } from '../stores/uiStore';
import { FloatingExecutionPanel } from '../components/tickets/ExecutionModal';
import * as api from '../services/api';
import { cn } from '../lib/cn';
import { toast } from '../lib/toast';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { CloseButton, ConsoleTabs, EmptyState, FactoryConsolePopup, legible, Plate, SectionHead, Skeleton, StatusPill, type Counter, type TabSpec } from './FactoryConsolePopup';
import { Card, CardChoice, Columns, Dial, FieldLabel, Gauge, Hint, LampTile, OutcomeBelt } from './FactoryMachineConsole';
import { PeriodSelect, periodLabel } from './FactoryStatsBits';
import { machineColour, runBars } from './stationConsole';
import { TicketToken } from './FactoryTicketMeta';
import { refOf } from './items';
import { FactoryPromptEditor } from './FactoryPromptEditor';
import { FIcon } from './icons';
import { armCaption } from './armRules';
import { CommitInput } from './FactoryMachinePopup';
import { hhmm, outcomeWord, schedulerDock, slotLabel, TRIGGER_LABEL } from './schedulerDock';
import { money, span } from './format';
import type { FactoryView } from './renderer';
import type { ArmSpec, MachineSpec, SchedulerRun, SchedulerSchedule, SchedulerSpec, SchedulerState } from './types';

/** The example a new Scheduler's prompt shows (spec, section 9): the agent gives its ticket in its answer. */
export const PROMPT_EXAMPLE = 'You are the product manager of Fleex. Find one improvement worth doing in Fleex. Give the ticket in your answer: a title a user understands, the problem, who has it, and what done looks like. If nothing is worth a ticket tonight, give no ticket and say why. If you want to avoid duplicates, list the open tickets of the board first.';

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

const TAB_LABEL = SCHED_TAB, TAB_IDS = SCHED_TABS;
type Patch = (patch: Partial<MachineSpec>) => void;
type Tone = 'warning' | 'danger';
const TONE: Record<Tone, string> = { warning: 'var(--theme-warning)', danger: 'var(--theme-danger)' };

/** What the Scheduler is doing or what stops it, as a framed line over the tab: tinted in its tone, plain when it is only news. */
const Notice = ({ tone, icon, children }: { tone?: Tone; icon: string; children: ReactNode }) => (
  <div role={tone ? 'alert' : 'note'} className="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
    style={tone
      ? { borderColor: `color-mix(in srgb, ${TONE[tone]} 50%, transparent)`, background: `color-mix(in srgb, ${TONE[tone]} 8%, transparent)`, color: legible(TONE[tone]) }
      : { borderColor: 'color-mix(in srgb, var(--mc) 40%, transparent)', background: 'color-mix(in srgb, var(--mc) 7%, transparent)' }}>
    <span className={cn('mt-px flex-none', !tone && 'text-[var(--mc)]')} aria-hidden><FIcon name={icon} size={14} /></span>
    <span className="min-w-0 flex-1 leading-relaxed">{children}</span>
  </div>
);

/** A tag a ticket of this Scheduler carries, as it reads on the ticket. */
const TagChip = ({ children }: { children: ReactNode }) => (
  <span className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--mc)_45%,transparent)] bg-[color-mix(in_srgb,var(--mc)_10%,transparent)] px-2 py-0.5 font-mono text-[11px]">
    <span className="text-[var(--mc)]" aria-hidden><FIcon name="tag" size={11} /></span>{children}
  </span>
);

/** The tags its tickets carry besides `source:scheduler`: its own once edited, `scheduler:<slug>` until then. */
export const schedulerTags = (m: SchedulerSpec): string[] => m.tags ?? (m.slug ? [`scheduler:${m.slug}`] : []);

/**
 * A Scheduler, opened from the floor: the console of a station, for a dock that runs on a clock. Its plate (its lamp,
 * the next run, today's tickets, what it cost; its switch, Run now and Resume), then its tabs: what runs and its
 * prompt; when it runs; the ticket it makes and where that leaves; what it did. Every field is saved as it is left.
 * A schedule being typed is kept here until it is valid: an invalid cron is never saved (the one before stays in use).
 */
export function FactorySchedulerPopup({ m, initialTab, view, onClose, onPatch, onRemove, onOpenTicket, onOpenMachine }: {
  m: SchedulerSpec; initialTab?: string | null; view: FactoryView; onClose: () => void; onPatch: Patch; onRemove: () => void;
  onOpenTicket: (ticketId: string) => void; onOpenMachine: (machineId: string) => void;
}) {
  const state = useFactoryStore((s) => s.snapshot?.schedulers?.[m.id] ?? null);
  const halted = useFactoryStore((s) => s.snapshot?.floor.settings.halted === true);
  const stats = useFactoryStore((s) => s.stats), days = useFactoryStore((s) => s.statsDays);
  const apply = useFactoryStore((s) => s.refresh);
  const takers = view.takersOf(m) as ArmSpec[];
  const gap = state?.gap ?? null, paused = !!state?.paused, running = state?.running.length ?? 0;
  const [tab, setTab] = useState<SchedTab>(() => ((TAB_IDS as string[]).includes(initialTab ?? '') ? (initialTab as SchedTab) : !m.persona || !m.prompt ? 'setup' : !m.schedule ? 'schedule' : !m.defaults?.boardId ? 'ticket' : 'setup'));
  const [refusal, setRefusal] = useState<string | null>(null);
  /* the live log of a run (its agent execution), in a panel you can move beside the popup */
  const [log, setLog] = useState<{ executionId: string; title: string } | null>(null);
  const openLog = useCallback((executionId: string, startedAt: string) => setLog({ executionId, title: `${m.name || 'Scheduler'} — run of ${new Date(startedAt).toLocaleTimeString()}` }), [m.name]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  /* read again when a run ends: its count and cost stand beside the history, which is fresh */
  const lastRun = state?.last?.id ?? '';
  useEffect(() => { void useFactoryStore.getState().loadStats(); }, [lastRun]);
  const d = schedulerDock(m, state, now);

  const runNow = async () => {
    setRefusal(null);
    try { await factoryApi.runScheduler(m.id); await apply(); } catch (err) { setRefusal(err instanceof Error ? err.message : String(err)); }
  };
  const resume = async () => { try { await factoryApi.resumeScheduler(m.id); await apply(); toast.success(`${m.name || 'Scheduler'} resumed`, { detail: 'The next run follows the schedule' }); } catch { /* toasted */ } };
  const change = useCallback((t: SchedTab) => {
    /* what is being typed is saved first, as when the field is left */
    const el = document.activeElement as HTMLElement | null;
    if (el && el.closest('.fx-console') && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) el.blur();
    setTab(t);
  }, []);
  const onKey = useCallback((e: KeyboardEvent) => { const i = Number(e.key) - 1; if (Number.isInteger(i) && TAB_IDS[i]) { e.preventDefault(); change(TAB_IDS[i]!); } }, [change]);
  const badges: Partial<Record<SchedTab, string>> = {
    ...(!m.persona || !m.prompt ? { setup: '!' } : {}), ...(!m.schedule ? { schedule: '!' } : {}), ...(!m.defaults?.boardId || takers.length === 0 ? { ticket: '!' } : {}),
  };
  const tabs: TabSpec<SchedTab>[] = TAB_IDS.map((id) => ({ id, ...TAB_LABEL[id], badge: badges[id] }));

  const status = halted ? <StatusPill text="Halted" tone="var(--theme-danger)" shape="rounded-[1px]" title="The emergency stop is on: slots are skipped and Run now is refused." />
    : running ? <StatusPill text={running === 1 ? 'Running' : `Running ×${running}`} tone="var(--theme-success)" title={`${d.line1}${d.line2 ? ` · ${d.line2}` : ''}`} />
    : paused ? <StatusPill text="Paused" tone="var(--theme-danger)" shape="rounded-[1px]" title="Paused after 3 failures in a row: nothing runs until you Resume." />
    : gap ? <StatusPill text="Not set up" tone="var(--theme-warning)" shape="rounded-full border-[1.5px] border-[var(--lamp)] !bg-transparent" title={`Set it up first: ${gap}`} />
    : m.on ? <StatusPill text="On" tone="var(--theme-success)" title="It runs at the times set." />
    : <StatusPill text="Off" tone="var(--theme-text-muted)" shape="rounded-[1px]" title="No slot runs; Run now still works." />;
  const mine = stats?.machines.find((q) => q.machineId === m.id) ?? null, period = periodLabel(days);
  const counters: Counter[] = [
    { value: m.on && !gap && !paused && state?.nextRunAt ? slotLabel(state.nextRunAt, m.timezone, now) : '–', label: 'next', title: m.timezone ? `Next run (${m.timezone})` : 'Next run' },
    { value: state?.today ?? 0, label: 'today', title: 'Tickets born on this dock today' },
    { value: money(mine?.costUsd ?? 0), label: 'cost', title: period, loading: !stats },
  ];
  const plate = (
    <Plate icon="scheduler" name={m.name || 'Scheduler'} kind={<>Scheduler{m.persona ? <span className="font-mono"> · {m.persona}</span> : null}</>} status={status} counters={counters}
      actions={<>
        <Button size="sm" variant={m.on ? 'secondary' : 'primary'} role="switch" aria-checked={m.on === true} aria-label="Switched on" disabled={!!gap}
          onClick={() => onPatch({ on: !m.on || undefined } as Partial<SchedulerSpec>)}
          title={gap ? `Set it up first: ${gap}` : m.on ? 'Switch off: no slot runs; Run now still works' : 'Switch on: it runs at the times set'}>
          <FIcon name={m.on ? 'stop' : 'clock'} size={13} />{m.on ? 'Switch off' : 'Switch on'}
        </Button>
        {paused && <Button size="sm" variant="primary" onClick={resume} title="Failures back to 0; nothing runs now, the next run follows the schedule"><FIcon name="loop" size={13} />Resume</Button>}
        <Button size="sm" variant="secondary" disabled={paused || !!gap} onClick={runNow}
          title={paused ? 'Paused after 3 failures: Resume it first' : gap ? `Set it up first: ${gap}` : 'Start a run now, beside those running'}><FIcon name="play" size={13} />Run now</Button>
        <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => { onRemove(); onClose(); }} title="Remove this Scheduler: its runs in flight are stopped and create nothing">
          <FIcon name="trash" size={13} /><span className="@max-[700px]:hidden">Remove</span>
        </Button>
        <CloseButton onClose={onClose} />
      </>} />
  );

  return (
    <FactoryConsolePopup label="Scheduler" colour={machineColour(m)} plate={plate} onClose={onClose} onKey={onKey} size="large" maxWidth="max-w-[1080px]"
      tabs={<ConsoleTabs tabs={tabs} active={tab} onChange={change} idBase={`fx-${m.id}`} />}>
      <div id={`fx-${m.id}-panel`} role="tabpanel" aria-labelledby={`fx-${m.id}-tab-${tab}`} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden p-4">
        <Banner m={m} state={state} refusal={refusal} onOpenTicket={onOpenTicket} onLog={openLog} />
        {tab === 'setup' && <SetupTab m={m} onPatch={onPatch} />}
        {tab === 'schedule' && <ScheduleTab m={m} state={state} dock={d} onPatch={onPatch} onLog={openLog} />}
        {tab === 'ticket' && <TicketTab m={m} takers={takers} onPatch={onPatch} onOpenMachine={onOpenMachine} onOpenTicket={onOpenTicket} />}
        {tab === 'history' && <HistoryTab m={m} state={state} onOpenTicket={onOpenTicket} onRunNow={runNow} canRun={!paused && !gap} onLog={openLog} />}
      </div>
      {log && <FloatingExecutionPanel key={log.executionId} executionId={log.executionId} title={log.title} onClose={() => setLog(null)} />}
    </FactoryConsolePopup>
  );
}

/** What the Scheduler is doing, in a sentence or two, over the tab (spec, section 12). */
function Banner({ m, state, refusal, onOpenTicket, onLog }: { m: SchedulerSpec; state: SchedulerState | null; refusal: string | null; onOpenTicket: (id: string) => void; onLog: (executionId: string, startedAt: string) => void }) {
  const tz = m.timezone, lines: { text: ReactNode; tone?: Tone; icon: string }[] = [];
  if (refusal) lines.push({ text: refusal, tone: 'danger', icon: 'stop' });
  if (state?.paused) lines.push({ text: `Paused after 3 failures in a row (${dateTime(state.paused.at, tz)}). Last reason: ${state.paused.reason ?? 'unknown'}. Nothing runs, slots are skipped, until you Resume.`, tone: 'danger', icon: 'stop' });
  else if (state?.running.length) {
    /* the latest run whose agent has started: its live log is one click away, from any tab */
    const live = [...state.running].reverse().find((r) => r.executionId);
    const many = state.running.length > 1;
    lines.push({ icon: 'play', text: <>{many ? `${state.running.length} runs are` : 'A run is'} in flight. Each can create 1 ticket. Run now stays available.{live
      ? <> <button type="button" className="font-medium underline" onClick={() => onLog(live.executionId!, live.startedAt)}>{many ? 'Open the latest log' : 'Open its log'}</button></>
      : ' Its log opens once the agent has started.'}</> });
  }
  const last = state?.last;
  if (last && !state?.running.length && !state?.paused) {
    if (last.outcome === 'ticket' && last.ticketId) lines.push({ icon: 'newticket', text: <>The last run ({TRIGGER_LABEL[last.trigger]}, {dateTime(last.startedAt, tz)}) created a ticket from the agent's answer. <button type="button" className="font-medium underline" onClick={() => onOpenTicket(last.ticketId!)}>Open the ticket</button></> });
    else if (last.outcome === 'failed') lines.push({ text: `The last run failed: ${last.reason ?? 'unknown'}. Failures in a row: ${state.failures} of 3. A run that ends normally without a ticket is not a failure.`, tone: 'warning', icon: 'gauge' });
    else if (last.outcome === 'skipped') lines.push({ text: `The slot of ${last.dueAt ? hhmm(last.dueAt, tz) : '—'} was skipped: ${last.reason}. Nothing was queued.`, tone: 'warning', icon: 'clock' });
    else if (last.outcome === 'missed') lines.push({ text: `Missed: ${last.reason}. Slots older than 12 hours are not run late.`, tone: 'warning', icon: 'clock' });
    else if (last.trigger === 'catch_up') lines.push({ text: `The server was off at ${last.dueAt ? hhmm(last.dueAt, tz) : '—'}: the run happened late, at ${hhmm(last.startedAt, tz)}.`, icon: 'clock' });
  }
  if (!lines.length) return null;
  return <div className="flex flex-none flex-col gap-1.5">{lines.map((l, i) => <Notice key={i} tone={l.tone} icon={l.icon}>{l.text}</Notice>)}</div>;
}

/** What runs (its name and tag, its persona, its model, the repositories it reads) and its prompt. */
function SetupTab({ m, onPatch }: { m: SchedulerSpec; onPatch: Patch }) {
  const personas = useAgentPersonaStore((s) => s.personas);
  const repos = useSettingsStore((s) => s.settings.resolvedRepositories ?? s.settings.repositories) ?? [];
  const persona = personas.find((p) => p.name === m.persona) ?? null;
  const [editing, setEditing] = useState(false);
  const prompt = m.prompt?.trim() ? m.prompt : '';
  return (
    <Columns>
      <Card>
        <SectionHead icon="agent">What runs</SectionHead>
        <div className="flex flex-col gap-1.5">
          <CommitInput id="f-sched-name" label="Name" value={m.name ?? ''} placeholder="Scheduler" onCommit={(v) => onPatch({ name: v.trim().slice(0, 80) })} />
          <Hint>The tags its tickets carry are set in the Ticket tab.</Hint>
        </div>
        <div className={cn('flex flex-col gap-1', !m.persona && '[&_select]:border-[var(--theme-warning)]')}>
          <Select id="f-sched-persona" label="Persona" value={m.persona ?? ''} onChange={(e) => onPatch({ persona: e.target.value || undefined } as Partial<SchedulerSpec>)}
            options={[{ value: '', label: 'choose' }, ...[...new Set([m.persona ?? '', ...personas.map((p) => p.name)])].filter(Boolean).map((r) => ({ value: r, label: r }))]} />
          {!m.persona && <Hint tone="danger">Choose the persona that runs.</Hint>}
        </div>
        <div className="flex flex-col gap-1">
          <FieldLabel>Model</FieldLabel>
          <ModelSelect id="f-sched-model" ariaLabel="Model this Scheduler runs on" value={m.model ?? ''} onChange={(v) => onPatch({ model: v || undefined } as Partial<SchedulerSpec>)}
            leadingOption={{ value: '', label: persona?.model ? `The persona's own (${persona.model})` : "The persona's own" }} />
          {m.model && <Hint>Runs on this model here, whatever {persona?.name || m.persona || 'the persona'} is set to elsewhere.</Hint>}
        </div>
        <MultiSelect label="Repositories read" values={m.repos ?? []} options={[...new Set([...(m.repos ?? []), ...repos])].map((r) => ({ value: r, label: r }))}
          onChange={(v) => onPatch({ repos: v.length ? v : undefined } as Partial<SchedulerSpec>)} searchable />
      </Card>
      <Card>
        <SectionHead icon="edit">Prompt for every run</SectionHead>
        <button type="button" onClick={() => setEditing(true)} title="Open the editor"
          className={cn('relative max-h-[260px] overflow-hidden rounded-lg border bg-[var(--theme-bg-base)] px-3 py-2 text-left font-mono text-xs leading-relaxed hover:border-[var(--mc)]', prompt ? 'border-[var(--theme-border-input)]' : 'border-dashed border-[var(--theme-warning)]')}>
          {prompt ? <span className="whitespace-pre-wrap break-words">{prompt}</span> : <span className="font-sans text-[var(--theme-text-muted)]">{PROMPT_EXAMPLE}</span>}
          {prompt && <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[var(--theme-bg-base)] to-transparent" />}
        </button>
        {!prompt && <Hint tone="warning">No prompt yet: the example above is a placeholder, not saved.</Hint>}
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-[var(--theme-text-muted)]">{prompt ? `${prompt.split('\n').length} lines · ${prompt.length.toLocaleString('en-US')} characters` : 'None yet'}</span>
          <Button size="sm" onClick={() => setEditing(true)}>Edit in a large window</Button>
        </div>
        <Hint>Sent with every run: the prompt, the repositories and the answer format (one ticket at most). Nothing about earlier tickets: the Scheduler does not know what became of them.</Hint>
        {editing && <FactoryPromptEditor title={m.name || 'Scheduler'} value={m.prompt ?? ''} onSave={(v) => onPatch({ prompt: v.trim() ? v : undefined } as Partial<SchedulerSpec>)} onClose={() => setEditing(false)} colour={machineColour(m)} />}
      </Card>
    </Columns>
  );
}

/** One of the next runs, as a leaf of a calendar: the day over the hour. */
function SlotTile({ iso, tz, first }: { iso: string; tz: string; first: boolean }) {
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', ...o }).format(new Date(iso));
  return (
    <div className={cn('flex min-w-0 flex-col items-center overflow-hidden rounded-lg border', first ? 'border-[var(--mc)]' : 'border-[var(--theme-border)]')} title={dateTime(iso, tz)}>
      <span className={cn('fx-display w-full py-0.5 text-center text-[10px] font-semibold uppercase tracking-wider', first ? 'bg-[var(--mc)] text-[var(--theme-bg-base)]' : 'bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)]')}>{part({ weekday: 'short' })} {part({ day: 'numeric', month: 'short' })}</span>
      <span className="py-2 font-mono text-lg tabular-nums leading-none">{hhmm(iso, tz)}</span>
    </div>
  );
}

/** When it runs (every day at a time, or a cron; its time zone), its next three runs, and how its dock reads on the floor. */
function ScheduleTab({ m, state, dock, onPatch, onLog }: { m: SchedulerSpec; state: SchedulerState | null; dock: ReturnType<typeof schedulerDock>; onPatch: Patch; onLog: (executionId: string, startedAt: string) => void }) {
  const settings = useFactoryStore((s) => s.snapshot?.floor.settings), floorRunning = useFactoryStore((s) => s.snapshot?.running ?? 0);
  /* the schedule as typed: saved only once it is valid */
  const [draft, setDraft] = useState<SchedulerSchedule>(m.schedule ?? { mode: 'daily', time: '04:00' });
  const [tz, setTz] = useState(m.timezone ?? 'UTC');
  /* follows what is saved when it changes, not when the same schedule comes back in a new object (a poll) */
  const savedSchedule = m.schedule ? JSON.stringify(m.schedule) : null;
  useEffect(() => { if (savedSchedule) setDraft(JSON.parse(savedSchedule) as SchedulerSchedule); }, [savedSchedule]);
  useEffect(() => { if (m.timezone) setTz(m.timezone); }, [m.timezone]);
  const preview = usePreview(draft, tz);
  const commit = useCallback((schedule: SchedulerSchedule, timezone: string) => {
    if (JSON.stringify(schedule) === JSON.stringify(m.schedule) && timezone === m.timezone) return;
    factoryApi.schedulerPreview(schedule, timezone).then((r) => { if (!r.error) onPatch({ schedule, timezone } as Partial<SchedulerSpec>); }, () => undefined);
  }, [m.schedule, m.timezone, onPatch]);
  const tzOptions = useMemo(() => [...new Set([tz, ...zones])].map((z) => ({ value: z, label: z })), [tz]);
  const setMode = (mode: 'daily' | 'cron') => {
    if (mode === draft.mode) return;
    const next: SchedulerSchedule = mode === 'cron' ? { mode: 'cron', cron: draft.mode === 'daily' ? `${Number(draft.time.split(':')[1])} ${Number(draft.time.split(':')[0])} * * *` : draft.cron } : { mode: 'daily', time: '04:00' };
    setDraft(next); commit(next, tz);
  };
  const bad = !!preview?.error, tone2 = dock.tone2 === 'bad' ? 'var(--theme-danger)' : dock.tone2 === 'warn' ? 'var(--theme-warning)' : undefined;
  return (
    <Columns>
      <Card>
        <SectionHead icon="clock">When it runs</SectionHead>
        <CardChoice label="Runs" cols={2} value={draft.mode} onChange={setMode}
          options={[{ value: 'daily', label: 'Every day at', sub: 'one time a day', icon: 'clock' }, { value: 'cron', label: 'Cron', sub: 'five fields, any rhythm', icon: 'script' }]} />
        {draft.mode === 'daily'
          ? <Input id="f-sched-time" type="time" label="Time" value={draft.time} onChange={(e) => setDraft({ mode: 'daily', time: e.target.value })} onBlur={() => commit(draft, tz)} />
          : (
            <div className={cn('flex flex-col gap-1', bad && '[&_input]:border-[var(--theme-danger)]')}>
              <Input id="f-sched-cron" label="Cron (minute hour day month weekday)" value={draft.cron} className="font-mono"
                onChange={(e) => setDraft({ mode: 'cron', cron: e.target.value })} onBlur={() => commit(draft, tz)} onKeyDown={(e) => { if (e.key === 'Enter') commit(draft, tz); }} />
              {bad && <Hint tone="danger">{preview.error}</Hint>}
            </div>
          )}
        <Select id="f-sched-tz" label="Time zone" value={tz} onChange={(e) => { setTz(e.target.value); commit(draft, e.target.value); }} options={tzOptions} />
        <Hint>A slot that falls while a run of this Scheduler is still going is skipped, not queued. Run now starts a run beside those running.</Hint>
      </Card>
      <Card>
        <SectionHead icon="list">Next 3 runs</SectionHead>
        <div aria-label="Next 3 runs">
          {preview && !bad && preview.runs.length
            ? <div className="grid grid-cols-3 gap-2">{preview.runs.map((r, i) => <SlotTile key={r} iso={r} tz={tz} first={i === 0} />)}</div>
            : bad
              ? <div className="rounded-lg border border-dashed border-[var(--theme-danger)] px-3 py-4 text-center"><Hint tone="danger">None: the schedule is not valid, and is not saved. The one before stays in use.</Hint></div>
              : <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>}
        </div>
        {!m.on && !bad && <Hint>Switched off: these are the times it would run at once switched on.</Hint>}
        <SectionHead icon="scheduler">The dock on the floor</SectionHead>
        <div className={cn('flex items-center gap-3 rounded-lg border-2 p-3', dock.dim && 'border-dashed opacity-70')} style={{ borderColor: 'color-mix(in srgb, var(--mc) 50%, transparent)', background: 'color-mix(in srgb, var(--mc) 6%, var(--theme-bg-base))' }}>
          <span className="text-[var(--mc)]" aria-hidden><FIcon name="scheduler" size={26} /></span>
          <div className="min-w-0 font-mono text-[12px] leading-relaxed">
            <div className="fx-display truncate text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--mc)]">{m.name || 'Scheduler'}</div>
            <div className="truncate">{dock.line1}</div>
            {dock.line2 && <div className="truncate" style={tone2 ? { color: legible(tone2) } : undefined}>{dock.line2}</div>}
          </div>
        </div>
        {state && state.running.length > 0 && (
          <>
            <SectionHead icon="play">Runs in flight</SectionHead>
            <ul className="flex flex-col gap-1">
              {state.running.map((r) => (
                <li key={r.runId} className="flex items-center gap-2 rounded-lg border border-[var(--theme-border)] px-2.5 py-1.5 text-xs">
                  <span aria-hidden className="h-2 w-2 flex-none rounded-full bg-[var(--theme-success)] shadow-[0_0_6px_var(--theme-success)]" />
                  <span className="font-mono">Started {new Date(r.startedAt).toLocaleTimeString()}</span>
                  <span className="ml-auto text-[var(--theme-text-secondary)]">{TRIGGER_LABEL[r.trigger]}</span>
                  {r.executionId
                    ? <Button size="sm" variant="ghost" onClick={() => onLog(r.executionId!, r.startedAt)} title="Open the live log of this run in a panel you can move and resize"><FIcon name="list" size={12} />Log</Button>
                    : <span className="text-[var(--theme-text-muted)]" title="The log opens once the agent has started">starting…</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        {settings && <Hint>Floor: {floorRunning} of {settings.maxConcurrentRuns} runs at once · 1 ticket per run</Hint>}
      </Card>
    </Columns>
  );
}

/** The ticket a run makes (one, its board, its type and priority when the agent sets none, its tags) and the arms it leaves the dock through. */
function TicketTab({ m, takers, onPatch, onOpenMachine, onOpenTicket }: { m: SchedulerSpec; takers: ArmSpec[]; onPatch: Patch; onOpenMachine: (id: string) => void; onOpenTicket: (id: string) => void }) {
  const boards = useTicketStore((s) => s.boards);
  const all = useFactoryStore((s) => s.snapshot?.tickets);
  const waiting = useMemo(() => (all ?? []).filter((t) => t.machineId === m.id), [all, m.id]);
  const d = m.defaults ?? {};
  const setDefault = (k: 'boardId' | 'type' | 'priority', v: string) => {
    const next = { ...d, [k]: v || undefined };
    for (const key of Object.keys(next) as (keyof typeof next)[]) if (!next[key]) delete next[key];
    onPatch({ defaults: Object.keys(next).length ? next : undefined } as Partial<SchedulerSpec>);
  };
  /* `source:` tags are Fleex's: refused here, and dropped by the server too */
  const setTags = (next: string[]) => {
    const kept = next.filter((t) => !t.startsWith('source:'));
    if (kept.length < next.length) toast.error('Tags starting with "source:" are set by Fleex');
    if (kept.join('\n') === schedulerTags(m).join('\n')) return;
    onPatch({ tags: kept } as Partial<SchedulerSpec>);
  };
  return (
    <Columns>
      <Card>
        <SectionHead icon="newticket">The ticket a run makes</SectionHead>
        <div className="flex items-start gap-3 rounded-lg border-2 p-3" style={{ borderColor: 'color-mix(in srgb, var(--mc) 50%, transparent)', background: 'color-mix(in srgb, var(--mc) 6%, var(--theme-bg-base))' }}>
          <span className="fx-display flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-[var(--mc)] font-mono text-xl font-bold text-[var(--theme-bg-base)]" aria-hidden>1</span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="text-xs font-semibold text-[var(--theme-text-primary)]">1 ticket per run</div>
            <Hint>The agent's answer holds one ticket at most; the Factory creates it. A run that ends without a ticket is not a failure. A run stops after 15 minutes; 3 failures in a row pause the Scheduler.</Hint>
          </div>
        </div>
        <div className={cn('flex flex-col gap-1', !d.boardId && '[&_select]:border-[var(--theme-warning)]')}>
          <Select id="f-sched-board" label="Board" value={d.boardId ?? ''} onChange={(e) => setDefault('boardId', e.target.value)}
            options={[{ value: '', label: 'choose' }, ...boards.map((b) => ({ value: b.id, label: b.name }))]} />
          {!d.boardId && <Hint tone="danger">Choose the board its tickets go to.</Hint>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select id="f-sched-type" label="Type" value={d.type ?? ''} onChange={(e) => setDefault('type', e.target.value)}
            options={[{ value: '', label: 'none' }, ...TICKET_TYPES.map((t) => ({ value: t, label: TICKET_TYPE_LABELS[t] ?? t }))]} />
          <Select id="f-sched-priority" label="Priority" value={d.priority ?? ''} onChange={(e) => setDefault('priority', e.target.value)}
            options={[{ value: '', label: 'none' }, ...TICKET_PRIORITIES.filter((p) => p !== 'none').map((p) => ({ value: p, label: p }))]} />
        </div>
        <Hint>Always on this board. Type and priority apply when the agent does not set them.</Hint>
        <div className="flex flex-col gap-1">
          <FieldLabel>Tags it carries</FieldLabel>
          <div className="flex flex-wrap items-start gap-1.5">
            <span title="Set by Fleex: every ticket of a Scheduler carries it"><TagChip>source:scheduler</TagChip></span>
            <div className="min-w-0 flex-1">
              <TagInput id="f-sched-tags" ariaLabel="Tags its tickets carry" tags={schedulerTags(m)} onChange={setTags} placeholder="Add a tag…" size="compact" commitOnBlur />
            </div>
          </div>
          <Hint>An arm or a dispatch can sort on them.</Hint>
        </div>
      </Card>
      <Card>
        <SectionHead icon="arm">Leaves through {takers.length} arm{takers.length === 1 ? '' : 's'}</SectionHead>
        {takers.length === 0 && <Notice tone="danger" icon="arm">No arm takes from here: its tickets pile up on the dock, and runs go on. Put an arm against one of its sides.</Notice>}
        <div className="flex flex-wrap gap-1.5">
          {takers.map((a) => (
            <button key={a.id} type="button" title="Open this arm" onClick={() => onOpenMachine(a.id)}
              className="flex items-center gap-1 rounded-full border border-[var(--theme-border)] px-2 py-0.5 text-xs text-[var(--theme-text-secondary)] hover:border-[var(--mc)] hover:text-[var(--theme-text-primary)]">
              <FIcon name="arm" size={12} />arm · {armCaption(a, takers) || 'anything'}
            </button>
          ))}
        </div>
        <SectionHead icon="stack">{waiting.length} waiting on the dock</SectionHead>
        {waiting.length === 0
          ? <EmptyState icon="stack" title="Nothing waits here." sub="A ticket is born on the dock and the first arm that wants it takes it." />
          : (
            <ul className="flex flex-col gap-1.5">
              {waiting.map((t) => (
                <li key={t.ticketId} className="flex items-center gap-2.5 rounded-lg border border-[var(--theme-border)] px-2.5 py-2">
                  <TicketToken info={t.info} size={22} />
                  <button type="button" onClick={() => onOpenTicket(t.ticketId)} className="min-w-0 flex-1 truncate text-left text-xs font-medium hover:underline" title="Open the ticket">
                    <span className="mr-1.5 font-mono text-[var(--theme-text-muted)]">{refOf(t.info)}</span>{t.info?.title ?? t.ticketId}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </Card>
    </Columns>
  );
}

const RUN_TONE: Record<SchedulerRun['outcome'], string> = {
  running: 'bg-[var(--theme-success)] shadow-[0_0_6px_var(--theme-success)] rounded-full', ticket: 'bg-[var(--theme-success)] rounded-full', nothing: 'bg-[var(--theme-text-muted)] rounded-full',
  failed: 'bg-[var(--theme-danger)] rounded-[1px]', skipped: 'bg-[var(--theme-warning)] rounded-full', missed: 'bg-[var(--theme-warning)] rounded-full',
};

/** What it did over the period, and its history: one line per run or skipped slot, the latest first, 50 at a time; a click unfolds what happened. */
function HistoryTab({ m, state, onOpenTicket, onRunNow, canRun, onLog }: { m: SchedulerSpec; state: SchedulerState | null; onOpenTicket: (id: string) => void; onRunNow: () => void; canRun: boolean; onLog: (executionId: string, startedAt: string) => void }) {
  const [rows, setRows] = useState<SchedulerRun[] | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const tickets = useFactoryStore((s) => s.snapshot?.tickets);
  const stats = useFactoryStore((s) => s.stats), days = useFactoryStore((s) => s.statsDays), serverTime = useFactoryStore((s) => s.snapshot?.serverTime);
  const openDeliverable = useUIStore((s) => s.openDeliverableOverlay);
  /* a run's deliverable has no ticket: read by its id, as a station's visit to an item opens its own */
  const showDeliverable = async (id: string) => { try { openDeliverable(await api.fetchDeliverable(id)); } catch { /* the API helper raised a toast */ } };
  const last = state?.last?.id ?? '', running = state?.running.length ?? 0;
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
  const tz = m.timezone;
  const titleOf = (id: string) => tickets?.find((t) => t.ticketId === id)?.info;
  const s = stats ? stats.machines.find((q) => q.machineId === m.id) ?? null : undefined;
  const dearest = stats ? Math.max(0, ...stats.machines.filter((q) => q.onFloor).map((q) => q.costUsd)) : 0;
  const ran = useMemo(() => (rows ?? []).filter((r) => r.outcome !== 'skipped' && r.outcome !== 'missed'), [rows]);
  const hist = rows ? runBars(ran, days, serverTime ?? new Date().toISOString(), 50) : null, peak = hist ? Math.max(1, ...hist.bars) : 1;
  const failures = state?.failures ?? 0;
  return (
    <Columns>
      <Card>
        <SectionHead icon="gauge" right={<PeriodSelect id="factory-scheduler-period" />}>What it did</SectionHead>
        {s === undefined ? (
          <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Gauge label={hist?.truncated ? 'Runs · latest 50' : 'Runs'} value={s?.runs ?? 0}>
                <div className="flex h-14 w-full items-end gap-px" role="img" aria-label={`${s?.runs ?? 0} runs over ${periodLabel(days).toLowerCase()}`}>
                  {(hist?.bars ?? []).map((b, i, list) => (
                    <span key={i} className={cn('min-w-px flex-1 rounded-t-[2px]', b ? 'bg-[var(--mc)]' : 'bg-[var(--theme-bg-overlay)]')}
                      style={{ height: `${Math.max(6, (b / peak) * 100)}%`, boxShadow: i === list.length - 1 && b ? '0 0 6px var(--mc)' : undefined }} />
                  ))}
                </div>
              </Gauge>
              <Dial label="Avg run" ms={s?.avgRunMs ?? null} max={15 * 60_000} />
              <Gauge label="Cost" value={money(s?.costUsd ?? 0)} sub={s?.runs ? `${money((s.costUsd ?? 0) / s.runs)}/run` : undefined}>
                <div className="relative h-14 w-9 overflow-hidden rounded-md border-2 border-[var(--theme-border-input)]" role="img" aria-label={`Cost ${money(s?.costUsd ?? 0)}, against the dearest station of the floor`}>
                  <span className="absolute inset-x-0 bottom-0 bg-[var(--mc)] opacity-80" style={{ height: `${dearest ? ((s?.costUsd ?? 0) / dearest) * 100 : 0}%` }} />
                </div>
              </Gauge>
            </div>
            <div className="grid grid-cols-3 gap-2 @max-[700px]:grid-cols-1">
              <LampTile label="Tickets" value={s?.outcomes.ticket ?? 0} on={!!s?.outcomes.ticket} tone="var(--theme-success)" />
              <LampTile label="Failed" value={s?.failed ?? 0} on={!!s?.failed} tone="var(--theme-danger)" />
              <LampTile label="Fail streak" value={`${failures}/3`} on={failures > 0} tone={failures >= 3 ? 'var(--theme-danger)' : 'var(--theme-warning)'} />
            </div>
            {s ? <OutcomeBelt s={s} order={['ticket', 'nothing']} /> : <Hint>Nothing ran here over this period.</Hint>}
          </>
        )}
      </Card>
      <Card>
        <SectionHead icon="list">Runs and slots</SectionHead>
        {rows === null ? <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8" />)}</div>
          : rows.length === 0 ? <EmptyState icon="scheduler" title="No run yet" sub="A run shows up here with what it proposed, how long it took and what it cost." action={<Button size="sm" variant="primary" className="mt-1" disabled={!canRun} onClick={onRunNow}><FIcon name="play" size={13} />Run now</Button>} />
          : (
            <ol className="flex flex-col">
              {rows.map((r) => {
                const info = r.ticketId ? titleOf(r.ticketId) : null;
                const slot = r.outcome === 'skipped' || r.outcome === 'missed';
                const dur = r.finishedAt && !slot ? Date.parse(r.finishedAt) - Date.parse(r.startedAt) : null;
                const word = outcomeWord(r, tz).toLowerCase().replace(/^./, (c) => c.toUpperCase());
                const on = open === r.id;
                return (
                  <li key={r.id} className="border-t border-[var(--theme-border)] py-1.5 first:border-t-0">
                    <div role="button" tabIndex={0} aria-expanded={on} onClick={() => setOpen(on ? null : r.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(on ? null : r.id); } }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]">
                      <span aria-hidden className={cn('h-2 w-2 flex-none', RUN_TONE[r.outcome])} />
                      <span className="min-w-0 flex-1 truncate">
                        {r.ticketId
                          ? <button type="button" className="max-w-full truncate hover:underline" onClick={(e) => { e.stopPropagation(); onOpenTicket(r.ticketId!); }}>{info ? `#${info.displayId} ${info.title}` : 'Open the ticket'}</button>
                          : <span className={r.outcome === 'failed' ? 'font-semibold text-[var(--theme-danger)]' : slot ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-secondary)]'}>{word}</span>}
                      </span>
                      {r.ticketId && <span className="flex-none font-mono text-[var(--theme-text-secondary)]">{word}</span>}
                      <span className="w-12 flex-none text-right font-mono text-[var(--theme-text-muted)]" title="Duration">{dur == null ? '—' : span(dur)}</span>
                      <span className="w-14 flex-none text-right font-mono" title="Cost">{r.costUsd == null ? '—' : money(r.costUsd)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 pl-4 text-[11px] text-[var(--theme-text-muted)]">
                      {dateTime(r.dueAt && r.trigger !== 'run_now' && r.outcome !== 'missed' ? r.startedAt : r.dueAt ?? r.startedAt, tz)}
                      <span className="fx-display rounded-full border border-[var(--theme-border)] px-1.5 text-[9.5px] font-semibold uppercase tracking-wider">{TRIGGER_LABEL[r.trigger]}</span>
                    </div>
                    {on && (
                      <div className="mt-1 whitespace-pre-wrap break-words pl-4 text-[11px] text-[var(--theme-text-secondary)]">
                        {r.outcome === 'ticket' && <>The Factory created the ticket from the agent's answer.{r.reason ? ` ${r.reason}.` : ''}</>}
                        {r.outcome === 'nothing' && <>Agent's reason: “{r.reason}”</>}
                        {r.outcome === 'running' && <>Still running.</>}
                        {(r.outcome === 'failed' || slot) && <span className={r.outcome === 'failed' ? 'font-mono text-[var(--theme-danger)]' : undefined}>{r.reason}</span>}
                        {r.deliverableId && <> · <button type="button" className="underline" onClick={() => void showDeliverable(r.deliverableId!)}>Open deliverable</button></>}
                        {/* a running line may have been read before its agent started: the snapshot knows its execution sooner */}
                        {(() => { const ex = r.executionId ?? state?.running.find((x) => x.runId === r.id)?.executionId; return ex ? <> · <button type="button" className="underline" onClick={() => onLog(ex, r.startedAt)}>{r.outcome === 'running' ? 'Open its live log' : 'Open its log'}</button></> : null; })()}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        {more && <div><Button size="sm" onClick={loadMore}>Show more</Button></div>}
      </Card>
    </Columns>
  );
}
