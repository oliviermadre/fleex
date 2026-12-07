import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { TICKET_PRIORITIES, TICKET_TYPE_LABELS, TICKET_TYPES } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { MultiSelect } from '../components/ui/MultiSelect';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { cn } from '../lib/cn';
import { tint, type TintHue } from '../lib/tints';
import { toast } from '../lib/toast';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { SectionHead } from './FactoryConsolePopup';
import { Card, CardChoice, FieldLabel, Hint } from './FactoryMachineConsole';
import { CommitInput } from './FactoryMachinePopup';
import { FactoryPromptEditor } from './FactoryPromptEditor';
import { FIcon } from './icons';
import { money, span } from './format';
import { WHO_COLOR, WHO_LABEL } from './lens';
import { CHIEF_FEATURES, type ChiefFeature } from './types';
import type { ArmScore, ChiefCase, ChiefHandover, ChiefReceipt, DelegationLevel, MachineSpec, StationSpec, ZoneSpec } from './types';

/* ------------------------------------------------------------------ the panel's state */

export type ChiefPanelTab = 'features' | 'handover' | 'register' | 'proposals' | 'order';
/** Which tab of the chief panel is open, if any: the chief popup, the limits and the console open it. */
export const useChiefPanel = create<{ tab: ChiefPanelTab | null; open: (tab?: ChiefPanelTab) => void; close: () => void }>((set) => ({
  tab: null, open: (tab = 'features') => set({ tab }), close: () => set({ tab: null }),
}));

/**
 * Whether a feature of the chiefs acts now: the chief mode is on, and the feature too. What the page shows of a feature
 * that is off is not shown at all. A server from before the switches says nothing of them: every feature counts as on.
 */
export function useChiefFeature(feature: ChiefFeature): boolean {
  return useFactoryStore((s) => { const c = s.snapshot?.chief; return !!c?.on && (c.features ? c.features[feature] === true : true); });
}

/** The features, in plain words: what each one does, and what it changes on the floor. */
export const FEATURE_INFO: Record<ChiefFeature, { label: string; what: string }> = {
  andon: { label: 'Answer the agents\' questions', what: 'When a station\'s agent asks you something, the chief that covers it answers, or drafts an answer for you to send.' },
  gates: { label: 'Decide at the gates', what: 'A gate can be handed to its chief step by step: it watches (shadow), decides part of the tickets, then all, then by rules it learnt.' },
  receipt: { label: 'Orders and receipts', what: 'Hand a ticket to a chief (an order), and see on any ticket the way ahead, who decides there and when it should be out.' },
  atelier: { label: 'Workbenches', what: 'A zone becomes a workbench: the chief has several personas work on each ticket that enters, then writes a synthesis.' },
  who: { label: 'Who decides lens', what: 'A layer of the floor that paints, at each station, whether you, a chief or a rule decides.' },
  handover: { label: 'Handover', what: 'What happened while you were away: what the chiefs decided for you, what waits on you, what was spent.' },
  kaizen: { label: 'Improvement proposals', what: 'The chiefs propose changes (one more place, other instructions) and can try a variant of a station on part of its runs.' },
  multi: { label: 'Several chiefs', what: 'Several chiefs share the factory, each over what it covers. Off: only the first chief placed acts.' },
};

const KIND_TINT: Record<ChiefCase['kind'], TintHue> = { andon: 'pink', gate: 'yellow', atelier: 'indigo', proposal: 'teal', deposit: 'green' };
const KIND_WORD: Record<ChiefCase['kind'], string> = { andon: 'Andon', gate: 'Gate', atelier: 'Workbench', proposal: 'Proposal', deposit: 'Order' };
const STATUS_TINT: Record<string, TintHue> = {
  answered: 'green', sent: 'green', decided: 'green', agreed: 'green', done: 'green', accepted: 'green',
  draft: 'yellow', shadow: 'blue', thinking: 'blue', open: 'yellow', deferred: 'gray', passed: 'gray', replaced: 'orange',
  disagreed: 'orange', contested: 'red', failed: 'red', dismissed: 'gray',
};
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const ago = (iso: string): string => { const ms = Date.now() - new Date(iso).getTime(); return Number.isFinite(ms) ? `${span(Math.max(0, ms))} ago` : ''; };
export const Chip = ({ hue, children, title }: { hue: TintHue; children: ReactNode; title?: string }) => (
  <span className={cn('inline-flex flex-none items-center rounded px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide', tint(hue))} title={title}>{children}</span>
);

/** What a case says, in a line or two: the question and its answer, the gate and its outcome, the synthesis, the proposal. */
function caseText(c: ChiefCase): { what: string; detail: string } {
  const p = c.payload;
  if (c.kind === 'andon') return { what: str(p['human']) && c.status === 'replaced' ? `You replaced it: ${str(p['human'])}` : str(p['answer']) || str(p['why']) || str(p['error']), detail: str(p['question']) ? `Q: ${str(p['question'])}` : '' };
  if (c.kind === 'gate') return { what: `${str(p['gate'])} → ${str(p['outcome']) || '—'}${str(p['human']) && str(p['human']) !== str(p['outcome']) ? ` (you: ${str(p['human'])})` : ''}`, detail: '' };
  if (c.kind === 'atelier') return { what: str(p['summary']) || str(p['error']), detail: Array.isArray(p['personas']) ? `with ${(p['personas'] as string[]).join(', ')}` : '' };
  if (c.kind === 'proposal') return { what: str(p['title']), detail: '' };
  return { what: str(p['title']), detail: '' };
}

