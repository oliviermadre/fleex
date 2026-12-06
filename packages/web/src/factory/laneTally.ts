import type { FactoryStats, FactoryTicket } from './types';

/**
 * How many tickets left a station by each of its outcomes over the last days: what the floor's stats counted, plus
 * what was seen leaving since they were counted. The stats are asked for every minute; without what was seen, a lane's
 * count would drop back the moment its ticket is carried away, until the next answer.
 */
export class LaneTally {
  /** Ticket visits seen done in a station, by `machineId:runId`: its outcome and when it was first seen so. */
  private seen = new Map<string, { machineId: string; outcome: string; at: string }>();

  /** Notes the tickets done in a station (`out`, with an outcome) of this snapshot. */
  note(tickets: readonly FactoryTicket[], now: string): void {
    for (const t of tickets) {
      if (t.phase !== 'out' || !t.machineId || !t.outcome || !t.runId) continue;
      const key = `${t.machineId}:${t.runId}`;
      if (!this.seen.has(key)) this.seen.set(key, { machineId: t.machineId, outcome: t.outcome, at: now });
    }
  }

  /** The counts of one station: its stats, plus the visits seen after they were counted. Visits they include are forgotten. */
  counts(machineId: string, stats: FactoryStats | null): Record<string, number> {
    const out: Record<string, number> = { ...(stats?.machines.find((m) => m.machineId === machineId)?.outcomes ?? {}) };
    for (const [key, v] of this.seen) {
      if (stats && v.at < stats.until) { this.seen.delete(key); continue; }
      if (v.machineId === machineId) out[v.outcome] = (out[v.outcome] ?? 0) + 1;
    }
    return out;
  }
}
