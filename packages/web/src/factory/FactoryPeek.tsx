import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ticketAnywhere } from './floors';
import { TICKET_STATUS_LABELS, type AgentExecution, type TicketComment, type TicketType } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import { MarkdownRenderer } from '../components/scratchpad/MarkdownRenderer';
import { PriorityIndicator } from '../components/tickets/PriorityIndicator';
import { ComplexityBadge } from '../components/tickets/ComplexityBadge';
import { TicketTypeBadge } from '../components/tickets/TicketTypeBadge';
import { PrBadgeGroup } from '../components/ui/PrBadgeGroup';
import { ExternalLinkIcon } from '../components/sidebar/icons';
import { DeliverableCard } from '../components/work/task/DeliverableCard';
import { Composer } from '../components/work/task/Composer';
import { RunCard } from '../components/work/task/RunCard';
import { buildStream } from '../components/work/selectors';
import { useTicketDeliverables } from '../components/work/panel/useTicketDeliverables';
import * as api from '../services/api';
import { cn } from '../lib/cn';
import { parseGithubPrRef, type LinkedPr } from '../lib/prRef';
import { useFactoryStore } from './factoryStore';
import { complexityOf, priorityOf, TicketToken } from './FactoryTicketMeta';
import { NEED_LABEL, needKind } from './needs';
import { useTicketRuns, type TicketRuns } from './useTicketRuns';
import { useGateReasonDraft } from './useGateReasonDraft';
import { useCommentDraft } from '../hooks/useCommentDraft';
import { FactoryPeekRun, RunDot } from './FactoryPeekRun';
import { peekDock } from './peekDock';
import type { FactoryRun, FactoryTicket, StationExec } from './types';

const REFRESH_MS = 3000;
const noop = () => {};
/** The stations whose run starts an agent execution, so a log to show once its id is known. */
const LOGGED: readonly StationExec[] = ['agent', 'skill', 'panel', 'split'];

function Bubble({ c }: { c: TicketComment }) {
  return (
    <div className={cn('max-w-[92%] rounded-lg px-2.5 py-1.5 text-[12.5px]', c.authorType === 'user' ? 'self-end bg-[var(--theme-accent-muted)]' : 'self-start border border-[var(--theme-border)]')}>
      {c.authorType !== 'user' && <div className="mb-0.5 text-[10.5px] text-[var(--theme-text-muted)]">{c.authorName}</div>}
      <div className="text-[var(--theme-text-primary)]"><MarkdownRenderer content={c.body} onToggleCheckbox={noop} /></div>
    </div>
  );
}

/** The id of the Run tab's entry for an agent launched by hand: one per execution. */
const BY_HAND = 'by-hand:';

/**
 * The station runs, plus the agent someone launched by hand on the ticket while it runs (`agentRun`): it is then the
 * current run, so the Run tab opens on its log. No station ran it: it is not in the factory's runs.
 */
export function withRunByHand(runs: TicketRuns, ft: FactoryTicket | null): TicketRuns {
  const a = ft?.agentRun;
  if (!a) return runs;
  const byHand: FactoryRun = {
    id: `${BY_HAND}${a.executionId}`, ticketId: ft.ticketId, machineId: ft.machineId ?? '', machineName: 'Launched by hand', executor: 'agent',
    status: 'running', outcome: null, executionId: a.executionId, error: null, startedAt: a.startedAt, finishedAt: null,
  };
  return { ...runs, list: [...runs.list.filter((r) => r.executionId !== a.executionId), byHand], current: byHand };
}

/**
 * A ticket's thread, docked on the right of the floor (`peekDock`), at the first click: enough to read what an agent asks or what a gate has
 * to decide on, without opening the ticket. On top, what matters about the ticket: its type, status, priority and
 * complexity, and its pull requests as the chips every Fleex view shows. The whole conversation scrolls, with the
 * deliverables where they were produced.
 * What the ticket waits for is done from here: a decision with its optional reason, an answer, another run.
 *
 * Once a station has run the ticket, a Thread · Run switch shows that run's log in the card too. A ticket a station
 * is running opens on its live log: on a running ticket, that is what one clicks to see. Anything else opens on the
 * thread, the log one click away. The tab is not remembered: each opening applies the rule again.
 *
 * The thread carries the ticket's runs among its messages, as the Work stream does: a run card sits where the run
 * started. A click on one shows its log in the Run tab; a run no station started (no Run tab for it) pops out.
 */
