/**
 * The tickets that wait for someone, and what each waits for: a decision at a gate, an answer to an agent, a look at
 * a failed run (a station's, or its zone's agent's), a ticket a human set aside and has to put back, one lying on the floor. Longest wait first.
 * This is the list shown top-left on the floor, and what the left and right arrows walk.
 */
import { portName } from './teleport';
import { QUESTION_OUTCOME, RELEASE_RUN_FAILED, type FactoryTicket, type MachineSpec } from './types';

export type NeedKind = 'decision' | 'question' | 'failed' | 'aside' | 'floor' | 'zone';
export interface Need { ticket: FactoryTicket; kind: NeedKind; where: string; waitMs: number; /** The floor it is on, in a factory that has several (`floors.ts`). */ floor?: { id: string; name: string; color: string; n: number } }
export const NEED_LABEL: Record<NeedKind, string> = { decision: 'decision', question: 'question', failed: 'run failed', aside: 'set aside by you', floor: 'on the floor', zone: 'waiting for you' };

export function needKind(t: FactoryTicket): NeedKind | null {
  /* an agent launched by hand works on it: it leaves the list while it runs, and comes back if it still waits after */
  if (t.agentRun) return null;
  if (t.phase === 'review') return 'decision';
  if (t.phase === 'failed') return 'failed';
  /* its zone's agent failed on it: kept in the zone until someone retries it or lets it out */
  if (t.releaseRun?.status === 'failed') return 'failed';
  if (t.phase === 'aside') return 'aside';
  /* an unanswered question travels with its ticket (an arm that takes questions) until a station takes it again */
  if (t.phase === 'question' || t.outcome === QUESTION_OUTCOME) return 'question';
  if (t.phase === 'loose') return 'floor';
  return null;
}

const placeOf = (m: MachineSpec | undefined): string => !m ? 'Floor' : m.kind === 'belt' || m.kind === 'bridge' ? 'On a belt' : m.kind === 'arm' ? 'In an arm' : m.kind === 'teleporter' ? portName(m)
  : m.name || (m.kind === 'station' ? (m.exec === 'human_gate' ? 'Gate' : 'Station') : m.kind === 'zone' ? 'Zone' : m.kind === 'desk' ? 'Desk' : m.kind === 'intake' ? 'Intake' : m.kind === 'scheduler' ? 'Scheduler' : m.kind === 'webhook' ? 'Webhook' : m.kind === 'github' ? 'GitHub Intake' : 'Exit');

/** Where a ticket is and what happens to it there, in words: the two lines of the Factory group in a ticket's context. */
export function standing(t: FactoryTicket, m: MachineSpec | null | undefined): { where: string; state: string } {
  const out = t.outcome && t.outcome !== QUESTION_OUTCOME ? ` as ${t.outcome}` : '';
  const state = t.agentRun ? 'An agent launched by hand is running on it'
    : t.phase === 'review' ? 'Waiting for your decision'
    : t.phase === 'failed' ? 'The run failed'
    : t.phase === 'aside' ? 'Set aside by you'
    : t.phase === 'question' ? 'Asked you a question'
    : t.phase === 'running' ? 'Running'
    : t.phase === 'wait' ? t.note || 'Waiting to start'
    : t.phase === 'out' ? `Done${out}, waiting to be taken`
    : t.phase === 'loose' ? 'Lying there until it is put on a machine'
    : t.outcome === QUESTION_OUTCOME ? 'Carries a question for you'
    : t.phase === 'port' ? 'In a teleporter'
    : t.releaseRun?.status === 'failed' ? RELEASE_RUN_FAILED
    : t.releaseRun?.status === 'running' ? "Its zone's agent is running on it"
    : t.releaseRun ? "Waiting for its zone's agent"
    : t.phase === 'zone' ? 'Kept there' : 'On its way';
  return { where: placeOf(m ?? undefined), state };
}

export function needsOf(tickets: readonly FactoryTicket[], machines: readonly MachineSpec[], now: string): Need[] {
  const byId = new Map(machines.map((m) => [m.id, m])), at = Date.parse(now) || 0, out: Need[] = [];
  for (const t of tickets) {
    const m = t.machineId ? byId.get(t.machineId) : undefined;
    /* a ticket in a zone whose tickets wait for someone (work done by hand), released or not, for as long as it is in it */
    const kind = needKind(t) ?? (!t.agentRun && t.phase === 'zone' && m?.kind === 'zone' && m.needsYou ? 'zone' : null);
    if (!kind) continue;
    const since = Date.parse(t.since);
    out.push({ ticket: t, kind, where: placeOf(m), waitMs: at && since ? Math.max(0, at - since) : 0 });
  }
  return out.sort((a, b) => b.waitMs - a.waitMs || a.ticket.ticketId.localeCompare(b.ticket.ticketId));
}

/** The ticket before or after one in the list, round and round; the first (or the last) when that one is not in it. */
export function stepNeed(needs: readonly Need[], current: string | null, dir: 1 | -1): string | null {
  if (!needs.length) return null;
  const i = needs.findIndex((n) => n.ticket.ticketId === current);
  return needs[i < 0 ? (dir > 0 ? 0 : needs.length - 1) : (i + dir + needs.length) % needs.length]!.ticket.ticketId;
}
