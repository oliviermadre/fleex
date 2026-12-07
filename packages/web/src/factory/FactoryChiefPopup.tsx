import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { MultiSelect } from '../components/ui/MultiSelect';
import { ModelSelect } from '../components/agents/ModelSelect';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { cn } from '../lib/cn';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { CloseButton, ConsoleTabs, EmptyState, FactoryConsolePopup, Plate, SectionHead, StatusPill, type Counter, type TabSpec } from './FactoryConsolePopup';
import { Card, CardChoice, Columns, FieldLabel, Hint } from './FactoryMachineConsole';
import { CommitInput, machineKind } from './FactoryMachinePopup';
import { FactoryPromptEditor } from './FactoryPromptEditor';
import { machineColour } from './stationConsole';
import { FIcon } from './icons';
import { money } from './format';
import { WHO_COLOR, WHO_LABEL } from './lens';
import { useChiefPanel, CaseRow } from './FactoryChiefBits';
import type { FactoryView } from './renderer';
import type { ChiefCase, ChiefCover, ChiefDuty, ChiefMandate, ChiefSpec, MachineSpec } from './types';

type Patch = (patch: Partial<MachineSpec>) => void;
type ChiefTab = 'setup' | 'cover' | 'cases';
const TAB_IDS: ChiefTab[] = ['setup', 'cover', 'cases'];
const TAB_LABEL: Record<ChiefTab, { label: string; icon: string }> = { setup: { label: 'Setup', icon: 'build' }, cover: { label: 'Where it acts', icon: 'area' }, cases: { label: 'What it did', icon: 'list' } };

export const DUTY_OPTIONS: { value: ChiefDuty; label: string; sub: string; icon: string }[] = [
  { value: 'on', label: 'On duty', sub: 'Answers and decides where it covers, within its mandate', icon: 'play' },
  { value: 'prepare', label: 'Prepares', sub: 'Drafts every answer and decision; you send', icon: 'edit' },
  { value: 'off', label: 'Out of office', sub: 'Does nothing: the next chief in line, or you', icon: 'stop' },
];
export const MANDATES: { key: keyof ChiefMandate; label: string; sub: string }[] = [
  { key: 'andon', label: 'Andon', sub: 'Answers the questions agents ask at the stations it covers' },
  { key: 'gates', label: 'Gates', sub: 'Decides gates as far as each gate is delegated (shadow, sampled, delegated, rule)' },
  { key: 'atelier', label: 'Workbenches', sub: 'Convenes personas on a ticket when a zone or you ask for it' },
  { key: 'kaizen', label: 'Kaizen', sub: 'Proposes improvements: a place more, a variant to try, a gate to promote' },
  { key: 'deposit', label: 'Orders', sub: 'Takes orders: creates the ticket, hands it to the floor, gives a receipt' },
];

/**
 * A chief, opened from the floor: who it is (persona, model, instructions), its duty, its mandate, its budget; where it
 * acts (the floor, areas, stations, the exceptions) and who decides at each station it covers; and what it did.
 */