export function FactoryPeek({ ticketId, onOpen, onClose, onPopOut, hudHidden = false }: { ticketId: string; onOpen: () => void; onClose: () => void; onPopOut?: (executionId: string, title: string) => void; hudHidden?: boolean }) {
  const store = useFactoryStore();
  /* on the floor shown, or selected from Needs you on another floor: its own floor's machines say where it is */
  const found = ticketAnywhere(store.snapshot, store.floorStates, ticketId), ft = found?.ticket ?? null;
  const machines = found?.here ? store.layout?.machines : found?.state.floor.layout.machines;
  const machine = ft && machines ? machines.find((m) => m.id === ft.machineId) ?? null : null;
  const logged = machine?.kind === 'station' && !!machine.exec && LOGGED.includes(machine.exec);
  const stationRuns = useTicketRuns(ft, found?.state.serverTime ?? store.snapshot?.serverTime);
  /* an agent launched by hand runs on it: its log is the ticket's current run, as a station's would be */
  const runs = useMemo(() => withRunByHand(stationRuns, ft), [stationRuns, ft]);
  const [tab, setTab] = useState<'thread' | 'run'>(() => ((ft?.phase === 'running' && logged) || ft?.agentRun ? 'run' : 'thread'));
  /* the run on screen: set once one is shown, then changed only by a click (the picker, or following the ticket) */
  const [picked, setPicked] = useState<{ id: string; base: string | null } | null>(null);
  const pick = picked?.id ?? null;
  const [comments, setComments] = useState<TicketComment[] | null>(null);
  const [executions, setExecutions] = useState<AgentExecution[]>([]);
  /* drafts, as the ticket's composer's (#1006): the reply is the ticket's comment draft, the reason one per gate */
  const { draft, setDraft } = useCommentDraft(ticketId);
  const { reason, setReason, clearReason, key: reasonKey } = useGateReasonDraft(ticketId, ft?.machineId);
  const [busy, setBusy] = useState(false);
  const { deliverables } = useTicketDeliverables(ticketId);
  const thread = useRef<HTMLDivElement>(null), seen = useRef(-1);

  const load = useCallback(async () => {
    /* the runs come with the messages, so a run card's state follows the run; without them the thread still shows */
    const [c, e] = await Promise.allSettled([api.fetchTicketComments(ticketId), api.fetchExecutionsForTicket(ticketId)]);
    if (c.status === 'fulfilled') setComments(c.value);   // else the API helper already raised a toast
    if (e.status === 'fulfilled') setExecutions(e.value);
  }, [ticketId]);
  const stream = useMemo(() => (comments ? buildStream(comments, [], executions, deliverables) : null), [comments, executions, deliverables]);
  useEffect(() => { setComments(null); setExecutions([]); seen.current = -1; void load(); const id = window.setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS); return () => window.clearInterval(id); }, [load]);
  /* it opens on the end of the thread and follows what is added; scrolled up, it stays where it was put */
  useEffect(() => { const n = thread.current; if (n && stream && stream.length !== seen.current) { seen.current = stream.length; n.scrollTop = n.scrollHeight; } }, [stream]);

  const current = runs.current;
  const pending = ft?.phase === 'running' && logged && !!ft.runId && !(current?.id === ft.runId && current.executionId);
  const switchable = runs.list.length > 0 || pending;
  const view = switchable ? tab : 'thread';
  const candidates = current && !runs.list.includes(current) ? [...runs.list, current] : runs.list;
  /* a run launched by hand that ended is no longer listed: the tab falls back on the ticket's run */
  const shown = (pick ? candidates.find((r) => r.id === pick) : null) ?? (pick && !pick.startsWith(BY_HAND) ? null : current);
  /* `base` is the ticket's run when the pick was made: the ticket moved on only if that changed since, not when an older run is picked */
  const setPick = (id: string) => setPicked({ id, base: current?.id ?? null });
  const next = pick && current && current.id !== pick && current.id !== picked?.base && current.status === 'running' ? current : null;
  useEffect(() => { if (view === 'run' && !pick && current?.executionId) setPicked({ id: current.id, base: current.id }); }, [view, pick, current]);
  /* a run card in the thread: a station's run opens on the Run tab, any other one in the floating panel */
  const openRun = (executionId: string, title: string) => {
    const r = runs.list.find((x) => x.executionId === executionId);
    if (r) { setPick(r.id); setTab('run'); } else if (onPopOut) { onPopOut(executionId, title); onClose(); }
  };

  if (!ft) return null;
  const info = ft.info, need = needKind(ft), gate = ft.phase === 'review' && machine?.kind === 'station' ? machine : null;
  const where = `${machine ? machine.name || machine.kind : 'On the floor'}${need ? ` · ${NEED_LABEL[need]}` : ''}`;
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); await load(); } catch { /* toast already shown */ } finally { setBusy(false); } };
  /* the composer clears the draft once this resolves, and keeps it when it throws */
  const say = async (body: string) => { setBusy(true); try { await api.postTicketComment(ticketId, body); await load(); } finally { setBusy(false); } };
  /* Escape in a field: with something typed it only leaves the field, empty it closes the card, as it does on the floor.
     It bubbles up from the composer's textarea; the mention menu, when open, has already taken it (defaultPrevented). */
  const escape = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const field = e.target;
    if (e.key !== 'Escape' || e.defaultPrevented || !(field instanceof HTMLTextAreaElement)) return;
    e.preventDefault(); if (field.value) field.blur(); else onClose();
  };
  const prs = (info?.links?.prs ?? []).flatMap((ref): LinkedPr[] => { const p = parseGithubPrRef(ref); return p ? [{ ...p, title: ref }] : []; });

  return (
    <div role="dialog" aria-label={`Ticket ${info?.displayId ?? ''}`} style={peekDock(hudHidden)}
      className="fx-peek fx-panel absolute z-[9] flex flex-col rounded-xl border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] text-[var(--theme-text-primary)]">
      <div className="fx-panel-head flex flex-none flex-wrap items-start gap-x-2.5 gap-y-1 rounded-t-xl px-2.5 py-2">
        <TicketToken info={info ? { ...info, favorite: false } : null} size={26} />
        <div className="min-w-0 flex-1">
          <b className="block truncate text-[13px] text-[var(--theme-text-primary)]">{info?.title ?? ticketId}</b>
          <span className="block truncate text-[11px] text-[var(--theme-text-muted)]"><span className="font-mono">#{info?.displayId ?? '?'}</span> · {where}</span>
        </div>
        {switchable && (
          <div role="tablist" aria-label="Thread or run" className="fx-readout flex flex-none gap-0.5 rounded-md bg-[var(--theme-bg-overlay)] p-0.5">
            {(['thread', 'run'] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setTab(k)}
                className={cn('flex items-center gap-1.5 rounded px-2 py-0.5 text-[11.5px] font-semibold', view === k ? 'fx-key fx-key-sm bg-[var(--theme-bg-surface)] text-[var(--theme-text-primary)]' : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]')}>
                {k === 'thread' ? <>Thread{comments && comments.length > 0 && <span className="font-normal text-[var(--theme-text-faint)]">{comments.length}</span>}</> : <><RunDot run={current} starting={pending} />Run</>}
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={onOpen} aria-label="Open the ticket" title="Open the whole ticket (also a double-click; Enter on the floor talks to it)"
          className="fx-key fx-key-sm flex h-6 w-6 flex-none items-center justify-center rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]">
          <ExternalLinkIcon size={14} />
        </button>
        {/* full width under the token: the tabs leave the title column too narrow for two PR chips side by side */}
        {info && (
          <div className="flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1 pl-[36px] text-[11px]" aria-label="Ticket context">
            <TicketTypeBadge type={info.type as TicketType} />
            <span className="text-[var(--theme-text-secondary)]">{TICKET_STATUS_LABELS[info.status] ?? info.status}</span>
            <PriorityIndicator priority={priorityOf(info)} /><ComplexityBadge complexity={complexityOf(info)} />
            {prs.length > 0 && <PrBadgeGroup prs={prs} density="card" />}
          </div>
        )}
      </div>
      {view === 'run' && <FactoryPeekRun runs={runs} shown={shown} next={next} onPick={setPick} onOpen={onOpen} onPopOut={onPopOut && ((id, title) => { onPopOut(id, title); onClose(); })} />}
      {/* the thread stays mounted behind the Run tab: its scroll, its comments and a draft survive a look at the log */}
      <div className={view === 'run' ? 'hidden' : 'contents'}>
      <div ref={thread} className="flex min-h-[72px] flex-1 flex-col gap-2 overflow-y-auto p-2.5">
        {stream === null ? <div className="flex justify-center py-4"><Spinner /></div>
          : stream.length === 0 ? <div className="py-4 text-center text-xs text-[var(--theme-text-muted)]">No message on this ticket yet.</div>
          : stream.map((entry) => entry.kind === 'run' ? <RunCard key={`r-${entry.execution.id}`} execution={entry.execution} onOpen={openRun} />
            : entry.kind === 'comment' ? <Bubble key={entry.comment.id} c={entry.comment} />
            : entry.kind === 'deliverable' ? <DeliverableCard key={`d-${entry.deliverable.id}`} deliverable={entry.deliverable} /> : null)}
      </div>
      <div className="fx-panel-foot flex flex-none flex-wrap items-center gap-1.5 rounded-b-xl p-2">
        {gate ? (
          <>
            <span className="basis-full text-[11px] font-semibold text-[var(--theme-warning)]">{gate.name || 'The gate'} waits for your decision</span>
            <div className="basis-full" onKeyDown={escape}>
              <Composer bare ticketId={ticketId} value={reason} onChange={setReason} onSend={noop} submitOn="none" showExecBar={false} showSend={false}
                placeholder="Reason (optional), kept in the thread: markdown, paste a screenshot" />
            </div>
            {gate.outcomes.map((o, i) => <Button key={o} size="sm" variant={i === 0 ? 'primary' : 'secondary'} disabled={busy} onClick={() => { const k = reasonKey; void run(async () => { if (await store.resolve(ticketId, o, reason)) clearReason(k); }); }}>{o}</Button>)}
          </>
        ) : (
          <>
            <div className="basis-full" onKeyDown={escape}>
              <Composer bare ticketId={ticketId} value={draft} onChange={setDraft} onSend={say} posting={busy} showExecBar={false}
                placeholder={ft.phase === 'question' && machine?.kind === 'station' ? 'Answer: the station takes the ticket again' : 'Reply: markdown, @ to mention, paste a screenshot'} />
            </div>
            {ft.phase === 'failed' && <Button size="sm" disabled={busy} onClick={() => run(() => store.putBack(ticketId))}>Run again</Button>}
          </>
        )}
      </div>
      </div>
    </div>
  );
}