/** A case of the register: what the chief did, why, what it cost, and what you can do about it (send, contest, accept). */
export function CaseRow({ c, onOpenTicket, onChanged }: { c: ChiefCase; onOpenTicket?: (ticketId: string) => void; onChanged?: () => void }) {
  const [mode, setMode] = useState<'idle' | 'edit' | 'contest'>('idle');
  const [draft, setDraft] = useState(str(c.payload['answer']));
  const [reason, setReason] = useState('');
  const refresh = useFactoryStore((s) => s.refresh);
  const done = async () => { setMode('idle'); onChanged?.(); await refresh(); };
  const { what, detail } = caseText(c), why = str(c.payload['why']);
  const send = async (text?: string) => { try { await factoryApi.chiefSend(c.id, text); toast.success('Answer sent', { detail: 'The station runs again with it' }); await done(); } catch { /* toasted */ } };
  const contest = async () => { try { await factoryApi.chiefContest(c.id, reason); toast.info(c.kind === 'gate' ? 'Decision contested: the gate goes down a rung and the ticket back to it' : 'Answer contested: the ticket is set aside for you'); await done(); } catch { /* toasted */ } };
  const decide = async (accept: boolean) => { try { await factoryApi.chiefProposal(c.id, accept); toast.success(accept ? 'Proposal accepted and applied' : 'Proposal dismissed'); await done(); } catch { /* toasted */ } };
  const contestable = c.status === 'answered' || c.status === 'decided' || c.status === 'sent';
  return (
    <li className="flex flex-col gap-1 rounded-md border border-[var(--theme-border)] px-2.5 py-2 text-xs" data-case={c.id}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip hue={KIND_TINT[c.kind]}>{KIND_WORD[c.kind]}</Chip>
        <Chip hue={STATUS_TINT[c.status] ?? 'gray'}>{c.status}</Chip>
        <span className="font-semibold text-[var(--theme-text-primary)]">{c.chiefName}</span>
        {c.ticketId && <button type="button" className="min-w-0 truncate text-[var(--theme-text-secondary)] hover:underline" onClick={() => onOpenTicket?.(c.ticketId!)}>{str(c.payload['ticket']) || 'the ticket'}</button>}
        <span className="ml-auto flex-none font-mono text-[10.5px] text-[var(--theme-text-muted)]">{c.costUsd ? `${money(c.costUsd)} · ` : ''}{ago(c.updatedAt)}</span>
      </div>
      {detail && <div className="text-[var(--theme-text-muted)]">{detail}</div>}
      {what && <div className="whitespace-pre-wrap text-[var(--theme-text-primary)]">{what.length > 600 ? `${what.slice(0, 600)}…` : what}</div>}
      {why && <div className="text-[var(--theme-text-secondary)]"><b className="font-semibold">Why:</b> {why}</div>}
      {str(c.payload['contest']) && <div className="text-[var(--theme-danger)]"><b className="font-semibold">Contested:</b> {str(c.payload['contest'])}</div>}
      {mode === 'edit' && (
        <div className="flex flex-col gap-1.5">
          <textarea aria-label="Answer to send" value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} className="w-full rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] p-2 text-xs text-[var(--theme-text-primary)]" />
          <div className="flex gap-1.5"><Button size="sm" variant="primary" onClick={() => void send(draft)}>Send this</Button><Button size="sm" variant="ghost" onClick={() => setMode('idle')}>Cancel</Button></div>
        </div>
      )}
      {mode === 'contest' && (
        <div className="flex flex-wrap items-end gap-1.5">
          <div className="min-w-48 flex-1"><Input id={`contest-${c.id}`} aria-label="Why you contest it" placeholder="Why (the chief learns from it)" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <Button size="sm" variant="primary" onClick={() => void contest()}>Contest</Button><Button size="sm" variant="ghost" onClick={() => setMode('idle')}>Cancel</Button>
        </div>
      )}
      {mode === 'idle' && (c.status === 'draft' || contestable || (c.kind === 'proposal' && c.status === 'open')) && (
        <div className="flex flex-wrap gap-1.5">
          {c.status === 'draft' && <><Button size="sm" variant="primary" onClick={() => void send()}>Send as is</Button><Button size="sm" onClick={() => setMode('edit')}>Edit and send</Button></>}
          {contestable && <Button size="sm" onClick={() => setMode('contest')} title={c.kind === 'gate' ? 'The gate goes down one rung of its delegation, and the ticket goes back to it for you' : 'The ticket is set aside for you, the station waits'}>Contest</Button>}
          {c.kind === 'proposal' && c.status === 'open' && <><Button size="sm" variant="primary" onClick={() => void decide(true)}>Accept</Button><Button size="sm" variant="ghost" onClick={() => void decide(false)}>Dismiss</Button></>}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ a station's, a gate's and a zone's chief card */

const LEVELS: { value: DelegationLevel; label: string; sub: string; icon: string }[] = [
  { value: 'manual', label: 'Manual', sub: 'You decide, the chief says nothing', icon: 'person' },
  { value: 'shadow', label: 'Shadow', sub: 'The chief says what it would decide; you decide', icon: 'names' },
  { value: 'sampled', label: 'Sampled', sub: 'The chief decides; you check a share', icon: 'gauge' },
  { value: 'delegated', label: 'Delegated', sub: 'The chief decides and signs; urgent stays yours', icon: 'chief' },
  { value: 'rule', label: 'Rule', sub: 'Rules it learnt decide; what none takes is yours', icon: 'rules' },
];
type Patch = (patch: Partial<MachineSpec>) => void;

/** Who decides here, as the "Who decides" lens paints it. */
export function WhoDecides({ machineId }: { machineId: string }) {
  const d = useFactoryStore((s) => s.snapshot?.chief?.deciders[machineId] ?? null), on = useFactoryStore((s) => !!s.snapshot?.chief?.on);
  const who = d?.who ?? 'you';
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--theme-text-secondary)]" title={on ? 'Who decides here now' : 'Chief mode is off: every decision is yours'}>
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: WHO_COLOR[who] }} />{WHO_LABEL[who]}{d?.chief && who !== 'you' ? ` · ${d.chief}` : ''}
    </span>
  );
}