export function FactoryChiefPopup({ m, view, onClose, onPatch, onRemove, onOpenTicket }: {
  m: ChiefSpec; view: FactoryView; onClose: () => void; onPatch: Patch; onRemove: () => void;
  onOpenTicket: (ticketId: string) => void; onOpenMachine: (machineId: string) => void;
}) {
  const chiefView = useFactoryStore((s) => s.snapshot?.chief ?? null), layout = useFactoryStore((s) => s.layout);
  const me = chiefView?.chiefs.find((c) => c.id === m.id) ?? null, on = !!chiefView?.on, duty = m.duty ?? 'prepare';
  const [tab, setTab] = useState<ChiefTab>('setup');
  const openPanel = useChiefPanel((s) => s.open);
  void view;
  const change = useCallback((t: ChiefTab) => {
    const el = document.activeElement as HTMLElement | null;
    if (el && el.closest('.fx-console') && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) el.blur();
    setTab(t);
  }, []);
  const onKey = useCallback((e: KeyboardEvent) => { const i = Number(e.key) - 1; if (Number.isInteger(i) && TAB_IDS[i]) { e.preventDefault(); change(TAB_IDS[i]!); } }, [change]);
  const tabs: TabSpec<ChiefTab>[] = TAB_IDS.map((id) => ({ id, ...TAB_LABEL[id], badge: id === 'setup' && me?.gap ? '!' : undefined }));
  const status = !on ? <StatusPill text="Chief mode off" tone="var(--theme-text-muted)" shape="rounded-[1px]" title="Chief mode is off: no chief does anything, the floor works as before chiefs." />
    : me?.idle ? <StatusPill text="Idle" tone="var(--theme-text-muted)" shape="rounded-[1px]" title="Several chiefs is off (Chiefs panel, Features): only the first chief placed acts." />
    : duty === 'off' ? <StatusPill text="Out of office" tone="var(--theme-text-muted)" shape="rounded-[1px]" title="It does nothing: the next chief in line answers, or you." />
    : me?.overBudget ? <StatusPill text="Over budget" tone="var(--theme-danger)" title="Its budget for today is spent: it hands everything back to you until tomorrow." />
    : duty === 'on' ? <StatusPill text="On duty" tone="var(--theme-success)" title="It answers and decides where it covers, within its mandate." />
    : <StatusPill text="Prepares" tone="var(--theme-warning)" title="It drafts; you send." />;
  const today = me?.today ?? {};
  const counters: Counter[] = [
    { value: me?.covers.length ?? 0, label: 'stations', title: 'Stations it covers now' },
    { value: (today['answered'] ?? 0) + (today['sent'] ?? 0) + (today['decided'] ?? 0), label: 'today', title: 'Answers sent and gates decided today' },
    { value: me ? `${money(me.spentToday)}${me.budget ? ` / ${money(me.budget)}` : ''}` : '–', label: 'spent', title: 'What it spent today' },
  ];
  const plate = (
    <Plate icon="chief" name={m.name || 'Chief'} kind={<>{machineKind(m)}{m.persona ? <span className="font-mono"> · {m.persona}</span> : null}</>} status={status} counters={counters}
      actions={<>
        <Button size="sm" onClick={() => openPanel('handover')} title="The handover, the register, the proposals and orders of every chief"><FIcon name="list" size={13} />Chief panel</Button>
        <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => { onRemove(); onClose(); }} title="Remove this chief from the floor"><FIcon name="trash" size={13} /><span className="@max-[700px]:hidden">Remove</span></Button>
        <CloseButton onClose={onClose} />
      </>} />
  );
  return (
    <FactoryConsolePopup label="Chief" colour={machineColour(m)} plate={plate} onClose={onClose} onKey={onKey} size="large" maxWidth="max-w-5xl"
      tabs={<ConsoleTabs tabs={tabs} active={tab} onChange={change} idBase={`fx-${m.id}`} />}>
      <div id={`fx-${m.id}-panel`} role="tabpanel" aria-labelledby={`fx-${m.id}-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
        {!on && <div className="mb-3"><Hint tone="warning">Chief mode is off: this chief is kept, with its settings, and does nothing. Switch chief mode on from the chief panel or the floor's limits.</Hint></div>}
        {tab === 'setup' && <ChiefSetup m={m} onPatch={onPatch} gap={me?.gap ?? null} />}
        {tab === 'cover' && layout && <ChiefCoverTab m={m} machines={layout.machines} covers={me?.covers ?? []} deciders={chiefView?.deciders ?? {}} onPatch={onPatch} />}
        {tab === 'cases' && <ChiefCases chiefId={m.id} onOpenTicket={onOpenTicket} />}
      </div>
    </FactoryConsolePopup>
  );
}

function ChiefSetup({ m, onPatch, gap }: { m: ChiefSpec; onPatch: Patch; gap: string | null }) {
  const personas = useAgentPersonaStore((s) => s.personas), loaded = useAgentPersonaStore((s) => s.loaded);
  useEffect(() => { if (!loaded) void useAgentPersonaStore.getState().loadPersonas(); }, [loaded]);
  const persona = personas.find((p) => p.name === m.persona) ?? null;
  const [editing, setEditing] = useState(false);
  const machines = useFactoryStore((s) => s.layout?.machines);
  const desks = useMemo(() => (machines ?? []).filter((x) => x.kind === 'desk' || (x.kind === 'zone' && x.inbound)), [machines]);
  const mandate = m.mandate ?? {};
  return (
    <Columns wide="right">
      <Card>
        <SectionHead icon="chief">Who it is</SectionHead>
        <CommitInput id="f-chief-name" label="Name" value={m.name ?? ''} onCommit={(v) => onPatch({ name: v } as Partial<ChiefSpec>)} />
        <Select id="f-chief-persona" label="Persona" value={m.persona ?? ''} onChange={(e) => onPatch({ persona: e.target.value || undefined } as Partial<ChiefSpec>)}
          options={[{ value: '', label: 'choose' }, ...[...new Set([m.persona ?? '', ...personas.map((p) => p.name)])].filter(Boolean).map((r) => ({ value: r, label: r }))]} />
        {gap && <Hint tone="warning">{gap}</Hint>}
        <div className="flex flex-col gap-1">
          <FieldLabel>Model</FieldLabel>
          <ModelSelect id="f-chief-model" ariaLabel="Model this chief thinks on" value={m.model ?? ''} onChange={(v) => onPatch({ model: v || undefined } as Partial<ChiefSpec>)}
            leadingOption={{ value: '', label: persona?.model ? `The persona's own (${persona.model})` : "The persona's own" }} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel>Instructions{m.prompt ? ` · ${m.prompt.split('\n').length} lines` : ''}</FieldLabel>
          <Button size="sm" onClick={() => setEditing(true)}><FIcon name="edit" size={13} />{m.prompt ? 'Edit' : 'Write'}</Button>
        </div>
        <Hint>{m.prompt ? m.prompt.slice(0, 220) + (m.prompt.length > 220 ? '…' : '') : 'What it should know of the product and the house rules: it reads these before every answer and decision.'}</Hint>
        <CommitInput id="f-chief-budget" label="Budget per day, in dollars (empty: no limit)" value={m.budgetUsdPerDay ? String(m.budgetUsdPerDay) : ''} onCommit={(v) => onPatch({ budgetUsdPerDay: Number(v) > 0 ? Number(v) : undefined } as Partial<ChiefSpec>)} />
        <Select id="f-chief-desk" label="Orders it takes land at" value={m.desk ?? ''} onChange={(e) => onPatch({ desk: e.target.value || undefined } as Partial<ChiefSpec>)}
          options={[{ value: '', label: 'the Inbound zone' }, ...desks.map((d) => ({ value: d.id, label: `${'name' in d && d.name ? d.name : d.kind} (${d.kind === 'desk' ? 'desk' : 'zone'})` }))]} />
        {editing && <FactoryPromptEditor title={m.name || 'Chief'} value={m.prompt ?? ''} onSave={(v) => onPatch({ prompt: v.trim() ? v : undefined } as Partial<ChiefSpec>)} onClose={() => setEditing(false)} colour={machineColour(m)} />}
      </Card>
      <Card>
        <SectionHead icon="play">Duty</SectionHead>
        <CardChoice label="Duty" value={m.duty ?? 'prepare'} options={DUTY_OPTIONS} onChange={(v) => onPatch({ duty: v } as Partial<ChiefSpec>)} />
        <SectionHead icon="key">Mandate: what it may do</SectionHead>
        <div className="flex flex-col gap-2">
          {MANDATES.map((x) => (
            <label key={x.key} className="flex cursor-pointer items-start gap-2 text-xs">
              <input type="checkbox" checked={mandate[x.key] !== false} onChange={(e) => onPatch({ mandate: { ...mandate, [x.key]: e.target.checked } } as Partial<ChiefSpec>)} className="mt-0.5 accent-[var(--mc)]" aria-label={`Mandate: ${x.label}`} />
              <span><b className="font-semibold">{x.label}</b><span className="block text-[var(--theme-text-muted)]">{x.sub}</span></span>
            </label>
          ))}
        </div>
      </Card>
    </Columns>
  );
}

