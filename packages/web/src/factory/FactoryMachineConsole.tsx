import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { TicketStatus } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { ModelSelect } from '../components/agents/ModelSelect';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { useSkillStore } from '../stores/skillStore';
import { usePanelStore } from '../stores/panelStore';
import { useTicketStore } from '../stores/ticketStore';
import { cn } from '../lib/cn';
import { toast } from '../lib/toast';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import type { FactoryView } from './renderer';
import { armCaption, armColor, takesQuestions } from './armRules';
import { CONSOLE_TAB } from './popupTabs';
import { CloseButton, ConsoleTabs, EmptyState, FactoryConsolePopup, legible, Plate, SectionHead, Skeleton, type Counter, type TabSpec } from './FactoryConsolePopup';
import { CommitInput, DX, DY, machineIcon, machineKind, PHASE, ScriptSettings, STATUS_OPTIONS, when } from './FactoryMachinePopup';
import { FactoryPromptEditor } from './FactoryPromptEditor';
import { FactoryArmForm } from './FactoryArmForm';
import { SetupJev } from './FactoryJevSetup';
import { describeVerdict, jevRoute } from './jev';
import { DEFAULT_FALLBACK, dispatchOutcomes, STARTER_RULES } from './dispatch';
import { PeriodSelect, periodLabel } from './FactoryStatsBits';
import { TicketGlyphs, TicketToken } from './FactoryTicketMeta';
import { money, since, span } from './format';
import { FIcon } from './icons';
import { MAX_PLACES } from './layoutOps';
import { refOf, SOURCE_LABEL } from './items';
import { scriptOutcomes, whatRuns, scriptOf } from './script';
import {
  armFor, badgesOf, familyOf, lampOf, machineColour, normalizeOutcome, openingTab, outcomeSuggestions, rememberTab, runBars, TABS, waitingOnYou, type TabId,
} from './stationConsole';
import { canSetAside, humanCall, QUESTION_OUTCOME, RUNS, SET_ASIDE, type ArmSpec, type FactoryRun, type FactoryTicket, type MachineSpec, type MachineStats, type StationExec, type StationSpec, type ZoneSpec, type DispatchRule, type ZoneBatch } from './types';
import { localZone } from './timeRules';
import { ZoneHoursField } from './ZoneHoursField';
import { ZoneSlotsField } from './ZoneSlotsField';
import { FactoryZoneRuns } from './FactoryZoneRuns';

const REFRESH_MS = 4000;
const TAB_LABEL = CONSOLE_TAB;
type Patch = (patch: Partial<MachineSpec>) => void;
type Box = StationSpec | ZoneSpec;

export const Hint = ({ children, tone }: { children: ReactNode; tone?: 'warning' | 'danger' }) => (
  <p className={cn('text-xs', tone === 'danger' ? 'text-[var(--theme-danger)]' : tone === 'warning' ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{children}</p>
);
export const FieldLabel = ({ children }: { children: ReactNode }) => <span className="fx-display text-xs font-medium text-[var(--theme-text-secondary)]">{children}</span>;
/** A panel of the console: a frame that groups what goes together. */
export const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('flex min-w-0 flex-col gap-3 fx-card rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg-base)]/40 p-3.5', className)}>{children}</div>
);
export const Columns = ({ children, wide }: { children: ReactNode; wide?: 'left' | 'right' }) => (
  <div className={cn('grid grid-cols-1 gap-3', wide === 'left' ? '@min-[700px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]' : wide === 'right' ? '@min-[700px]:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]' : '@min-[700px]:grid-cols-2')}>{children}</div>
);