/** A station's chief settings: its Andon cord, a gate's delegation and its record, an agent station's variant on trial. */
export function StationChiefCard({ m, onPatch }: { m: StationSpec; onPatch: Patch }) {
  const andon = useChiefFeature('andon'), gates = useChiefFeature('gates'), kaizen = useChiefFeature('kaizen'), who = useChiefFeature('who');
  const gate = m.exec === 'human_gate' && gates, runs = (m.exec === 'agent' || m.exec === 'skill' || m.exec === 'panel' || m.exec === 'script') && andon, trial = (m.exec === 'agent' || m.exec === 'skill') && kaizen;
  if (!gate && !runs && !trial) return null;
  return (
    <Card className="mt-3">
      <SectionHead icon="chief" right={who ? <WhoDecides machineId={m.id} /> : undefined}>Chief</SectionHead>
      {runs && (
        <CardChoice label="Its agents' questions go to" cols={2} value={m.andon === 'human' ? 'human' : 'chief'} onChange={(v) => onPatch({ andon: v === 'human' ? 'human' : undefined } as Partial<StationSpec>)}
          options={[
            { value: 'chief', label: 'The chief that covers it', sub: 'It answers, or drafts for you if it only prepares; you get what it cannot answer', icon: 'chief' },
            { value: 'human', label: 'Always me (cord pulled)', sub: 'No chief answers here, whatever its coverage', icon: 'person' },
          ]} />
      )}
      {gate && <GateLadder m={m} onPatch={onPatch} />}
      {trial && <VariantTrial m={m} onPatch={onPatch} />}
    </Card>
  );
}

function GateLadder({ m, onPatch }: { m: StationSpec; onPatch: Patch }) {
  const level = m.delegate?.level ?? 'manual';
  const [ladder, setLadder] = useState<Awaited<ReturnType<typeof factoryApi.chiefLadder>> | null>(null);
  useEffect(() => { let live = true; factoryApi.chiefLadder(m.id).then((r) => { if (live) setLadder(r); }).catch(() => { if (live) setLadder(null); }); return () => { live = false; }; }, [m.id, level]);
  const set = (d: Partial<NonNullable<StationSpec['delegate']>>) => onPatch({ delegate: { ...(m.delegate ?? { level: 'manual' }), ...d } } as Partial<StationSpec>);
  return (
    <>
      <CardChoice label="Delegation" value={level} options={LEVELS} onChange={(v) => set({ level: v })} />
      {level === 'sampled' && <CommitInput id="f-sample" label="Share you check (%)" value={String(Math.round((m.delegate?.sample ?? 0.3) * 100))} onCommit={(v) => set({ sample: Math.max(5, Math.min(95, Number(v) || 30)) / 100 })} />}
      {level === 'rule' && <Hint>{m.delegate?.rules?.length ? `${m.delegate.rules.length} rule${m.delegate.rules.length === 1 ? '' : 's'} decide here.` : 'No rule yet: every ticket is yours until the chief has learnt some.'}</Hint>}
      {ladder && (
        <div className="grid grid-cols-3 gap-2 text-center text-[11px] @min-[500px]:grid-cols-6">
          {[['compared', ladder.compared], ['agreement', ladder.rate == null ? '–' : `${Math.round(ladder.rate * 100)}%`], ['decided', ladder.decided], ['contested', ladder.contested], ['deferred', ladder.deferred], ['rules learnt', ladder.rules.length]].map(([k, v]) => (
            <div key={String(k)} className="rounded-md border border-[var(--theme-border)] px-1 py-1"><div className="font-mono text-sm font-semibold text-[var(--theme-text-primary)]">{v}</div><div className="text-[var(--theme-text-muted)]">{k}</div></div>
          ))}
        </div>
      )}
      <Hint>The chief proposes the next rung when it has earned it: 10 compared at 90% agreement for Sampled, 20 at 95% for Delegated, 10 decided without a contest for Rule. A contest takes the gate down one rung.</Hint>
    </>
  );
}

