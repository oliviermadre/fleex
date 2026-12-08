import type { FactoryStats, MachineStats, SeriesPoint } from './stats.js';
import type { ExitLog } from './types.js';

/** A floor's own figures, with the floor they are of. */
export interface OfFloor<T> { floorId: string; floor: string; value: T }
/** A line of an all-floors list: it says which floor it is of. */
export type Floored<T> = T & { floorId: string; floor: string };

/**
 * The whole factory's figures from each floor's (`?floor=all`): totals added up, the mean lead time weighted by what
 * each floor shipped, every machine and every exit counter kept, each machine saying its floor. An id names one machine
 * in the whole factory, so the exits' counters merge without clashing.
 */
export function mergeStats(parts: OfFloor<FactoryStats>[], days: number, since: string, until: string): FactoryStats & { machines: Floored<MachineStats>[] } {
  const machines: Floored<MachineStats>[] = [], exits: Record<string, number> = {};
  for (const { floorId, floor, value: s } of parts) {
    for (const m of s.machines) machines.push({ ...m, floorId, floor });
    for (const [id, n] of Object.entries(s.exits ?? {})) exits[id] = (exits[id] ?? 0) + n;
  }
  const totals = addTotals(parts.map((p) => p.value.totals));
  const out: FactoryStats & { machines: Floored<MachineStats>[] } = { since, until, days, machines, totals, exits };
  /* the period before and the series are merged only when every floor gives them: part of the factory would be a false comparison */
  const previous = parts.map((p) => p.value.previous);
  if (previous.every((t): t is FactoryStats['totals'] => !!t)) out.previous = addTotals(previous);
  const bucket = parts[0]?.value.bucket;
  if (bucket && parts.every((p) => p.value.series && p.value.bucket === bucket)) { out.bucket = bucket; out.series = mergeSeries(parts.map((p) => p.value.series!)); }
  return out;
}

/**
 * Floors' series merged bucket by bucket, by their start (`t`, UTC-aligned, so the same on every floor): every bucket
 * of any floor kept, oldest first, counts and costs added, the mean lead time weighted by what each floor shipped.
 */
export function mergeSeries(list: SeriesPoint[][]): SeriesPoint[] {
  const byT = new Map<string, SeriesPoint & { lead: number; timed: number }>();
  for (const series of list) for (const p of series) {
    let row = byT.get(p.t);
    if (!row) { row = { t: p.t, shipped: 0, runs: 0, failed: 0, costUsd: 0, humanMs: 0, avgLeadMs: null, lead: 0, timed: 0 }; byT.set(p.t, row); }
    row.shipped += p.shipped; row.runs += p.runs; row.failed += p.failed; row.costUsd += p.costUsd; row.humanMs += p.humanMs;
    if (p.avgLeadMs !== null && p.shipped > 0) { row.lead += p.avgLeadMs * p.shipped; row.timed += p.shipped; }
  }
  return [...byT.values()].sort((a, b) => a.t.localeCompare(b.t)).map(({ lead, timed, ...p }) => ({ ...p, costUsd: Math.round(p.costUsd * 10_000) / 10_000, avgLeadMs: timed ? Math.round(lead / timed) : null }));
}

/** Floors' totals added up, the mean lead time weighted by what each floor shipped (null when nothing shipped). */
function addTotals(list: FactoryStats['totals'][]): FactoryStats['totals'] {
  const totals = { runs: 0, failed: 0, questions: 0, costUsd: 0, shipped: 0, avgLeadMs: null as number | null, humanMs: 0 };
  let lead = 0, timed = 0;
  for (const t of list) {
    totals.runs += t.runs; totals.failed += t.failed; totals.questions += t.questions;
    totals.costUsd += t.costUsd; totals.shipped += t.shipped; totals.humanMs += t.humanMs;
    if (t.avgLeadMs !== null && t.shipped > 0) { lead += t.avgLeadMs * t.shipped; timed += t.shipped; }
  }
  totals.avgLeadMs = timed ? lead / timed : null;
  return totals;
}

/** What left by every exit of every floor (`?floor=all`): each floor's log, one after the other, each exit saying its floor. */
export function mergeExitLogs(parts: OfFloor<ExitLog>[], days: number, since: string): ExitLog & { exits: Floored<ExitLog['exits'][number]>[] } {
  return {
    machineId: null, days, since,
    exits: parts.flatMap(({ floorId, floor, value }) => value.exits.map((e) => ({ ...e, floorId, floor }))),
    tickets: parts.flatMap((p) => p.value.tickets).sort((a, b) => b.shippedAt.localeCompare(a.shippedAt)),
    items: parts.flatMap((p) => p.value.items).sort((a, b) => b.shippedAt.localeCompare(a.shippedAt)),
  };
}