function ChiefCoverTab({ m, machines, covers, deciders, onPatch }: {
  m: ChiefSpec; machines: MachineSpec[]; covers: string[]; deciders: Record<string, { who: keyof typeof WHO_COLOR; chief?: string }>; onPatch: Patch;
}) {
  const cover: ChiefCover = m.cover ?? {};
  const set = (c: Partial<ChiefCover>) => onPatch({ cover: { ...cover, ...c } } as Partial<ChiefSpec>);
  const areas = machines.filter((x) => x.kind === 'area'), stations = machines.filter((x) => x.kind === 'station' && x.exec !== 'native');
  const nameOf = (x: MachineSpec) => ('name' in x && x.name) || machineKind(x);
  const byId = useMemo(() => new Map(machines.map((x) => [x.id, x])), [machines]);
  return (
    <Columns wide="right">
      <Card>
        <SectionHead icon="area">Where it acts</SectionHead>
        <label className="flex cursor-pointer items-start gap-2 text-xs">
          <input type="checkbox" checked={cover.floor === true} onChange={(e) => set({ floor: e.target.checked || undefined })} className="mt-0.5 accent-[var(--mc)]" aria-label="The whole floor" />
          <span><b className="font-semibold">The whole floor</b><span className="block text-[var(--theme-text-muted)]">Every station no other chief covers more closely.</span></span>
        </label>
        <div className="flex flex-col gap-1"><FieldLabel>Areas</FieldLabel>
          <MultiSelect label="Areas" allLabel="No area" values={cover.areas ?? []} options={areas.map((a) => ({ value: a.id, label: nameOf(a) }))} onChange={(v) => set({ areas: v.length ? v : undefined })} />
        </div>
        <div className="flex flex-col gap-1"><FieldLabel>Stations</FieldLabel>
          <MultiSelect label="Stations" allLabel="No station" values={cover.stations ?? []} options={stations.map((s) => ({ value: s.id, label: nameOf(s) }))} onChange={(v) => set({ stations: v.length ? v : undefined })} />
        </div>
        <div className="flex flex-col gap-1"><FieldLabel>Except (never there)</FieldLabel>
          <MultiSelect label="Exceptions" allLabel="No exception" values={cover.except ?? []} options={[...areas.map((a) => ({ value: a.id, label: nameOf(a), group: 'Areas' })), ...stations.map((s) => ({ value: s.id, label: nameOf(s), group: 'Stations' }))]} onChange={(v) => set({ except: v.length ? v : undefined })} />
        </div>
        <Hint>The closest chief acts: one that names the station, else the chief of the smallest area holding it, else the floor's. An exception sends the station to the next one in line, or to you.</Hint>
      </Card>
      <Card>
        <SectionHead icon="person">Covers {covers.length} station{covers.length === 1 ? '' : 's'} now</SectionHead>
        {covers.length === 0 && <EmptyState icon="area" title="Nowhere yet" sub="Give it the floor, areas or stations: until then it acts nowhere." />}
        <ul className="flex flex-col gap-1">
          {covers.map((id) => {
            const s = byId.get(id), d = deciders[id];
            if (!s) return null;
            return (
              <li key={id} className="flex items-center gap-2 rounded-md border border-[var(--theme-border)] px-2 py-1.5 text-xs">
                <FIcon name={s.kind === 'station' && s.exec === 'human_gate' ? 'gate' : s.kind === 'station' ? s.exec : 'zone'} size={14} />
                <span className="min-w-0 flex-1 truncate">{nameOf(s)}</span>
                {d && <span className="flex flex-none items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)]"><span className="inline-block h-2 w-2 rounded-full" style={{ background: WHO_COLOR[d.who] }} />{WHO_LABEL[d.who]}</span>}
              </li>
            );
          })}
        </ul>
      </Card>
    </Columns>
  );
}

function ChiefCases({ chiefId, onOpenTicket }: { chiefId: string; onOpenTicket: (ticketId: string) => void }) {
  const [cases, setCases] = useState<ChiefCase[] | null>(null);
  const load = useCallback(async () => { try { const r = await factoryApi.chiefCases({ limit: 300 }); setCases(r.cases.filter((c) => c.chiefId === chiefId)); } catch { setCases([]); } }, [chiefId]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 5000); return () => clearInterval(t); }, [load]);
  if (!cases) return <div className="py-8 text-center text-xs text-[var(--theme-text-muted)]">Loading…</div>;
  if (!cases.length) return <EmptyState icon="list" title="Nothing yet" sub="What it answers, decides, convenes and proposes is listed here, with why." />;
  return <ul className={cn('flex flex-col gap-1.5')}>{cases.map((c) => <CaseRow key={c.id} c={c} onOpenTicket={onOpenTicket} onChanged={load} />)}</ul>;
}