const pct = (a: ArmScore, k: 'completed' | 'questions' | 'failed') => (a.runs ? `${Math.round((a[k] / a.runs) * 100)}%` : '–');
function VariantTrial({ m, onPatch }: { m: StationSpec; onPatch: Patch }) {
  const trial = useFactoryStore((s) => s.snapshot?.chief?.trials[m.id] ?? null), refresh = useFactoryStore((s) => s.refresh);
  const [editing, setEditing] = useState(false);
  const v = m.variant;
  const end = async (adopt: boolean) => { try { await factoryApi.chiefTrial(m.id, adopt); toast.success(adopt ? 'Variant B adopted: it is the station\'s prompt now' : 'Variant B discarded'); await refresh(); } catch { /* toasted */ } };
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel>Variant on trial (Kaizen)</FieldLabel>
      {!v && <div className="flex items-center gap-2"><Hint>None. The chief proposes one when the station asks too many questions or fails; you can also write one.</Hint><Button size="sm" onClick={() => setEditing(true)}>Try a variant</Button></div>}
      {v && (
        <>
          <Hint>{Math.round(v.share * 100)}% of its runs go to B{v.since ? `, since ${new Date(v.since).toLocaleDateString()}` : ''}. Runs of B are named “{m.name || 'Station'} · B”.</Hint>
          <table className="w-full text-[11px]">
            <thead><tr className="text-[var(--theme-text-muted)]"><th className="text-left font-medium" /><th className="font-medium">runs</th><th className="font-medium">done</th><th className="font-medium">questions</th><th className="font-medium">failed</th><th className="font-medium">avg</th></tr></thead>
            <tbody className="font-mono">
              {(['a', 'b'] as const).map((k) => { const s = trial?.[k] ?? { runs: 0, completed: 0, questions: 0, failed: 0, avgMs: null }; return (
                <tr key={k}><td className="font-semibold">{k === 'a' ? 'A (current)' : `B${v.label && v.label !== 'B' ? ` · ${v.label}` : ''}`}</td><td className="text-center">{s.runs}</td><td className="text-center">{pct(s, 'completed')}</td><td className="text-center">{pct(s, 'questions')}</td><td className="text-center">{pct(s, 'failed')}</td><td className="text-center">{s.avgMs ? span(s.avgMs) : '–'}</td></tr>
              ); })}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="primary" onClick={() => void end(true)}>Adopt B</Button>
            <Button size="sm" onClick={() => void end(false)}>Discard B</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit B</Button>
          </div>
        </>
      )}
      {editing && <FactoryPromptEditor title={`${m.name || 'Station'} · B`} value={v?.prompt ?? m.prompt ?? ''} onClose={() => setEditing(false)}
        onSave={(p) => onPatch({ variant: p.trim() ? { ...(v ?? { share: 0.5 }), prompt: p, since: v?.since ?? new Date().toISOString() } : undefined } as Partial<StationSpec>)} />}
    </div>
  );
}

/** A zone's workbench (Atelier): the personas the chief convenes on each ticket that enters, the rounds, the budget. */
export function ZoneBenchCard({ m, onPatch }: { m: ZoneSpec; onPatch: Patch }) {
  const personas = useAgentPersonaStore((s) => s.personas), loaded = useAgentPersonaStore((s) => s.loaded), on = useChiefFeature('atelier');
  useEffect(() => { if (!loaded && on) void useAgentPersonaStore.getState().loadPersonas(); }, [loaded, on]);
  const b = m.bench;
  if (!on) return null;
  const set = (x: Partial<NonNullable<ZoneSpec['bench']>> | null) => onPatch({ bench: x === null ? undefined : { personas: [], ...(b ?? {}), ...x } } as Partial<ZoneSpec>);
  return (
    <Card className="mt-3">
      <SectionHead icon="panel" right={<span className="text-[11px] text-[var(--theme-text-muted)]">{b?.personas.length ? `${b.personas.length} persona${b.personas.length === 1 ? '' : 's'}` : 'off'}</span>}>Workbench (Atelier)</SectionHead>
      <Hint>A ticket that enters is worked on by these personas, round after round, then the chief that covers the zone writes a synthesis in the ticket and proposes the tickets that follow. Chief mode and the chief's Workbenches mandate must be on.</Hint>
      <div className="flex flex-col gap-1"><FieldLabel>Personas</FieldLabel>
        <MultiSelect label="Personas" allLabel="No workbench" values={b?.personas ?? []} options={personas.map((p) => ({ value: p.name, label: p.name }))} onChange={(v) => set(v.length ? { personas: v } : null)} />
      </div>
      {b && b.personas.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <Select id="f-bench-rounds" label="Rounds" value={String(b.rounds ?? 1)} onChange={(e) => set({ rounds: Number(e.target.value) })} options={[1, 2, 3].map((n) => ({ value: String(n), label: String(n) }))} />
          <CommitInput id="f-bench-budget" label="Budget per ticket ($)" value={b.budgetUsd ? String(b.budgetUsd) : ''} onCommit={(v) => set({ budgetUsd: Number(v) > 0 ? Number(v) : undefined })} />
          <label className="col-span-2 flex cursor-pointer items-center gap-2 text-xs">
            <input type="checkbox" checked={b.split !== false} onChange={(e) => set({ split: e.target.checked ? undefined : false })} className="accent-[var(--theme-accent)]" />
            The chief proposes the tickets that follow (split)
          </label>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ the receipt */

/** What a ticket handed to the floor will go through: where it is, what is done, what is ahead and who decides there, when it should be out. */
export function ReceiptView({ r, compact }: { r: ChiefReceipt; compact?: boolean }) {
  return (
    <div className="flex flex-col gap-2 text-xs" data-receipt={r.ticketId}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold text-[var(--theme-text-primary)]">{r.info ? `#${r.info.displayId} ${r.info.title}` : r.ticketId}</span>
        <span className="text-[var(--theme-text-muted)]">{r.floor}{r.chief ? ` · taken by ${r.chief}` : ''}</span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--theme-text-secondary)]">
        <span><b className="font-semibold">Now:</b> {r.where ? `${r.where.name} (${r.where.phase})` : r.onFloor ? 'on the floor' : 'off the floor'}</span>
        <span><b className="font-semibold">Out in:</b> {r.etaMs == null ? 'unknown yet' : `${r.etaPartial ? '≥ ' : '~'}${span(r.etaMs)}`}</span>
        <span><b className="font-semibold">Spent:</b> {money(r.costUsd)}{r.chiefUsd ? ` (chiefs ${money(r.chiefUsd)})` : ''}</span>
      </div>
      {r.where?.note && <Hint>{r.where.note}</Hint>}
      {!compact && r.done.length > 0 && (
        <div><FieldLabel>Done</FieldLabel>
          <ol className="mt-1 flex flex-col gap-0.5">{r.done.map((d, i) => <li key={i} className="flex gap-2"><FIcon name="check" size={12} /><span className="flex-1">{d.name}{d.outcome ? ` → ${d.outcome}` : ''}</span><span className="font-mono text-[var(--theme-text-muted)]">{d.ms ? span(d.ms) : ''}</span></li>)}</ol>
        </div>
      )}
      {!compact && (r.byChief?.length ?? 0) > 0 && (
        <div><FieldLabel>By the chiefs</FieldLabel>
          <ol className="mt-1 flex flex-col gap-0.5">{r.byChief!.map((d, i) => <li key={i} className="flex gap-2"><span className="inline-block h-2 w-2 flex-none translate-y-1 rounded-full" style={{ background: WHO_COLOR.chief }} /><span className="flex-1">{d.chief}: {d.what}</span><span className="text-[var(--theme-text-muted)]">{d.status}</span></li>)}</ol>
        </div>
      )}
      {r.ahead.length > 0 && (
        <div><FieldLabel>Ahead</FieldLabel>
          <ol className="mt-1 flex flex-col gap-0.5">{r.ahead.map((a, i) => (
            <li key={i} className="flex items-center gap-2"><span className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: a.who ? WHO_COLOR[a.who] : 'var(--theme-text-faint)' }} /><span className="flex-1">{a.name}</span>
              <span className="text-[var(--theme-text-muted)]">{a.who ? `${WHO_LABEL[a.who]}${a.chief && a.who !== 'you' ? ` · ${a.chief}` : ''}` : ''}{a.avgMs ? ` · ~${span(a.avgMs)}` : ''}</span></li>
          ))}</ol>
        </div>
      )}
      {r.gatesAhead.length > 0 && <Hint>{r.gatesAhead.length} decision{r.gatesAhead.length === 1 ? '' : 's'} ahead: {r.gatesAhead.map((g) => `${g.name} (${WHO_LABEL[g.who]}${g.chief && g.who !== 'you' ? `, ${g.chief}` : ''})`).join(', ')}.</Hint>}
    </div>
  );
}