/** A choice drawn as cards, each with its icon (a radio group: arrows move between them). */
export function CardChoice<T extends string>({ label, value, options, onChange, cols = 3 }: { label: string; value: T; options: { value: T; label: string; sub: string; icon: string }[]; onChange: (v: T) => void; cols?: 2 | 3 }) {
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = options[(i + d + options.length) % options.length]!;
    onChange(next.value);
    const group = e.currentTarget.parentElement;
    window.setTimeout(() => group?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus());
  };
  return (
    <div className="flex flex-col gap-1">
      <FieldLabel>{label}</FieldLabel>
      <div role="radiogroup" aria-label={label} className={cn('grid gap-1.5', cols === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
        {options.map((o, i) => {
          const on = o.value === value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} data-value={o.value} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)} onKeyDown={(e) => move(e, i)}
              className={cn('flex min-w-0 flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]',
                on ? 'border-[var(--mc)] bg-[color-mix(in_srgb,var(--mc)_14%,transparent)]' : 'border-[var(--theme-border)] hover:border-[var(--theme-border-input)]')}>
              <span className={on ? 'text-[var(--mc)]' : 'text-[var(--theme-text-muted)]'}><FIcon name={o.icon} size={18} /></span>
              <span className="text-xs font-semibold">{o.label}</span>
              <span className="text-[11px] leading-tight text-[var(--theme-text-muted)]">{o.sub}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The phase of a ticket, as a coloured pill. */
function PhasePill({ t }: { t: FactoryTicket }) {
  const text = t.phase === 'zone' && t.released ? 'released, waits for an arm' : t.phase === 'review' ? 'waits for your decision' : t.phase === 'question' ? 'asked a question' : PHASE[t.phase];
  const tone = t.phase === 'running' ? 'var(--theme-success)' : t.phase === 'failed' ? 'var(--theme-danger)' : t.phase === 'review' || t.phase === 'question' ? 'var(--theme-warning)' : 'var(--theme-text-muted)';
  return (
    <span className="fx-display flex-none rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider" style={{ color: legible(tone), borderColor: `color-mix(in srgb, ${tone} 50%, transparent)` }}>{text}</span>
  );
}

/** Where the run of a ticket on its way out of a zone stands: running, about to run (again), or failed and set aside. */
function ReleaseRunPill({ run }: { run: NonNullable<FactoryTicket['releaseRun']> }) {
  const text = run.status === 'running' ? 'agent running' : run.status === 'failed' ? 'agent failed' : run.attempts ? `agent retries · ${run.attempts} of 3` : 'agent about to run';
  const tone = run.status === 'running' ? 'var(--theme-success)' : run.status === 'failed' ? 'var(--theme-danger)' : 'var(--theme-warning)';
  return (
    <span className="fx-display flex-none rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider" style={{ color: legible(tone), borderColor: `color-mix(in srgb, ${tone} 50%, transparent)` }}>{text}</span>
  );
}

/** One cell per place, full for the places taken. */
const PlaceCells = ({ cap, used }: { cap: number; used: number }) => (
  <span className="flex flex-wrap gap-0.5" role="img" aria-label={`${Math.min(used, cap)} of ${cap} places taken`}>
    {Array.from({ length: Math.min(cap, 50) }, (_, i) => (
      <span key={i} className={cn('h-2.5 w-2.5 rounded-[3px] border', i < used ? 'border-[var(--mc)] bg-[var(--mc)]' : 'border-[var(--theme-border-input)]')} />
    ))}
  </span>
);

/** The tickets a station or a zone holds: what each waits for and since when, with the action it needs. */
function InsideTab({ m, tickets, now, onOpenTicket }: { m: Box; tickets: FactoryTicket[]; now: string; onOpenTicket: (ticketId: string) => void }) {
  const store = useFactoryStore();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = needle ? tickets.filter((t) => (t.info?.title ?? '').toLowerCase().includes(needle) || String(t.info?.displayId ?? '').includes(needle)) : tickets;
  /* a ticket whose run on its way out is ahead or failed is already let out: Retry and Let it out are its actions */
  const held = tickets.filter((t) => t.phase === 'zone' && !t.released && !t.releaseRun);
  return (
    <div className="flex flex-col gap-3">
      <SectionHead icon="stack" right={held.length > 1 ? <Button size="sm" variant="primary" onClick={() => { for (const t of held) void store.release(t.ticketId); }}>Release all {held.length}</Button> : undefined}>
        {tickets.length} ticket{tickets.length === 1 ? '' : 's'} inside{m.kind === 'station' ? ` of ${m.cap}` : ''}
      </SectionHead>
      {m.kind === 'station' && <PlaceCells cap={m.cap} used={tickets.length} />}
      {tickets.length > 6 && <Input id="factory-machine-search" aria-label="Filter the tickets" placeholder="Filter by title or number" value={q} onChange={(e) => setQ(e.target.value)} />}
      {tickets.length === 0 && <EmptyState icon="stack" title="Nothing here right now." sub={m.kind === 'zone' && m.inbound ? 'Tickets you hand over land here.' : 'Tickets show up here when an arm brings them in.'} />}
      {tickets.length > 0 && shown.length === 0 && <EmptyState icon="stack" title="No ticket matches." />}
      <ul className="flex flex-col gap-1.5">
        {shown.map((t) => {
          const you = humanCall(t) !== null;
          return (
            <li key={t.ticketId} className={cn('flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg border px-2.5 py-2',
              you ? 'border-[color-mix(in_srgb,var(--theme-warning)_55%,transparent)] bg-[color-mix(in_srgb,var(--theme-warning)_8%,transparent)]' : 'border-[var(--theme-border)]')}>
              <TicketToken info={t.info} size={22} />
              <button type="button" onClick={() => onOpenTicket(t.ticketId)} className="min-w-0 flex-1 basis-48 text-left" title="Open the ticket">
                <div className="truncate text-xs font-medium hover:underline"><span className="mr-1.5 font-mono text-[var(--theme-text-muted)]">{refOf(t.info)}</span>{t.info?.title ?? t.ticketId}</div>
                {(t.note || t.outcome) && (
                  <div className={cn('truncate text-[11px]', you ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{[t.outcome, t.note].filter(Boolean).join(' · ')}</div>
                )}
                {t.releaseRun?.error && <div className="truncate text-[11px] text-[var(--theme-danger)]" title={t.releaseRun.error}>{t.releaseRun.error}</div>}
              </button>
              {t.releaseRun ? <ReleaseRunPill run={t.releaseRun} /> : <PhasePill t={t} />}
              <TicketGlyphs info={t.info ? { ...t.info, favorite: false } : null} />
              <span className="flex flex-none items-center gap-1 font-mono text-[11px] text-[var(--theme-text-secondary)]" title={`Here since ${when(t.since)}`}><FIcon name="clock" size={12} />{span(since(t.since, now))}</span>
              <span className="flex flex-none flex-wrap items-center gap-1">
                {t.phase === 'review' && m.kind === 'station' && <span className="text-[11px] text-[var(--theme-text-muted)]">Leave by</span>}
                {t.phase === 'review' && m.kind === 'station' && m.outcomes.map((o, i) => <Button key={o} size="sm" variant={i === 0 ? 'primary' : 'secondary'} onClick={() => store.resolve(t.ticketId, o)}>{o}</Button>)}
                {t.phase === 'zone' && !t.released && !t.releaseRun && <Button size="sm" variant="primary" onClick={() => store.release(t.ticketId)}>Release</Button>}
                {t.releaseRun?.status === 'failed' && <Button size="sm" variant="primary" onClick={() => store.releaseRun(t.ticketId, 'retry')} title="Runs the zone's agent on it again, from its first try">Retry</Button>}
                {t.releaseRun && <Button size="sm" onClick={() => store.releaseRun(t.ticketId, 'skip')} title={t.releaseRun.status === 'running' ? "Stops the zone's agent and lets it out now, without it" : "Lets it out now, without the zone's agent"}>Let it out</Button>}
                {t.phase === 'question' && <Button size="sm" variant="primary" onClick={() => onOpenTicket(t.ticketId)}>Answer</Button>}
                {SET_ASIDE.includes(t.phase) && t.phase !== 'question' && <Button size="sm" variant="primary" onClick={() => store.putBack(t.ticketId)}>Run again</Button>}
                {canSetAside(t, m) && <Button size="sm" onClick={() => store.setAside(t.ticketId)} title={t.phase === 'running' ? 'Stops the run and keeps the ticket here until you put it back' : 'Keeps the ticket here until you put it back'}>Set aside</Button>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}


/** What an agent, skill or panel station runs, and its instructions. */
function SetupRuns({ m, onPatch }: { m: StationSpec; onPatch: Patch }) {
  const [editing, setEditing] = useState(false);
  const personas = useAgentPersonaStore((s) => s.personas), skills = useSkillStore((s) => s.skills), panels = usePanelStore((s) => s.panels);
  const skill = m.exec === 'skill' ? skills.find((s) => s.commandName === m.ref) ?? null : null;
  const persona = m.exec === 'agent' ? personas.find((p) => p.name === m.ref) ?? null : skill ? personas.find((p) => p.id === skill.personaId) ?? null : null;
  const refs = [...new Set([m.ref ?? '', ...(m.exec === 'agent' ? personas.map((p) => p.name) : m.exec === 'skill' ? skills.map((s) => s.commandName) : panels.map((p) => p.name))])].filter(Boolean);
  const what = m.exec === 'agent' ? 'persona' : m.exec;
  const prompt = m.prompt?.trim() ? m.prompt : '';
  return (
    <Columns>
      <Card>
        <SectionHead icon={m.exec}>What runs</SectionHead>
        <CommitInput id="f-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v })} />
        <CardChoice label="Runs" value={m.exec as 'agent' | 'skill' | 'panel'} onChange={(v) => { if (v !== m.exec) onPatch({ exec: v as StationExec, ref: '' } as Partial<StationSpec>); }}
          options={[{ value: 'agent', label: 'Agent', sub: 'an agent (persona)', icon: 'agent' }, { value: 'skill', label: 'Skill', sub: 'a skill', icon: 'skill' }, { value: 'panel', label: 'Panel', sub: 'a panel', icon: 'panel' }]} />
        <div className={cn('flex flex-col gap-1', !m.ref && '[&_select]:border-[var(--theme-warning)]')}>
          <Select id="f-ref" label={m.exec === 'agent' ? 'Persona' : m.exec === 'skill' ? 'Skill' : 'Panel'} value={m.ref ?? ''} onChange={(e) => onPatch({ ref: e.target.value } as Partial<StationSpec>)}
            options={[{ value: '', label: 'choose' }, ...refs.map((r) => ({ value: r, label: r }))]} />
          {!m.ref && <Hint tone="warning">No {what} chosen: this station takes tickets in and starts nothing on them.</Hint>}
        </div>
        {m.exec === 'agent' && (
          <CardChoice label="Mode" value={m.mode ?? 'edit'} onChange={(v) => onPatch({ mode: v } as Partial<StationSpec>)}
            options={[{ value: 'edit', label: 'edit', sub: 'can change code', icon: 'edit' }, { value: 'plan', label: 'plan', sub: 'reads, proposes', icon: 'plan' }, { value: 'talk', label: 'talk', sub: 'no workspace', icon: 'person' }]} />
        )}
        {(m.exec === 'agent' || m.exec === 'skill') && (
          <div className="flex flex-col gap-1">
            <FieldLabel>Model</FieldLabel>
            <ModelSelect id="f-model" ariaLabel="Model this station runs on" value={m.model ?? ''} onChange={(v) => onPatch({ model: v || undefined } as Partial<StationSpec>)}
              leadingOption={{ value: '', label: persona?.model ? `The persona's own (${persona.model})` : "The persona's own" }} />
            {m.model && <Hint>Runs on this model here, whatever {persona?.name || (m.exec === 'agent' && m.ref) || 'the persona'} is set to elsewhere.</Hint>}
          </div>
        )}
      </Card>
      <Card>
        <SectionHead icon="edit">Instructions for this station</SectionHead>
        <button type="button" onClick={() => setEditing(true)} title="Open the editor"
          className="relative max-h-[210px] overflow-hidden rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] px-3 py-2 text-left font-mono text-xs leading-relaxed hover:border-[var(--mc)]">
          {prompt ? <span className="whitespace-pre-wrap break-words">{prompt}</span> : <span className="font-sans text-[var(--theme-text-muted)]">What the agent should do here</span>}
          {prompt && <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[var(--theme-bg-base)] to-transparent" />}
        </button>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-[var(--theme-text-muted)]">{prompt ? `${prompt.split('\n').length} lines · ${prompt.length.toLocaleString('en-US')} characters` : 'None yet'}</span>
          <Button size="sm" onClick={() => setEditing(true)}>Edit in a large window</Button>
        </div>
        {editing && <FactoryPromptEditor title={m.name || 'Station'} value={m.prompt ?? ''} onSave={(v) => onPatch({ prompt: v } as Partial<StationSpec>)} onClose={() => setEditing(false)} colour={machineColour(m)} />}
      </Card>
    </Columns>
  );
}

/** A prompt, shown cut short: it is written in the large editor. */
function PromptField({ title, value, placeholder, colour, onSave }: { title: string; value: string; placeholder: string; colour: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const prompt = value.trim() ? value : '';
  return (
    <>
      <button type="button" onClick={() => setEditing(true)} title="Open the editor"
        className="relative max-h-[210px] overflow-hidden rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] px-3 py-2 text-left font-mono text-xs leading-relaxed hover:border-[var(--mc)]">
        {prompt ? <span className="whitespace-pre-wrap break-words">{prompt}</span> : <span className="font-sans text-[var(--theme-text-muted)]">{placeholder}</span>}
        {prompt && <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[var(--theme-bg-base)] to-transparent" />}
      </button>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-[var(--theme-text-muted)]">{prompt ? `${prompt.split('\n').length} lines · ${prompt.length.toLocaleString('en-US')} characters` : 'None yet'}</span>
        <Button size="sm" onClick={() => setEditing(true)}>Edit in a large window</Button>
      </div>
      {editing && <FactoryPromptEditor title={title} value={value} onSave={onSave} onClose={() => setEditing(false)} colour={colour} />}
    </>
  );
}

/**
 * A splitter: the persona that reads the ticket and proposes, what it is allowed (how many tickets, an epic or not),
 * and what it is told to look for. What it proposes is created by the Factory, never by the agent.
 */
function SetupSplit({ m, onPatch }: { m: StationSpec; onPatch: Patch }) {
  const personas = useAgentPersonaStore((s) => s.personas);
  const persona = personas.find((p) => p.name === m.ref) ?? null;
  const refs = [...new Set([m.ref ?? '', ...personas.map((p) => p.name)])].filter(Boolean);
  const split = m.split ?? {}, max = split.max ?? 8, epic = split.epic ?? 'auto';
  const set = (next: Partial<NonNullable<StationSpec['split']>>) => onPatch({ split: { ...split, ...next } } as Partial<StationSpec>);
  return (
    <Columns>
      <Card>
        <SectionHead icon="split">Who splits</SectionHead>
        <CommitInput id="f-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v })} />
        <div className={cn('flex flex-col gap-1', !m.ref && '[&_select]:border-[var(--theme-warning)]')}>
          <Select id="f-ref" label="Persona" value={m.ref ?? ''} onChange={(e) => onPatch({ ref: e.target.value } as Partial<StationSpec>)}
            options={[{ value: '', label: 'choose' }, ...refs.map((r) => ({ value: r, label: r }))]} />
          {!m.ref && <Hint tone="warning">No persona chosen: this splitter takes tickets in and starts nothing on them.</Hint>}
        </div>
        <div className="flex flex-col gap-1">
          <FieldLabel>Model</FieldLabel>
          <ModelSelect id="f-model" ariaLabel="Model this splitter runs on" value={m.model ?? ''} onChange={(v) => onPatch({ model: v || undefined } as Partial<StationSpec>)}
            leadingOption={{ value: '', label: persona?.model ? `The persona's own (${persona.model})` : "The persona's own" }} />
        </div>
        <Hint>It runs in plan mode: it reads the ticket and its repositories, and writes nothing. It answers with a plan; the Factory carries it out.</Hint>
      </Card>
      <Card>
        <SectionHead icon="list">What it may do</SectionHead>
        <CardChoice label="An epic" value={epic} onChange={(v) => set({ epic: v })}
          options={[{ value: 'auto', label: 'Its agent decides', sub: 'an epic when the tickets serve one goal', icon: 'agent' }, { value: 'always', label: 'Always', sub: 'every split makes an epic', icon: 'list' }, { value: 'never', label: 'Never', sub: 'tickets only', icon: 'split' }]} />
        <CommitInput id="f-split-max" label="At most this many tickets from one (2 to 20)" value={String(max)} onCommit={(v) => set({ max: Math.max(2, Math.min(20, Math.floor(Number(v)) || 8)) })} />
        <label className="flex cursor-pointer items-start gap-2 text-xs">
          <input type="checkbox" checked={split.resplit === true} onChange={(e) => set({ resplit: e.target.checked || undefined })} className="mt-0.5 accent-[var(--theme-accent)]" />
          <span>Split again a ticket born of a split<span className="block text-[var(--theme-text-muted)]">Off: a ticket tagged from:… goes straight through, by pass, without a run. A splitter then never feeds on what it made.</span></span>
        </label>
        <div className="flex flex-col gap-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-base)] p-2.5 text-xs leading-relaxed">
          <div><span className="font-mono text-[var(--mc)]">promoted</span> · the ticket became an epic{epic === 'never' ? ' (never here)' : ''}: its description is given to every run of the tickets created.</div>
          <div><span className="font-mono text-[var(--mc)]">split</span> · the ticket was replaced by several{epic === 'always' ? ' (never here: always an epic)' : ''}, with no epic.</div>
          <div><span className="font-mono text-[var(--mc)]">pass</span> · it stays as it is and goes on.</div>
        </div>
        <Hint>Every ticket created carries the tag from:&lt;number&gt; and, at the top of its thread, which ticket it comes from. The ticket they replace is told which ones, then cancelled, and leaves the floor. The new tickets are born here, done: an arm on promoted and split sends them on. They start from the main branch and must each stand alone; put a zone released by hand behind this station to order them yourself.</Hint>
      </Card>
      <Card>
        <SectionHead icon="edit">What to look for</SectionHead>
        <PromptField title={m.name || 'Splitter'} value={m.prompt ?? ''} placeholder="When a ticket should be split here, and along which lines (by repository, by user-visible slice, by risk…)" colour={machineColour(m)} onSave={(v) => onPatch({ prompt: v } as Partial<StationSpec>)} />
        <Hint>How to answer (pass, split or epic; independent tickets; never create them itself) is told to the agent after this, whatever you write.</Hint>
      </Card>
    </Columns>
  );
}

/** A script station: its lines, wide; its name and what runs, narrow. */
function SetupScript({ m, onPatch }: { m: StationSpec; onPatch: Patch }) {
  const runs = whatRuns(scriptOf(m.script));
  return (
    <Columns wide="left">
      <Card><SectionHead icon="script">Lines</SectionHead><ScriptSettings key={m.id} script={m.script} onChange={(script) => onPatch({ script, outcomes: scriptOutcomes(script) } as Partial<StationSpec>)} /></Card>
      <Card>
        <SectionHead icon="script">What runs</SectionHead>
        <CommitInput id="f-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v })} />
        <div className="flex flex-col gap-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-base)] p-2.5 text-xs">
          <div><span className="fx-display mr-1 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">A ticket</span><span className="font-mono">{runs.ticket.join(' · ') || 'nothing'}</span></div>
          <div><span className="fx-display mr-1 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">An item</span><span className="font-mono">{runs.item.join(' · ') || 'nothing'}</span></div>
        </div>
      </Card>
    </Columns>
  );
}

/* a small square key of a table's line: all of a line's are the same */
const SQUARE = 'h-7 w-7 flex-none !p-0';
/**
 * A dispatch station: its table, in order (the first rule whose conditions all hold names the lane), and where what no
 * rule takes goes. A rule is an arm's conditions and a lane; the lanes are its outcomes, so the doors follow.
 */
function SetupDispatch({ m, view, onPatch }: { m: StationSpec; view: FactoryView; onPatch: Patch }) {
  const layout = useFactoryStore((s) => s.layout);
  const rules = m.rules ?? [], fallback = m.fallback ?? DEFAULT_FALLBACK;
  const save = (next: DispatchRule[], fb = fallback) => onPatch({ rules: next, fallback: fb, outcomes: dispatchOutcomes(next, fb) } as Partial<StationSpec>);
  const edit = (i: number, rule: Partial<DispatchRule>) => save(rules.map((r, j) => (j === i ? { ...r, ...rule } : r)));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rules.length) return; const next = [...rules]; [next[i], next[j]] = [next[j]!, next[i]!]; save(next); };
  const lane = (raw: string) => { const v = normalizeOutcome(raw); return v === QUESTION_OUTCOME ? '' : v; };
  return (
    <Columns wide="left">
      <Card>
        <SectionHead icon="dispatch">Rules, in order</SectionHead>
        <Hint>The first rule whose conditions all hold sends the ticket to its lane. A condition on the outcome reads what the station before concluded (a Qualify station's unsure, for instance).</Hint>
        {rules.length === 0 && <Hint tone="warning">No rule: this station keeps what it takes until it has one.</Hint>}
        {/* the table: a rule a line (its rank, its lane, its conditions, its place in the order), the columns named once */}
        {rules.length > 0 && (
          <div aria-hidden className="fx-display -mb-1.5 flex items-center gap-2 px-2 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--theme-text-muted)]">
            <span className="w-4 flex-none" /><span className="w-32 flex-none @max-[700px]:w-24">Lane</span><span>When all of</span>
          </div>
        )}
        <div className="flex flex-col gap-1">
          {layout && rules.map((r, i) => (
            <div key={i} role="group" aria-label={`Rule ${i + 1}`} className="flex items-start gap-2 rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-surface)]/60 px-2 py-1">
              <span className="w-4 flex-none pt-1.5 text-right font-mono text-[11px] text-[var(--theme-text-muted)]">{i + 1}</span>
              <div className="w-32 flex-none @max-[700px]:w-24"><CommitInput bare className="w-full px-2 py-1 font-mono text-xs font-semibold" id={`f-rule-${i}`} label="Lane" value={r.to} onCommit={(v) => { const to = lane(v); if (to) edit(i, { to }); }} /></div>
              {/* the conditions are an arm's: the form is the arm's own, standing for an arm that would leave this station */}
              <div className="min-w-0 flex-1">
                <FactoryArmForm compact links={false} key={`${m.id}:${i}:${rules.length}`} arm={{ id: `${m.id}:rule:${i}`, kind: 'arm', x: m.x + m.w, y: m.y, w: 1, h: 1, dir: 0, when: r.when }}
                  view={view} layout={layout} heading={r.when.length ? 'When' : 'When (no condition: anything)'} onChange={(when) => edit(i, { when })} />
              </div>
              <div className="flex flex-none gap-1">
                <Button size="sm" variant="ghost" className={SQUARE} aria-label="Earlier" title="Earlier: read before the rule above" disabled={i === 0} onClick={() => move(i, -1)}><FIcon name="up" size={13} /></Button>
                <Button size="sm" variant="ghost" className={SQUARE} aria-label="Later" title="Later: read after the rule below" disabled={i === rules.length - 1} onClick={() => move(i, 1)}><FIcon name="down" size={13} /></Button>
                <Button size="sm" variant="ghost" className={SQUARE} aria-label="Remove this rule" title="Remove this rule" onClick={() => save(rules.filter((_, j) => j !== i))}><FIcon name="trash" size={13} /></Button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => save([...rules, { when: [], to: `lane-${rules.length + 1}` }])}>Add a rule</Button>
          {rules.length === 0 && <Button size="sm" variant="secondary" onClick={() => save(STARTER_RULES.map((r) => ({ ...r, when: r.when.map((c) => ({ ...c, values: [...c.values] })) })))}>Start from the usual lanes</Button>}
        </div>
      </Card>
      <Card>
        <SectionHead icon={machineIcon(m)}>This station</SectionHead>
        <CommitInput id="f-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v })} />
        <SectionHead icon="dispatch">Otherwise</SectionHead>
        <CommitInput id="f-fallback" label="Lane when no rule holds" value={fallback} onCommit={(v) => save(rules, lane(v) || DEFAULT_FALLBACK)} />
        <Hint>Lanes: {dispatchOutcomes(rules, fallback).join(' · ')}. Each leaves through the arm that takes its outcome (Routing). Nothing runs here and nothing waits: the ticket is read again as it arrives, and the lane and the rule that chose it are written in its thread.</Hint>
      </Card>
    </Columns>
  );
}

/** The arms a machine leaves through, each opening; or what it means when there is none. */
/** An arm's colour as the floor paints it: the one it was given, amber when it sorts, grey when it takes whatever comes. */
const inkOf = (a: ArmSpec) => armColor(a, { plain: 'var(--theme-text-secondary)', sorts: 'var(--theme-warning)' });
const armVar = (a: ArmSpec) => ({ '--arm': inkOf(a) }) as CSSProperties;
/**
 * An arm drawn as on the floor, lying from a station to what it feeds: its pivot, its beam in its colour, what it
 * takes on a tag of that colour, its hand and the arrow under it.
 */
function ArmWire({ arm, caption, onOpen }: { arm: ArmSpec; caption: string; onOpen: () => void }) {
  return (
    <button type="button" title="Open this arm" aria-label={`arm · ${caption}`} onClick={onOpen} style={armVar(arm)} className="fx-arm group flex h-7 min-w-0 items-center outline-none">
      <span aria-hidden className="fx-arm-pivot" />
      <span aria-hidden className="fx-arm-beam min-w-2 flex-1" />
      <span className="fx-arm-tag min-w-0 flex-none truncate rounded px-1.5 py-px font-mono text-[10.5px] @max-[700px]:hidden" title={`arm · ${caption}`}>{caption}</span>
      <span aria-hidden className="fx-arm-beam min-w-2 flex-1" />
      <span aria-hidden className="fx-arm-hand" />
      <span aria-hidden className="fx-arm-arrow" />
    </button>
  );
}
function Takers({ m, takers, onOpenMachine }: { m: Box; takers: ArmSpec[]; onOpenMachine: (id: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <SectionHead icon="arm">Leaves through {takers.length} arm{takers.length === 1 ? '' : 's'}</SectionHead>
      {takers.length === 0 && (m.kind === 'zone' && m.inbound
        ? <Hint>No arm here, and none is needed: drag tickets out by hand. Put an arm against a side to let released tickets leave on their own.</Hint>
        : <Hint tone="danger">No arm takes from here: tickets will pile up. Put an arm against one of its sides.</Hint>)}
      <div className="flex flex-wrap gap-1.5">
        {takers.map((a) => (
          <button key={a.id} type="button" title="Open this arm" onClick={() => onOpenMachine(a.id)}
            style={armVar(a)}
            className="fx-arm-tag flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--arm)_45%,transparent)] px-2 py-0.5 font-mono text-[11px] hover:border-[var(--arm)]">
            <span aria-hidden className="fx-arm-hand !h-2.5 !w-2.5 !border-2" />arm · {armCaption(a, takers) || 'anything'}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The places of a station as bays: one per place, a ticket in each taken one, the queue beyond. Past twelve, cells.
 * One fewer or one more, saved at once, within the bounds the station always had.
 */
function Places({ m, tickets, onPatch }: { m: StationSpec; tickets: FactoryTicket[]; onPatch: Patch }) {
  const max = RUNS.includes(m.exec) ? MAX_PLACES : 50, set = (cap: number) => onPatch({ cap: Math.max(1, Math.min(max, cap)) } as Partial<StationSpec>);
  const extra = tickets.length - m.cap;
  return (
    <div className="flex flex-col gap-2">
      <SectionHead icon="stack" right={
        <span className="flex items-center gap-1">
          <Button size="sm" variant="secondary" aria-label="One place fewer" disabled={m.cap <= 1} onClick={() => set(m.cap - 1)}>−</Button>
          <span className="w-7 text-center font-mono text-sm tabular-nums" aria-live="polite" aria-label={`${m.cap} places`}>{m.cap}</span>
          <Button size="sm" variant="secondary" aria-label="One place more" disabled={m.cap >= max} onClick={() => set(m.cap + 1)}>+</Button>
        </span>}>Places (tickets worked on at once)</SectionHead>
      {m.cap > 12 ? (
        <div className="flex items-center gap-2"><PlaceCells cap={m.cap} used={tickets.length} /><span className="text-xs text-[var(--theme-text-muted)]">{Math.min(tickets.length, m.cap)} of {m.cap} taken</span></div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: m.cap }, (_, i) => {
            const t = tickets[i];
            return t ? (
              <div key={i} className="flex h-14 w-16 flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-[var(--mc)] bg-[color-mix(in_srgb,var(--mc)_10%,transparent)]">
                <TicketToken info={t.info} size={20} /><span className="font-mono text-[10px]">{refOf(t.info)}</span>
              </div>
            ) : (
              <div key={i} className="flex h-14 w-16 items-center justify-center rounded-lg border border-[var(--theme-border-input)] text-[10px] uppercase tracking-wider text-[var(--theme-text-muted)]"
                style={{ backgroundImage: 'repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--theme-text-muted) 14%, transparent) 6px 7px)' }}>free</div>
            );
          })}
          {extra > 0 && (
            <div className="flex h-14 w-16 flex-col items-center justify-center rounded-lg border border-dashed border-[var(--theme-warning)] text-[var(--theme-warning)]">
              <span className="font-mono text-sm">+{extra}</span><span className="text-[9px] leading-tight">queue on the belt</span>
            </div>
          )}
        </div>
      )}
      <Hint>Each bay holds one ticket being worked on. Past that, tickets queue on the belt.</Hint>
    </div>
  );
}

/**
 * The doors out of a station: one line per outcome, from the station through the arm that takes it to what lies
 * beyond. The first is the way forward; ☆ makes another one so, × takes one off (never the last). An outcome no arm
 * takes stays here, done, until an arm takes it. A script's doors are what its script gives.
 */
function Doors({ m, takers, view, onPatch, onOpenMachine }: { m: StationSpec; takers: ArmSpec[]; view: FactoryView; onPatch: Patch; onOpenMachine: (id: string) => void }) {
  const machines = useFactoryStore((s) => s.layout?.machines) ?? [];
  const [typed, setTyped] = useState('');
  const fixed = m.exec === 'script' || m.exec === 'dispatch' || m.exec === 'jev' || m.exec === 'split', asks = m.exec !== 'script' && m.exec !== 'human_gate' && m.exec !== 'dispatch' && m.exec !== 'jev';
  const beyond = (a: ArmSpec) => view.leadsTo(view.at(a.x + DX[a.dir]!, a.y + DY[a.dir]!));
  const save = (outcomes: string[]) => onPatch({ outcomes } as Partial<StationSpec>);
  const add = (raw: string) => {
    const name = normalizeOutcome(raw);
    if (!name || name === QUESTION_OUTCOME) return;
    setTyped('');
    if (m.outcomes.includes(name)) return;
    save([...m.outcomes, name]);
    toast.info(`${name} added: until an arm takes it, its tickets stay here.`);
  };
  const norm = normalizeOutcome(typed), reserved = norm === QUESTION_OUTCOME;
  const hints = reserved ? [] : outcomeSuggestions(m, machines, typed);
  const fresh = !!norm && !reserved && !m.outcomes.includes(norm) && !hints.some((h) => h.name === norm);
  const rows: { o: string; arm: ArmSpec | null; question?: boolean }[] = [
    ...m.outcomes.map((o) => ({ o, arm: armFor(takers, o) })),
    ...(asks ? [{ o: QUESTION_OUTCOME, arm: takers.find((a) => takesQuestions(a)) ?? null, question: true }] : []),
  ];
  const Dest = ({ arm, question }: { arm: ArmSpec | null; question?: boolean }) => {
    if (!arm) {
      return question
        ? <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-dashed border-[var(--theme-border-input)] px-2 py-1.5 text-xs"><FIcon name={machineIcon(m)} size={14} /><span className="truncate">This station</span></div>
        : <div className="flex min-w-0 flex-col rounded-lg border border-dashed border-[var(--theme-warning)] px-2 py-1 text-xs"><span className="font-semibold text-[var(--theme-warning)]">Stays here</span><span className="truncate text-[10.5px] text-[var(--theme-text-muted)]">done, waits for an arm</span></div>;
    }
    const d = beyond(arm);
    return (
      <div style={armVar(arm)} className="fx-card flex min-w-0 items-center gap-1.5 rounded-lg border !border-[color-mix(in_srgb,var(--arm)_50%,var(--theme-border-input))] bg-[color-mix(in_srgb,var(--arm)_7%,var(--theme-bg-surface))] px-2 py-1.5 text-xs">
        {d && <span className="text-[var(--arm)]"><FIcon name={machineIcon(d)} size={14} /></span>}
        {(() => { const label = d ? ('name' in d && d.name) || machineKind(d) : 'the next tile'; return <span className="truncate" title={label}>{label}</span>; })()}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-2.5">
      <SectionHead icon="exit">Outcomes: the doors out of this station</SectionHead>
      {takers.length === 0 && <Hint tone="danger">No arm takes from here: tickets will pile up. Put an arm against one of its sides.</Hint>}
      <div className="grid grid-cols-[minmax(0,92px)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 @max-[700px]:grid-cols-[28px_minmax(0,1fr)_24px_minmax(0,1fr)]">
        <div className="fx-medal flex h-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-[color-mix(in_srgb,var(--mc)_60%,transparent)] bg-[color-mix(in_srgb,var(--mc)_14%,var(--theme-bg-surface))] p-2 text-[var(--mc)]"
          style={{ gridRow: `1 / span ${rows.length}` }}>
          <FIcon name={machineIcon(m)} size={22} />
          <span className="w-full truncate text-center text-[11px] font-medium text-[var(--theme-text-primary)] @max-[700px]:hidden">{m.name || machineKind(m)}</span>
        </div>
        {rows.map(({ o, arm, question }, i) => {
          const orphan = !arm && !question;
          return [
            <div key={`${o}-door`} style={arm ? armVar(arm) : undefined} className={cn('flex min-w-0 flex-col gap-0.5 rounded-lg border px-2 py-1.5',
              arm && 'fx-card !border-[color-mix(in_srgb,var(--arm)_60%,var(--theme-border-input))] bg-[color-mix(in_srgb,var(--arm)_9%,var(--theme-bg-surface))]',
              question ? 'border-dashed border-[var(--theme-warning)]' : orphan ? 'border-[var(--theme-warning)]' : 'border-[var(--theme-border)]')}>
              <div className="flex min-w-0 items-start gap-1.5">
                {arm && <span aria-hidden className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-[var(--arm)] shadow-[0_0_5px_var(--arm)]" />}
                {!question && !fixed && (i === 0
                  ? <span className="text-[var(--theme-success)]" title="The way forward" aria-label="The way forward">★</span>
                  : <button type="button" className="text-[var(--theme-text-muted)] hover:text-[var(--theme-success)]" title="Make it the way forward" aria-label={`Make ${o} the way forward`}
                      onClick={() => save([o, ...m.outcomes.filter((x) => x !== o)])}>☆</button>)}
                <span className="min-w-0 flex-1 font-mono text-xs leading-5 [overflow-wrap:anywhere]" title={o}>{o}</span>
                {!question && !fixed && m.outcomes.length > 1 && (
                  <button type="button" className="text-[var(--theme-text-muted)] hover:text-[var(--theme-danger)]" title="Take this outcome off" aria-label={`Remove ${o}`} onClick={() => save(m.outcomes.filter((x) => x !== o))}>×</button>
                )}
              </div>
              {i === 0 && !question && <span className="fx-display text-[9px] font-semibold uppercase tracking-wider text-[var(--theme-success)]">way forward</span>}
              {question && <span className="fx-display text-[9px] font-semibold uppercase tracking-wider text-[var(--theme-warning)]">built in</span>}
            </div>,
            arm ? (
              <ArmWire key={`${o}-wire`} arm={arm} caption={armCaption(arm, takers) || 'anything'} onOpen={() => onOpenMachine(arm.id)} />
            ) : (
              <div key={`${o}-wire`} className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--theme-warning)]">
                <span aria-hidden className="min-w-3 flex-1 border-t-2 border-dashed border-current" />
                <span className="truncate @max-[700px]:hidden">{question ? 'stays here until answered' : 'no arm'}</span>
                <span aria-hidden className="min-w-3 flex-1 border-t-2 border-dashed border-current" />
              </div>
            ),
            <Dest key={`${o}-dest`} arm={arm} question={question} />,
          ];
        })}
      </div>
      {fixed ? <Hint>{m.exec === 'dispatch' || m.exec === 'jev' ? 'The lanes of its rules, then its fallback: change them in Setup. A lane no arm takes is one to build.' : m.exec === 'split' ? 'A splitter\'s own: promoted and split carry the tickets it created, pass the ticket it left as it was.' : 'Deduced from the script: not edited by hand.'}</Hint> : (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-[var(--theme-border-input)] p-2.5">
          <Input id="f-outcome-add" aria-label="Add an outcome" placeholder="Add an outcome: type a name, or pick one already used" value={typed} onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(typed); } }} />
          {reserved ? <Hint tone="warning">question is built in: a ticket that asks a question stays here.</Hint> : (hints.length > 0 || fresh) && (
            <div className="flex flex-col gap-1.5">
              {hints.length > 0 && <span className="text-[11px] text-[var(--theme-text-muted)]">Already used on the floor: same name, same meaning everywhere</span>}
              <div className="flex flex-wrap gap-1.5">
                {hints.map((h) => (
                  <button key={h.name} type="button" onClick={() => add(h.name)} className="flex items-center gap-1.5 rounded-full border border-[var(--theme-border-input)] px-2 py-0.5 text-xs hover:border-[var(--mc)]">
                    <span className="font-mono">+ {h.name}</span><span className="text-[10.5px] text-[var(--theme-text-muted)]">{h.stations} station{h.stations === 1 ? '' : 's'}</span>
                  </button>
                ))}
                {fresh && (
                  <button type="button" onClick={() => add(typed)} className="flex items-center gap-1.5 rounded-full border border-dashed border-[var(--theme-border-input)] px-2 py-0.5 text-xs hover:border-[var(--mc)]">
                    <span className="font-mono">+ {norm}</span><span className="text-[10.5px] text-[var(--theme-text-muted)]">new name · Enter</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <Hint>An outcome leaves through the arm that asks for it (a condition on the outcome); an arm with no condition takes the rest. With no arm, the ticket stays here, done, until an arm takes it or you set it aside.</Hint>
    </div>
  );
}

/** A gate: its name, its places, its doors, and the arms it leaves through. */
function SetupGate({ m, tickets, takers, view, onPatch, onOpenMachine }: { m: StationSpec; tickets: FactoryTicket[]; takers: ArmSpec[]; view: FactoryView; onPatch: Patch; onOpenMachine: (id: string) => void }) {
  return (
    <Columns wide="right">
      <Card>
        <SectionHead icon="gate">Setup</SectionHead>
        <CommitInput id="f-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v })} />
        <Places m={m} tickets={tickets} onPatch={onPatch} />
        <Takers m={m} takers={takers} onOpenMachine={onOpenMachine} />
      </Card>
      <Card><Doors m={m} takers={takers} view={view} onPatch={onPatch} onOpenMachine={onOpenMachine} /></Card>
    </Columns>
  );
}

const zoneWhen = (iso: string, tz: string) => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)); } catch { return when(iso); } };
/** The time zone a zone reads its hours and slots in: its own, or the browser's until one is saved. */
const zoneTz = (m: ZoneSpec) => m.timezone || localZone();

/**
 * When a zone lets its tickets out by itself: a week of hours, green or red, read in its time zone. Not for a zone
 * released by hand, which no grid holds back.
 */
function ZoneOpening({ m, onPatch }: { m: ZoneSpec; onPatch: Patch }) {
  const view = useFactoryStore((s) => s.snapshot?.zones?.[m.id]) ?? null, tz = zoneTz(m);
  return (
    <Card>
      <SectionHead icon="clock">Opening hours</SectionHead>
      {m.hours && view && (
        <div className="flex items-center gap-2 text-xs font-semibold" role="status" aria-label="Open now">
          <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: view.open ? 'var(--theme-success)' : 'var(--theme-danger)' }} />
          {view.open ? 'Open' : 'Closed'}{view.nextChange ? ` · ${view.open ? 'closes' : 'opens'} ${zoneWhen(view.nextChange, tz)}` : ''}
        </div>
      )}
      <ZoneHoursField hours={m.hours} timezone={tz} onChange={(next) => onPatch({ hours: next.hours, timezone: next.timezone } as Partial<ZoneSpec>)} />
      <Hint>In red, nothing leaves by itself; a slot in red is skipped. What you release by hand leaves anyway.</Hint>
    </Card>
  );
}

/**
 * A zone that lets out by lots: when a lot forms (a threshold, slots, whichever comes first), where its open lot
 * stands, and what a human can do about it.
 */
function ZoneLots({ m, onPatch }: { m: ZoneSpec; onPatch: Patch }) {
  const view = useFactoryStore((s) => s.snapshot?.lots?.[m.id]) ?? null, tickets = useFactoryStore((s) => s.snapshot?.tickets) ?? [], act = useFactoryStore((s) => s.lot);
  const batch: ZoneBatch = m.batch ?? {}, tz = zoneTz(m), slots = batch.slots ?? [];
  /* a slot is read in the zone's time zone: the browser's is written down with the first one */
  const save = (next: ZoneBatch) => onPatch({ batch: next, ...(!m.timezone && next.slots?.length ? { timezone: tz } : {}) } as Partial<ZoneSpec>);
  const lot = view?.lot ?? null, waiting = tickets.filter((t) => t.machineId === m.id && !t.released).length;
  const number = (id: string) => { const t = tickets.find((x) => x.ticketId === id); return t?.info ? `#${t.info.displayId}` : 'gone'; };
  const tone = lot?.status === 'failed' ? 'var(--theme-danger)' : lot?.status === 'running' ? 'var(--theme-success)' : 'var(--theme-warning)';
  return (
    <Card>
      <SectionHead icon="list">A lot forms</SectionHead>
      <ZoneSlotsField batch={batch} hours={m.hours} onChange={save} />
      {slots.length > 0 && <Hint>Read in {tz}.</Hint>}
      {view?.gap && <Hint tone="warning">Not set up yet ({view.gap}): no lot forms until it is.</Hint>}
      {!batch.size && !slots.length && <Hint>No threshold and no slot: a lot forms only when you ask, with Form a lot now below, or Form lot on the floor.</Hint>}
      <Hint>{batch.size && slots.length ? 'Whichever comes first. ' : ''}A lot takes every ticket that waits when it forms: one that arrives afterwards waits for the next lot, and no second lot forms while one is open.{slots.length ? ' A slot missed while the server was down is caught up when it is back.' : ''}</Hint>
      <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-base)] p-2.5 text-xs" role="status" aria-label="Lot">
        {lot ? (
          <>
            <div className="flex items-center gap-2 font-semibold"><span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: tone }} />
              {lot.status === 'running' ? 'A lot is being worked on' : lot.status === 'failed' ? 'A lot waits for you' : 'A lot is open'} · {lot.ticketIds.length} ticket{lot.ticketIds.length > 1 ? 's' : ''}
            </div>
            <div className="font-mono text-[11px] text-[var(--theme-text-secondary)]">{lot.ticketIds.map(number).join(' · ')}</div>
            <div className="text-[var(--theme-text-muted)]">Formed {zoneWhen(lot.createdAt, tz)} {lot.trigger === 'size' ? 'by its threshold' : lot.trigger === 'schedule' ? 'by a slot' : 'by hand'}{lot.attempts ? ` · run ${lot.attempts} of 3` : ''}</div>
            {lot.error && <div className="text-[var(--theme-danger)]">{lot.error}</div>}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {lot.status === 'failed' && <Button size="sm" variant="primary" onClick={() => act(m.id, 'retry')}>Run its agent again</Button>}
              <Button size="sm" onClick={() => act(m.id, 'release')} title="Lets the tickets of this lot out now, without its agent">Let it out as it is</Button>
            </div>
          </>
        ) : (
          <>
            <div className="font-semibold">No lot open · {waiting} waiting{batch.size ? ` of ${batch.size}` : ''}</div>
            {view?.nextAt && <div className="text-[var(--theme-text-muted)]">Next departure: {zoneWhen(view.nextAt, tz)} ({tz})</div>}
            {view?.skippedAt && <div className="text-[var(--theme-text-muted)]">Skipped, closed: {zoneWhen(view.skippedAt, tz)}</div>}
            {view?.last && <div className="text-[var(--theme-text-muted)]">Last lot: {view.last.tickets} ticket{view.last.tickets === 1 ? '' : 's'}, {zoneWhen(view.last.at, tz)}</div>}
            <div><Button size="sm" disabled={!waiting} onClick={() => act(m.id, 'form')} title="Forms a lot now of everything that waits here, whatever its threshold, slots and hours say">Form a lot now</Button></div>
          </>
        )}
      </div>
    </Card>
  );
}

/**
 * What a persona does on what leaves the zone: once on a whole lot (given its tickets and nothing else), or on each
 * ticket as it is let out. Shown for as long as the zone has one, even half written: the zone says what it lacks.
 */
function ZoneReleaseAgent({ m, onPatch }: { m: ZoneSpec; onPatch: Patch }) {
  const personas = useAgentPersonaStore((s) => s.personas);
  const run = m.onRelease, lot = m.release === 'batch';
  const persona = personas.find((p) => p.name === run?.persona) ?? null;
  const refs = [...new Set([run?.persona ?? '', ...personas.map((p) => p.name)])].filter(Boolean);
  const save = (next: ZoneSpec['onRelease']) => onPatch({ onRelease: next } as Partial<ZoneSpec>);
  return (
    <Card>
      <SectionHead icon="agent">Agent on the way out</SectionHead>
      <label className="flex cursor-pointer items-start gap-2 text-xs">
        <input type="checkbox" checked={!!run} onChange={(e) => save(e.target.checked ? { persona: '', prompt: '' } : undefined)} className="mt-0.5 accent-[var(--theme-accent)]" />
        <span>Run an agent when tickets leave<span className="block text-[var(--theme-text-muted)]">{lot ? 'One run per lot, before the lot leaves.' : 'One run per ticket, as it is let out, before an arm can take it.'}{run ? '' : ' Off: they leave as soon as they are let out.'}</span></span>
      </label>
      {run && (
        <>
          <div className={cn('flex flex-col gap-1', !run.persona && '[&_select]:border-[var(--theme-warning)]')}>
            <Select id="f-release-persona" label="Persona" value={run.persona} onChange={(e) => save({ ...run, persona: e.target.value })} options={[{ value: '', label: 'choose' }, ...refs.map((r) => ({ value: r, label: r }))]} />
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel>Model</FieldLabel>
            <ModelSelect id="f-release-model" ariaLabel="Model the zone's agent uses" value={run.model ?? ''} onChange={(v) => { const { model: _m, ...rest } = run; save(v ? { ...rest, model: v } : rest); }}
              leadingOption={{ value: '', label: persona?.model ? `The persona's own (${persona.model})` : "The persona's own" }} />
          </div>
          <FieldLabel>{lot ? 'What to do with the lot' : 'What to do with each ticket'}</FieldLabel>
          <PromptField title={`${m.name || 'Zone'} · when tickets leave`} value={run.prompt} colour={machineColour(m)} onSave={(v) => save({ ...run, prompt: v })}
            placeholder={lot ? 'What the agent does with the tickets of the lot: a weekly note, a release summary, a check before they ship…' : 'What the agent does with the ticket on its way out: tell someone, write a note, check it is ready…'} />
          {(!run.persona || !run.prompt.trim()) && <Hint tone="warning">{!run.persona ? 'No persona chosen' : 'No prompt'}: {lot ? 'no lot forms' : m.release === 'auto' ? 'nothing is let out by itself, and a release fails' : 'a release fails'} until it is set.</Hint>}
          <Hint>{lot
            ? 'The Factory gives the agent the tickets of the lot, in full, in its brief: it is told not to list the zone, which may hold more by then. What it answers is written in the thread of each of those tickets, then they leave together, and only they. A run that fails keeps the lot shut: three tries, then it waits for you.'
            : 'The Factory gives the agent the ticket, in full, in its brief. What it answers is written in the ticket\'s thread, then the ticket leaves. A run that fails is tried three times, then the ticket is set aside here for you, and the next one goes on. Release by hand runs it too.'}</Hint>
        </>
      )}
    </Card>
  );
}

/** A zone: every field it has, in two columns. */
function SetupZone({ m, takers, onPatch, onOpenMachine }: { m: ZoneSpec; takers: ArmSpec[]; onPatch: Patch; onOpenMachine: (id: string) => void }) {
  return (
    <Columns>
      <Card>
        <SectionHead icon={machineIcon(m)}>Setup</SectionHead>
        <CommitInput id="f-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v })} />
        <label className="flex cursor-pointer items-center gap-2 text-xs">
          <input type="checkbox" checked={m.inbound === true} onChange={(e) => onPatch({ inbound: e.target.checked })} className="accent-[var(--theme-accent)]" />
          Tickets handed over land here (Inbound)
        </label>
        <label className="flex cursor-pointer items-start gap-2 text-xs">
          <input type="checkbox" checked={m.needsYou === true} onChange={(e) => onPatch({ needsYou: e.target.checked || undefined })} className="mt-0.5 accent-[var(--theme-accent)]" />
          <span>Its tickets wait for me<span className="block text-[var(--theme-text-muted)]">They are listed under Needs you, top left, for as long as they stay here. N goes to them.</span></span>
        </label>
        <Hint>{m.inbound ? 'Inbound: every ticket you hand over lands here and waits. Drag it onto a belt or a machine to start it.' : 'Tickets wait here. An arm only takes a ticket that has been released.'}</Hint>
      </Card>
      <Card>
        <SectionHead icon="exit">Tickets leave</SectionHead>
        <Select id="f-status" label="Sets the ticket status to" value={m.status ?? ''} onChange={(e) => onPatch({ status: e.target.value as TicketStatus | '' })} options={STATUS_OPTIONS} />
        <Select id="f-release" label="Tickets leave" value={m.release} onChange={(e) => { const release = e.target.value as ZoneSpec['release']; onPatch({ release, ...(release === 'batch' && !m.batch ? { batch: { size: 5 } } : {}) } as Partial<ZoneSpec>); }}
          options={[{ value: 'manual', label: 'when you release them' }, { value: 'auto', label: 'automatically, one at a time' }, { value: 'batch', label: 'together, as a lot' }]} />
        {m.release === 'batch' && <Hint>A lot is a closed list of tickets: it forms at a threshold, at a slot, or when you ask, and its tickets leave together.</Hint>}
        <div className="grid grid-cols-2 gap-2">
          <CommitInput id="f-w" label="Width" value={String(m.w)} onCommit={(v) => onPatch({ w: Math.max(1, Math.min(30, Number(v) || m.w)) })} />
          <CommitInput id="f-h" label="Height" value={String(m.h)} onCommit={(v) => onPatch({ h: Math.max(1, Math.min(30, Number(v) || m.h)) })} />
        </div>
        <Takers m={m} takers={takers} onOpenMachine={onOpenMachine} />
      </Card>
      {m.release !== 'manual' && <ZoneOpening m={m} onPatch={onPatch} />}
      {m.release === 'batch' && <ZoneLots m={m} onPatch={onPatch} />}
      <ZoneReleaseAgent m={m} onPatch={onPatch} />
    </Columns>
  );
}

/* ------------------------------------------------------------------ activity */

/** A half-dial with a needle, over a fixed scale; amber from two thirds of it. */
export function Dial({ label, ms, max, warn }: { label: string; ms: number | null; max: number; warn?: boolean }) {
  const f = ms == null ? 0 : Math.min(1, Math.max(0, ms / max)), a = Math.PI * (1 - f), tone = warn || f >= 2 / 3 ? 'var(--theme-warning)' : 'var(--theme-success)';
  return (
    <Gauge label={label} value={span(ms)}>
      <svg viewBox="0 0 100 56" className="h-14 w-full" role="img" aria-label={`${label}: ${span(ms)}`}>
        <path d="M8 50 A42 42 0 0 1 92 50" fill="none" stroke="var(--theme-bg-overlay)" strokeWidth="7" strokeLinecap="round" />
        {f > 0 && <path d={`M8 50 A42 42 0 0 1 ${50 + 42 * Math.cos(a)} ${50 - 42 * Math.sin(a)}`} fill="none" stroke={tone} strokeWidth="7" strokeLinecap="round" />}
        <line x1="50" y1="50" x2={50 + 34 * Math.cos(a)} y2={50 - 34 * Math.sin(a)} stroke="var(--theme-text-primary)" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="50" cy="50" r="3.5" fill="var(--theme-text-primary)" />
      </svg>
    </Gauge>
  );
}
export const Gauge = ({ label, value, sub, children }: { label: string; value: ReactNode; sub?: ReactNode; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col items-center gap-1 rounded-lg border border-[var(--theme-border)] p-2">
    {children}
    <span className="font-mono text-base tabular-nums">{value}</span>
    <span className="fx-display text-[9.5px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">{label}</span>
    {sub && <span className="text-[10.5px] text-[var(--theme-text-muted)]">{sub}</span>}
  </div>
);
export const LampTile = ({ label, value, on, tone }: { label: string; value: ReactNode; on: boolean; tone: string }) => (
  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-[var(--theme-border)] px-2.5 py-1.5" style={on ? { borderColor: `color-mix(in srgb, ${tone} 50%, transparent)` } : undefined}>
    <span aria-hidden className="h-2.5 w-2.5 flex-none rounded-full" style={on ? { background: tone, boxShadow: `0 0 6px ${tone}` } : { background: 'var(--theme-bg-overlay)' }} />
    <span className="fx-display flex-none whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">{label}</span>
    <span className="ml-auto font-mono text-sm tabular-nums" style={on ? { color: tone } : undefined}>{value}</span>
  </div>
);

/** The runs of the period as tokens on a belt, coloured by how they ended, with a legend. */
export function OutcomeBelt({ s, order }: { s: MachineStats; order: string[] }) {
  const counts = Object.entries(s.outcomes);
  if (s.failed && !s.outcomes.failed) counts.push(['failed', s.failed]);
  const total = counts.reduce((n, [, c]) => n + c, 0);
  if (!total) return <Hint>Nothing ran here over this period.</Hint>;
  const colour = (o: string) => (o === 'failed' ? 'var(--theme-danger)' : order.indexOf(o) === 0 ? 'var(--theme-success)' : order.indexOf(o) === 1 ? 'var(--theme-accent)' : 'var(--theme-text-muted)');
  /* at most 40 tokens, shared out as the runs are */
  const scale = Math.min(1, 40 / total), tokens = counts.flatMap(([o, c]) => Array.from({ length: Math.max(1, Math.round(c * scale)) }, () => o));
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const lane = tokens.map((o, i) => <span key={i} className="h-3.5 w-3.5 flex-none rounded-[4px]" style={{ background: colour(o) }} />);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="fx-belt-stripes overflow-hidden rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-base)] py-1.5" role="img" aria-label={sorted.map(([o, c]) => `${o}: ${c}`).join(', ')}>
        <div className="fx-belt-run flex w-max gap-2 px-1">{lane}{lane.map((t, i) => <span key={`b${i}`} className="contents">{t}</span>)}</div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--theme-text-secondary)]">
        {sorted.map(([o, c]) => <span key={o} className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: colour(o) }} /><span className="font-mono text-[var(--theme-text-primary)]">{o}</span> {c} · {Math.round((c / total) * 100)}%</span>)}
      </div>
    </div>
  );
}

/** What a station (or a gate) did over the period, and its latest runs (decisions). */
function ActivityTab({ m, onOpenTicket }: { m: StationSpec; onOpenTicket: (ticketId: string) => void }) {
  const stats = useFactoryStore((s) => s.stats), days = useFactoryStore((s) => s.statsDays), snapshot = useFactoryStore((s) => s.snapshot);
  const known = useTicketStore((s) => s.tickets);
  const [runs, setRuns] = useState<FactoryRun[] | null>(null);
  const gate = m.exec === 'human_gate', now = snapshot?.serverTime ?? new Date().toISOString();
  useEffect(() => {
    let live = true;
    const load = () => { factoryApi.machineRuns(m.id).then((r) => { if (live) setRuns(r); }).catch(() => { if (live) setRuns((cur) => cur ?? []); }); };
    setRuns(null); load();
    const id = window.setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => { live = false; window.clearInterval(id); };
  }, [m.id]);
  const titles = useMemo(() => {
    const out = new Map<string, string>();
    for (const t of known) out.set(t.id, `#${t.displayId} ${t.title}`);
    for (const t of snapshot?.tickets ?? []) if (t.info) out.set(t.ticketId, `${refOf(t.info)} ${t.info.title}`);
    return out;
  }, [known, snapshot]);
  const s = stats ? stats.machines.find((q) => q.machineId === m.id) ?? null : undefined;
  const dearest = stats ? Math.max(0, ...stats.machines.filter((q) => q.onFloor).map((q) => q.costUsd)) : 0;
  const hist = runs ? runBars(runs, days, now) : null, peak = hist ? Math.max(1, ...hist.bars) : 1;
  return (
    <Columns>
      <Card>
        <SectionHead icon="gauge" right={<PeriodSelect id="factory-machine-period" />}>What it did</SectionHead>
        {s === undefined ? (
          <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Gauge label={gate ? 'Decisions' : hist?.truncated ? 'Runs · latest 60' : 'Runs'} value={s?.runs ?? 0}>
                <div className="flex h-14 w-full items-end gap-px" role="img" aria-label={`${s?.runs ?? 0} ${gate ? 'decisions' : 'runs'} over ${periodLabel(days).toLowerCase()}`}>
                  {(hist?.bars ?? []).map((b, i, all) => (
                    <span key={i} className={cn('min-w-px flex-1 rounded-t-[2px]', b ? 'bg-[var(--mc)]' : 'bg-[var(--theme-bg-overlay)]')}
                      style={{ height: `${Math.max(6, (b / peak) * 100)}%`, boxShadow: i === all.length - 1 && b ? '0 0 6px var(--mc)' : undefined }} />
                  ))}
                </div>
              </Gauge>
              <Dial label={gate ? 'Avg decision' : 'Avg run'} ms={gate ? s?.avgHumanMs ?? null : s?.avgRunMs ?? null} max={gate ? 2 * 3_600_000 : 15 * 60_000} />
              {gate ? <Dial label="Human wait" ms={s?.humanMs ?? null} max={12 * 3_600_000} warn /> : (
                <Gauge label="Cost" value={money(s?.costUsd ?? 0)} sub={s?.runs ? `${money((s.costUsd ?? 0) / s.runs)}/run` : undefined}>
                  <div className="relative h-14 w-9 overflow-hidden rounded-md border-2 border-[var(--theme-border-input)]" role="img" aria-label={`Cost ${money(s?.costUsd ?? 0)}, against the dearest station of the floor`}>
                    <span className="absolute inset-x-0 bottom-0 bg-[var(--mc)] opacity-80" style={{ height: `${dearest ? ((s?.costUsd ?? 0) / dearest) * 100 : 0}%` }} />
                  </div>
                </Gauge>
              )}
            </div>
            {!gate && (
              <div className="grid grid-cols-3 gap-2 @max-[700px]:grid-cols-1">
                <LampTile label="Failed" value={s?.failed ?? 0} on={!!s?.failed} tone="var(--theme-danger)" />
                <LampTile label="Questions" value={s?.questions ?? 0} on={!!s?.questions} tone="var(--theme-warning)" />
                <LampTile label="Human wait" value={s?.humanWaits ? span(s.humanMs) : '–'} on={!!s?.humanWaits} tone="var(--theme-warning)" />
              </div>
            )}
            {s ? <OutcomeBelt s={s} order={m.outcomes} /> : <Hint>Nothing ran here over this period.</Hint>}
          </>
        )}
      </Card>
      <Card>
        <SectionHead icon="list">Latest {gate ? 'decisions' : 'runs'}</SectionHead>
        {runs === null ? <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8" />)}</div>
          : runs.length === 0 ? <EmptyState icon="gauge" title="None yet." /> : (
          <ol className="flex flex-col">
            {runs.map((r) => {
              const bad = r.status === 'failed' || r.status === 'interrupted';
              return (
                <li key={r.id} className="border-t border-[var(--theme-border)] py-1.5 first:border-t-0">
                  <button type="button" onClick={() => onOpenTicket(r.ticketId)} className="flex w-full items-center gap-2 text-left text-xs">
                    <span aria-hidden className={cn('h-2 w-2 flex-none', bad ? 'rounded-[1px] bg-[var(--theme-danger)]' : 'rounded-full',
                      r.status === 'running' ? 'bg-[var(--theme-success)] shadow-[0_0_6px_var(--theme-success)]' : r.status === 'completed' ? 'bg-[var(--theme-success)] opacity-50' : !bad ? 'bg-[var(--theme-warning)]' : '')} />
                    <span className="min-w-0 flex-1 truncate hover:underline">{titles.get(r.ticketId) ?? (r.item ? `${SOURCE_LABEL[r.item.source] ?? r.item.source} · ${r.item.title}` : r.ticketId.slice(0, 8))}</span>
                    <span className={cn('flex-none font-mono', r.status === 'failed' ? 'font-semibold text-[var(--theme-danger)]' : 'text-[var(--theme-text-secondary)]')}>{r.outcome ?? (r.status === 'needs_review' ? 'waiting' : r.status)}</span>
                    <span className="flex-none font-mono text-[var(--theme-text-muted)]">{span(since(r.startedAt, r.finishedAt ?? now))}</span>
                  </button>
                  <div className="pl-4 text-[11px] text-[var(--theme-text-muted)]">{when(r.startedAt)}</div>
                  {r.error && <div className="whitespace-pre-wrap break-all pl-4 font-mono text-[11px] text-[var(--theme-danger)]">{r.error}</div>}
                  {r.verdict && m.jev && <JevVerdictLine m={m} run={r} />}
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </Columns>
  );
}

/** What Jev answered on a visit, and where today's table would send the same answers when that is somewhere else. */
function JevVerdictLine({ m, run }: { m: StationSpec; run: FactoryRun }) {
  const v = run.verdict!, today = jevRoute(m.jev!, v.answers).lane;
  return (
    <div className="pl-4 text-[11px] text-[var(--theme-text-muted)]">
      <div className="break-words font-mono">{describeVerdict(m.jev!, v)}</div>
      <div>{v.model} · {v.tokens.toLocaleString('en-US')} tokens{today !== v.lane && <span className="text-[var(--theme-warning)]"> · today's table would send it to {today}</span>}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ the popup */

/**
 * A station, a gate or a zone, opened from the floor: an identity plate (what it is, its lamp, what needs you, its
 * figures, its actions) over tabs, each a part of it: the tickets inside, its setup, where its outcomes leave, what it
 * did. The tab it opens on is the one that needs you, else the last one used for this kind of machine.
 */
export function FactoryMachineConsole({ m, initialTab, view, onClose, onPatch, onRemove, onOpenTicket, onOpenMachine }: {
  m: Box; initialTab?: string | null; view: FactoryView; onClose: () => void; onPatch: Patch; onRemove: () => void;
  onOpenTicket: (ticketId: string) => void; onOpenMachine: (machineId: string) => void;
}) {
  const snapshot = useFactoryStore((s) => s.snapshot), stats = useFactoryStore((s) => s.stats), days = useFactoryStore((s) => s.statsDays), power = useFactoryStore((s) => s.power);
  const now = snapshot?.serverTime ?? new Date().toISOString(), halted = snapshot?.floor.settings.halted === true;
  const tickets = useMemo(() => (snapshot?.tickets ?? []).filter((t) => t.machineId === m.id).sort((a, b) => a.since.localeCompare(b.since)), [snapshot, m.id]);
  const takers = view.takersOf(m), family = familyOf(m), station = m.kind === 'station' ? m : null;
  const [tab, setTab] = useState<TabId>(() => ((TABS[familyOf(m)] as string[]).includes(initialTab ?? '') ? (initialTab as TabId) : openingTab(m, tickets)));
  useEffect(() => { if (m.kind === 'station' && !useFactoryStore.getState().stats) void useFactoryStore.getState().loadStats(); }, [m.kind]);
  const change = useCallback((t: TabId) => {
    /* what is being typed is saved first, as when the field is left */
    const el = document.activeElement as HTMLElement | null;
    if (el && el.closest('.fx-console') && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) el.blur();
    setTab(t); rememberTab(family, t);
  }, [family]);
  const ids = TABS[family], badges = badgesOf(m, tickets, takers);
  const onKey = useCallback((e: KeyboardEvent) => { const i = Number(e.key) - 1; if (Number.isInteger(i) && ids[i]) { e.preventDefault(); change(ids[i]!); } }, [ids, change]);
  const tabs: TabSpec[] = ids.map((id) => ({ id, ...TAB_LABEL[id], badge: badges[id] }));

  const lamp = lampOf(m, halted), mine = stats?.machines.find((q) => q.machineId === m.id) ?? null, period = periodLabel(days);
  const counters: Counter[] = !station
    ? [{ value: tickets.filter((t) => !t.released).length, label: 'held' }, { value: tickets.filter((t) => t.released).length, label: 'released' }]
    : station.exec === 'human_gate'
      ? [{ value: `${tickets.length}/${station.cap}`, label: 'inside' }, { value: mine?.runs ?? 0, label: 'decisions', title: period, loading: !stats }, { value: mine?.humanMs ? span(mine.humanMs) : '–', label: 'human wait', title: period, loading: !stats }]
      : [{ value: `${tickets.length}/${station.cap}`, label: 'inside' }, { value: mine?.runs ?? 0, label: 'runs', title: period, loading: !stats }, { value: money(mine?.costUsd ?? 0), label: 'cost', title: period, loading: !stats }];
  const switchable = !!station && RUNS.includes(station.exec);
  const plate = (
    <Plate icon={machineIcon(m)} name={m.name || machineKind(m)} kind={<>{machineKind(m)}{station?.ref ? <span className="font-mono"> · {station.ref}</span> : null}</>}
      lamp={lamp} needs={waitingOnYou(tickets)} counters={counters}
      actions={<>
        {switchable && station && (
          <Button size="sm" variant={station.off ? 'primary' : 'secondary'} onClick={() => void power(station.id, !!station.off)}
            title={station.off ? 'It starts on the tickets it holds' : 'It keeps taking tickets in and starts nothing on them; what runs finishes'}>
            <FIcon name={station.off ? 'play' : 'stop'} size={13} />{station.off ? 'Start' : 'Stop'}
          </Button>
        )}
        <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => { onRemove(); onClose(); }} title="Remove this machine from the floor">
          <FIcon name="trash" size={13} /><span className="@max-[700px]:hidden">Remove</span>
        </Button>
        <CloseButton onClose={onClose} />
      </>} />
  );
  return (
    <FactoryConsolePopup label="Machine" colour={machineColour(m)} plate={plate} onClose={onClose} onKey={onKey} size="large"
      maxWidth={station ? 'max-w-[1080px]' : 'max-w-5xl'} tabs={<ConsoleTabs tabs={tabs} active={tab} onChange={change} idBase={`fx-${m.id}`} />}>
      <div id={`fx-${m.id}-panel`} role="tabpanel" aria-labelledby={`fx-${m.id}-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
        {tab === 'inside' && <InsideTab m={m} tickets={tickets} now={now} onOpenTicket={onOpenTicket} />}
        {tab === 'setup' && (m.kind === 'zone'
          ? <SetupZone m={m} takers={takers} onPatch={onPatch} onOpenMachine={onOpenMachine} />
          : m.exec === 'human_gate' ? <SetupGate m={m} tickets={tickets} takers={takers} view={view} onPatch={onPatch} onOpenMachine={onOpenMachine} />
          : m.exec === 'script' ? <SetupScript m={m} onPatch={onPatch} />
          : m.exec === 'dispatch' ? <SetupDispatch m={m} view={view} onPatch={onPatch} />
          : m.exec === 'jev' ? <SetupJev m={m} onPatch={onPatch} />
          : m.exec === 'split' ? <SetupSplit m={m} onPatch={onPatch} />
          : <SetupRuns m={m} onPatch={onPatch} />)}
        {tab === 'routing' && station && (
          <Columns wide="left">
            <Card><Doors m={station} takers={takers} view={view} onPatch={onPatch} onOpenMachine={onOpenMachine} /></Card>
            <Card><Places m={station} tickets={tickets} onPatch={onPatch} />{takers.length > 0 && <Takers m={station} takers={takers} onOpenMachine={onOpenMachine} />}</Card>
          </Columns>
        )}
        {tab === 'activity' && station && <ActivityTab m={station} onOpenTicket={onOpenTicket} />}
        {tab === 'activity' && m.kind === 'zone' && <FactoryZoneRuns m={m} onOpenTicket={onOpenTicket} />}
      </div>
    </FactoryConsolePopup>
  );
}