/** The receipt of a ticket, read from the server: in the peek of a ticket on the floor. */
export function ReceiptCard({ ticketId }: { ticketId: string }) {
  const [r, setR] = useState<ChiefReceipt | null>(null), [open, setOpen] = useState(false), on = useChiefFeature('receipt');
  const seq = useFactoryStore((s) => s.snapshot?.seq ?? 0);
  useEffect(() => { if (!open || !on) return; let live = true; factoryApi.receipt(ticketId).then((x) => { if (live) setR(x); }).catch(() => { if (live) setR(null); }); return () => { live = false; }; }, [ticketId, open, seq, on]);
  if (!on) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" className="flex items-center gap-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <FIcon name="ticket" size={12} />Receipt
      </button>
      {open && (r ? <ReceiptView r={r} compact /> : <Hint>Reading…</Hint>)}
    </div>
  );
}

/* ------------------------------------------------------------------ chief mode */

/** Chief mode, on or off for the whole factory: off, no chief does anything and the floor works as before chiefs. */
export function ChiefModeSwitch({ compact }: { compact?: boolean }) {
  const on = useFactoryStore((s) => !!s.snapshot?.chief?.on), refresh = useFactoryStore((s) => s.refresh);
  const flip = async () => {
    try { await factoryApi.chiefMode(!on); await refresh(); toast.success(on ? 'Chief mode off' : 'Chief mode on', { detail: on ? 'Every decision is yours again; chiefs and their settings are kept' : 'Chiefs act where they cover, as their duty allows' }); } catch { /* toasted */ }
  };
  return (
    <Button size="sm" variant={on ? 'primary' : 'secondary'} role="switch" aria-checked={on} aria-label="Chief mode" onClick={() => void flip()}
      title={on ? 'Chiefs act where they cover. Off: every decision is yours, as before chiefs; chiefs and settings are kept.' : 'Off: every decision is yours. On: chiefs act where they cover, as their duty allows.'}>
      <FIcon name="chief" size={13} />{compact ? `Chiefs ${on ? 'on' : 'off'}` : `Chief mode ${on ? 'on' : 'off'}`}
    </Button>
  );
}

/* ------------------------------------------------------------------ the features */

/** One switch per feature of the chiefs: each one is tried on its own, the others left for later. */
function Features() {
  const chief = useFactoryStore((s) => s.snapshot?.chief ?? null), refresh = useFactoryStore((s) => s.refresh);
  const [busy, setBusy] = useState<ChiefFeature | null>(null);
  const on = !!chief?.on, features = chief?.features;
  const flip = async (f: ChiefFeature, next: boolean) => {
    setBusy(f);
    try { await factoryApi.chiefFeatures(next ? [f] : [], next ? [] : [f]); await refresh(); toast.success(`${FEATURE_INFO[f].label}: ${next ? 'on' : 'off'}`); } catch { /* toasted */ } finally { setBusy(null); }
  };
  return (
    <div className="flex flex-col gap-3" data-chief-features>
      <Hint>{on ? 'Each feature acts only once it is on here. Switch on what you want to try; the rest stays as it was before chiefs.' : 'Chief mode is off: no feature acts, whatever is switched on here. Turn chief mode on to try the features that are on.'}</Hint>
      <ul className="flex flex-col divide-y divide-[var(--theme-border)] rounded-lg border border-[var(--theme-border)]">
        {CHIEF_FEATURES.map((f) => {
          const lit = features ? features[f] === true : true;
          return (
            <li key={f} className="flex items-start gap-3 px-3 py-2.5" data-feature={f}>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--theme-text-primary)]">{FEATURE_INFO[f].label}</div>
                <div className="text-[11px] text-[var(--theme-text-secondary)]">{FEATURE_INFO[f].what}</div>
              </div>
              <Button size="sm" variant={lit ? 'primary' : 'secondary'} role="switch" aria-checked={lit} aria-label={FEATURE_INFO[f].label} disabled={busy === f || !features} onClick={() => void flip(f, !lit)}>{lit ? 'On' : 'Off'}</Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ the panel */

/** The chief panel: the handover (what was decided for you, what waits on you), the register, the proposals, and an order. */
export function FactoryChiefPanel({ onOpenTicket }: { onOpenTicket: (ticketId: string) => void }) {
  const tab = useChiefPanel((s) => s.tab), open = useChiefPanel((s) => s.open), close = useChiefPanel((s) => s.close);
  const handover = useChiefFeature('handover'), kaizen = useChiefFeature('kaizen'), gates = useChiefFeature('gates'), order = useChiefFeature('receipt'), proposals = kaizen || gates;
  if (!tab) return null;
  const tabs: { id: ChiefPanelTab; label: string }[] = [{ id: 'features', label: 'Features' }, ...(handover ? [{ id: 'handover' as const, label: 'Handover' }] : []), { id: 'register', label: 'Register' }, ...(proposals ? [{ id: 'proposals' as const, label: 'Proposals' }] : []), ...(order ? [{ id: 'order' as const, label: 'Order' }] : [])];
  const shown = tabs.some((t) => t.id === tab) ? tab : 'features';
  const go = (id: string) => { onOpenTicket(id); close(); };
  return (
    <Modal open onClose={close} maxWidth="max-w-3xl" zIndexClass="z-50">
      <div className="flex max-h-[85vh] flex-col" data-chief-panel>
        <div className="flex items-center gap-3 border-b border-[var(--theme-border)] px-4 py-3">
          <FIcon name="chief" size={18} />
          <h2 className="flex-1 text-sm font-semibold text-[var(--theme-text-primary)]">Chiefs</h2>
          <ChiefModeSwitch />
          <Button size="sm" variant="ghost" onClick={close} aria-label="Close">Close</Button>
        </div>
        <div role="tablist" className="flex gap-1 border-b border-[var(--theme-border)] px-3">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={shown === t.id} onClick={() => open(t.id)}
              className={cn('border-b-2 px-3 py-2 text-xs font-semibold', shown === t.id ? 'border-[var(--theme-accent)] text-[var(--theme-text-primary)]' : 'border-transparent text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]')}>{t.label}</button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {shown === 'features' && <Features />}
          {shown === 'handover' && <Handover onOpenTicket={go} />}
          {shown === 'register' && <Register onOpenTicket={go} />}
          {shown === 'proposals' && <Proposals onOpenTicket={go} />}
          {shown === 'order' && <Order />}
        </div>
      </div>
    </Modal>
  );
}

function Handover({ onOpenTicket }: { onOpenTicket: (ticketId: string) => void }) {
  const [hours, setHours] = useState(12), [h, setH] = useState<ChiefHandover | null>(null), [byId, setById] = useState<Map<string, ChiefCase>>(new Map());
  const load = useCallback(async () => {
    try { const [x, c] = await Promise.all([factoryApi.chiefHandover(hours), factoryApi.chiefCases({ limit: 300 })]); setH(x); setById(new Map(c.cases.map((k) => [k.id, k]))); } catch { setH(null); }
  }, [hours]);
  useEffect(() => { void load(); }, [load]);
  if (!h) return <Hint>Reading…</Hint>;
  return (
    <div className="flex flex-col gap-4 text-xs" data-handover>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[var(--theme-text-secondary)]">Since</span>
        <Select id="f-handover-hours" aria-label="Since" value={String(hours)} onChange={(e) => setHours(Number(e.target.value))} options={[1, 4, 12, 24, 72].map((n) => ({ value: String(n), label: n === 1 ? 'the last hour' : `the last ${n} hours` }))} />
        <span className="ml-auto font-mono text-[var(--theme-text-muted)]">stations {money(h.spend.stationsUsd)} · chiefs {money(h.spend.chiefUsd)}</span>
      </div>
      <section><SectionHead icon="exit">{h.out.length} out</SectionHead>
        {h.out.length ? <ul className="mt-1 flex flex-col gap-0.5">{h.out.map((o) => <li key={o.ticketId}><button type="button" className="hover:underline" onClick={() => onOpenTicket(o.ticketId)}>{o.displayId ? `#${o.displayId} ` : ''}{o.title}</button> <span className="text-[var(--theme-text-muted)]">· {o.floor} · {ago(o.at)}</span></li>)}</ul> : <Hint>Nothing left the floor.</Hint>}
      </section>
      <section><SectionHead icon="chief">{h.decided.length} decided for you{h.prepared ? ` · ${h.prepared} prepared` : ''}</SectionHead>
        {h.decided.length ? <ul className="mt-1 flex flex-col gap-1.5">{h.decided.map((d) => { const c = byId.get(d.caseId); return c ? <CaseRow key={d.caseId} c={c} onOpenTicket={onOpenTicket} onChanged={load} /> : <li key={d.caseId}>{d.chief}: {d.what}</li>; })}</ul> : <Hint>No chief decided anything.</Hint>}
      </section>
      <section><SectionHead icon="person">{h.waiting.length} waiting for you</SectionHead>
        {h.waiting.length ? <ul className="mt-1 flex flex-col gap-0.5">{h.waiting.map((w) => <li key={w.ticketId} className="flex gap-2"><button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => onOpenTicket(w.ticketId)}>{w.displayId ? `#${w.displayId} ` : ''}{w.title}</button><span className="flex-none text-[var(--theme-text-muted)]">{w.label} · {w.where} · {span(w.waitMs)}</span></li>)}</ul> : <Hint>Nothing waits on you.</Hint>}
      </section>
      {h.proposal && <section><SectionHead icon="star">Proposal{h.proposals > 1 ? ` (1 of ${h.proposals})` : ''}</SectionHead>
        {byId.get(h.proposal.caseId) ? <ul className="mt-1"><CaseRow c={byId.get(h.proposal.caseId)!} onOpenTicket={onOpenTicket} onChanged={load} /></ul> : <div>{h.proposal.title}</div>}
      </section>}
    </div>
  );
}

function Register({ onOpenTicket }: { onOpenTicket: (ticketId: string) => void }) {
  const [kind, setKind] = useState<ChiefCase['kind'] | ''>(''), [cases, setCases] = useState<ChiefCase[] | null>(null);
  const load = useCallback(async () => { try { setCases((await factoryApi.chiefCases({ ...(kind ? { kind } : {}), limit: 300 })).cases); } catch { setCases([]); } }, [kind]);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="flex flex-col gap-3" data-register>
      <Select id="f-register-kind" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as ChiefCase['kind'] | '')} options={[{ value: '', label: 'Every kind' }, ...(Object.keys(KIND_WORD) as ChiefCase['kind'][]).map((k) => ({ value: k, label: KIND_WORD[k] }))]} />
      {!cases ? <Hint>Reading…</Hint> : !cases.length ? <Hint>Nothing in the register.</Hint> : <ul className="flex flex-col gap-1.5">{cases.map((c) => <CaseRow key={c.id} c={c} onOpenTicket={onOpenTicket} onChanged={load} />)}</ul>}
    </div>
  );
}

function Proposals({ onOpenTicket }: { onOpenTicket: (ticketId: string) => void }) {
  const [cases, setCases] = useState<ChiefCase[] | null>(null), [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setCases((await factoryApi.chiefCases({ kind: 'proposal', limit: 100 })).cases); } catch { setCases([]); } }, []);
  useEffect(() => { void load(); }, [load]);
  const look = async () => { setBusy(true); try { const r = await factoryApi.chiefKaizen(); toast.info(r.proposals.length ? `${r.proposals.length} new proposal${r.proposals.length === 1 ? '' : 's'}` : 'Nothing to propose right now'); await load(); } catch { /* toasted */ } finally { setBusy(false); } };
  const open = (cases ?? []).filter((c) => c.status === 'open'), past = (cases ?? []).filter((c) => c.status !== 'open');
  return (
    <div className="flex flex-col gap-3" data-proposals>
      <div className="flex items-center gap-2"><Hint>Chiefs look at the floor every ten minutes and propose; nothing changes until you accept. A place more shows as a dashed ghost on the floor.</Hint><Button size="sm" onClick={() => void look()} disabled={busy}>Look now</Button></div>
      {!cases ? <Hint>Reading…</Hint> : <>
        {open.length ? <ul className="flex flex-col gap-1.5">{open.map((c) => <CaseRow key={c.id} c={c} onOpenTicket={onOpenTicket} onChanged={load} />)}</ul> : <Hint>No open proposal.</Hint>}
        {past.length > 0 && <><FieldLabel>Decided</FieldLabel><ul className="flex flex-col gap-1.5">{past.slice(0, 20).map((c) => <CaseRow key={c.id} c={c} onOpenTicket={onOpenTicket} onChanged={load} />)}</ul></>}
      </>}
    </div>
  );
}

function Order() {
  const layout = useFactoryStore((s) => s.layout), refresh = useFactoryStore((s) => s.refresh);
  const chiefs = useMemo(() => (layout?.machines ?? []).filter((m) => m.kind === 'chief' && m.mandate?.deposit !== false && m.duty !== 'off'), [layout]);
  const [chiefId, setChiefId] = useState(''), [title, setTitle] = useState(''), [description, setDescription] = useState(''), [type, setType] = useState('feature'), [priority, setPriority] = useState('medium');
  const [receipt, setReceipt] = useState<ChiefReceipt | null>(null), [busy, setBusy] = useState(false);
  const who = chiefId || chiefs[0]?.id || '';
  const send = async () => {
    if (!who || !title.trim()) return;
    setBusy(true);
    try { const r = await factoryApi.chiefDeposit(who, { title: title.trim(), description, type, priority }); setReceipt(r.receipt); setTitle(''); setDescription(''); toast.success(`Ticket #${r.ticket.displayId} handed to the floor`); await refresh(); } catch { /* toasted */ } finally { setBusy(false); }
  };
  if (!chiefs.length) return <Hint>No chief takes orders on this floor: place one, give it the Orders mandate and a duty other than out of office.</Hint>;
  return (
    <div className="flex flex-col gap-3" data-order>
      <Hint>Leave an order with a chief: it creates the ticket, hands it to the floor and gives you a receipt that says what it will go through and when it should be out.</Hint>
      <Select id="f-order-chief" label="Chief" value={who} onChange={(e) => setChiefId(e.target.value)} options={chiefs.map((c) => ({ value: c.id, label: ('name' in c && c.name) || 'Chief' }))} />
      <Input id="f-order-title" label="What you want" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Export the trips list as CSV" />
      <div className="flex flex-col gap-1"><FieldLabel>Details</FieldLabel>
        <textarea aria-label="Details" value={description} onChange={(e) => setDescription(e.target.value)} rows={4} className="w-full rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] p-2 text-xs text-[var(--theme-text-primary)]" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select id="f-order-type" label="Type" value={type} onChange={(e) => setType(e.target.value)} options={TICKET_TYPES.map((t) => ({ value: t, label: TICKET_TYPE_LABELS[t] ?? t }))} />
        <Select id="f-order-priority" label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} options={TICKET_PRIORITIES.filter((p) => p !== 'none').map((p) => ({ value: p, label: p }))} />
      </div>
      <div><Button variant="primary" size="sm" disabled={busy || !title.trim()} onClick={() => void send()}>Hand it over</Button></div>
      {receipt && <Card><SectionHead icon="ticket">Receipt</SectionHead><ReceiptView r={receipt} /></Card>}
    </div>
  );
}

/** On the floor, under the counters: the chiefs at a glance (mode, how many, what waits on you); a click opens the panel. */
export function FactoryChiefChip() {
  const chief = useFactoryStore((s) => s.snapshot?.chief ?? null), any = useFactoryStore((s) => !!s.layout?.machines.some((m) => m.kind === 'chief'));
  const open = useChiefPanel((s) => s.open);
  if (!chief || (!any && !chief.on)) return null;
  const drafts = Object.keys(chief.drafts).length, proposals = chief.proposals.length;
  return (
    <div className="pointer-events-auto absolute right-4 top-11 z-[5] flex items-center gap-1.5" aria-label="Chiefs">
      <ChiefModeSwitch compact />
      <button type="button" onClick={() => open(drafts ? 'register' : proposals ? 'proposals' : 'handover')} data-chief-chip
        className="flex h-[26px] items-center gap-1.5 rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] px-2.5 font-mono text-[11px] font-semibold text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]"
        title="The chief panel: handover, register, proposals, orders">
        <FIcon name="chief" size={13} />{chief.chiefs.length} chief{chief.chiefs.length === 1 ? '' : 's'}
        {drafts > 0 && <Chip hue="yellow">{drafts} draft{drafts === 1 ? '' : 's'}</Chip>}
        {proposals > 0 && <Chip hue="teal">{proposals} proposal{proposals === 1 ? '' : 's'}</Chip>}
      </button>
    </div>
  );
}

/** Under a need (a question, a decision), what a chief prepared for it: the draft to send, or what it would decide. */
export function NeedChief({ ticketId }: { ticketId: string }) {
  const d = useFactoryStore((s) => s.snapshot?.chief?.drafts[ticketId] ?? null), sh = useFactoryStore((s) => s.snapshot?.chief?.shadows[ticketId] ?? null);
  const thinking = useFactoryStore((s) => s.snapshot?.chief?.thinking[ticketId] ?? null), refresh = useFactoryStore((s) => s.refresh);
  const on = useFactoryStore((s) => !!s.snapshot?.chief?.on);
  /* chief mode off: the needs look as they did before chiefs */
  if (!on || (!d && !sh && !thinking)) return null;
  const send = async () => { if (!d) return; try { await factoryApi.chiefSend(d.caseId); toast.success('Answer sent', { detail: 'The station runs again with it' }); await refresh(); } catch { /* toasted */ } };
  return (
    <div className="mt-1 flex flex-col gap-1 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] px-2 py-1.5 text-[11px] shadow-sm" data-need-chief={ticketId} onClick={(e) => e.stopPropagation()}>
      {thinking && !d && !sh && <span className="text-[var(--theme-text-muted)]">{thinking} is thinking…</span>}
      {d && <><span className="text-[var(--theme-text-secondary)]"><b className="font-semibold">{d.chief} drafted:</b> {d.answer.length > 160 ? `${d.answer.slice(0, 160)}…` : d.answer}</span>
        <span className="flex gap-1"><Button size="sm" variant="primary" onClick={() => void send()}>Send</Button><Button size="sm" variant="ghost" onClick={() => useChiefPanel.getState().open('register')}>Edit</Button></span></>}
      {sh && <span className="text-[var(--theme-text-secondary)]"><b className="font-semibold">{sh.chief} would say “{sh.outcome}”</b>{sh.why ? `: ${sh.why.length > 140 ? `${sh.why.slice(0, 140)}…` : sh.why}` : ''}</span>}
    </div>
  );
}
