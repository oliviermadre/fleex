import type { FactoryLayout, FactoryLotRow, FactoryRunRow, RunExecutor, SchedulerRunRow } from './types.js';

/** What the stats need from an agent execution: enough to price a station run. */
export interface ExecutionCost { id: string; ticketId: string | null; startedAt: string; costUsd: number | null }

export interface MachineStats {
  machineId: string;
  name: string;
  executor: RunExecutor;
  /** False when the machine has been removed from the floor since it ran. */
  onFloor: boolean;
  /** Visits: one per ticket that entered and started a run (or reached the gate). */
  runs: number;
  completed: number;
  failed: number;
  /** Runs where the agent asked a question instead of answering. */
  questions: number;
  /** Mean wall time of a finished agent, skill or panel run. Null when none finished. */
  avgRunMs: number | null;
  /** Mean time a human took here: to decide at a gate, or to answer a question. Null when it never happened. */
  avgHumanMs: number | null;
  /** How many times a human was waited for here. */
  humanWaits: number;
  /** Total time tickets spent here waiting for a human. */
  humanMs: number;
  costUsd: number;
  /** How many tickets left by each outcome. */
  outcomes: Record<string, number>;
}

export interface FactoryStats {
  since: string;
  until: string;
  days: number;
  machines: MachineStats[];
  totals: {
    runs: number; failed: number; questions: number; costUsd: number;
    /** Tickets that reached an exit. */
    shipped: number;
    /** Mean time from hand-over to exit. Null when nothing shipped. */
    avgLeadMs: number | null;
    humanMs: number;
  };
  /** How many left by each exit, by machine id (the tickets it shipped and the items archived there): what an exit shows on the floor. */
  exits: Record<string, number>;
  /** The same totals over the period of the same length just before (`days` days before `since`), to read a trend. Absent from an older server. */
  previous?: FactoryStats['totals'];
  /** How the period is cut in `series`. Absent from an older server. */
  bucket?: StatsBucket;
  /** The totals of the period, bucket by bucket (UTC-aligned, oldest first): what the floor's production graph draws. Absent from an older server. */
  series?: SeriesPoint[];
}

/** How a period is cut for its series: by the hour, the UTC day, or the ISO week (Monday 00:00 UTC). */
export type StatsBucket = 'hour' | 'day' | 'week';
export const STATS_BUCKETS: readonly StatsBucket[] = ['hour', 'day', 'week'];

/** One bucket of a series: what started (or shipped) in it. */
export interface SeriesPoint {
  /** The bucket's start, ISO UTC; the first bucket's may fall before `since`. */
  t: string;
  shipped: number; runs: number; failed: number; costUsd: number; humanMs: number;
  /** Mean lead time of the tickets shipped in the bucket. Null when none shipped. */
  avgLeadMs: number | null;
}

/** What one run adds to the totals, told to `computeStats`'s `tally` with the time it is dated by. */
export interface Tally { runs?: number; failed?: number; costUsd?: number; humanMs?: number; shipped?: number; leadMs?: number }

const ms = (a: string, b: string): number => Math.max(0, new Date(b).getTime() - new Date(a).getTime());

/**
 * What happened on the floor over a period, machine by machine, from the run
 * rows alone (plus what each agent execution cost). Pure: the same rows always
 * give the same numbers.
 *
 * - A gate's human time is how long the ticket waited for its decision.
 * - A question's human time runs from the moment the agent asked to the next
 *   run of that ticket (the answer and "run again"), or to `until` when it is
 *   still unanswered.
 * - A run costs what its execution cost. A panel starts one execution per
 *   persona and only its synthesis is linked to the run, so a panel run also
 *   takes the ticket's other executions started while it ran.
 * - A Scheduler is a machine like the others: each of its runs counts (a slot
 *   skipped or missed ran nothing, and is left out) and costs what its
 *   execution cost. A run that ended with or without a ticket is completed.
 */
export function computeStats(input: { runs: FactoryRunRow[]; executions: ExecutionCost[]; layout: FactoryLayout; since: string; until: string; days: number; /** Items archived at an exit over the period. */ exitItems?: { machineId: string | null }[]; /** The zones' agents' runs over the period (lots, and tickets let out one by one). */ lots?: FactoryLotRow[]; /** The Schedulers' runs over the period. */ schedulerRuns?: SchedulerRunRow[];
  /** Told what each run adds to the totals, dated by its start (a shipment by its arrival at the exit): what a series is cut from. */
  tally?: (at: string, add: Tally) => void }): FactoryStats {
  const { runs, executions, layout, since, until, days } = input;
  const onFloor = new Map(layout.machines.map((m) => [m.id, m]));
  const execById = new Map(executions.map((e) => [e.id, e]));
  const execByTicket = new Map<string, ExecutionCost[]>();
  for (const e of executions) if (e.ticketId) { const a = execByTicket.get(e.ticketId); if (a) a.push(e); else execByTicket.set(e.ticketId, [e]); }
  const byTicket = new Map<string, FactoryRunRow[]>();
  for (const r of runs) { const a = byTicket.get(r.ticketId); if (a) a.push(r); else byTicket.set(r.ticketId, [r]); }
  for (const a of byTicket.values()) a.sort((p, q) => p.startedAt.localeCompare(q.startedAt));

  const machines = new Map<string, MachineStats & { runMs: number; finished: number }>();
  const totals = { runs: 0, failed: 0, questions: 0, costUsd: 0, shipped: 0, avgLeadMs: null as number | null, humanMs: 0 };
  let leadMs = 0;
  const priced = new Set<string>();
  const price = (id: string): number => {
    if (priced.has(id)) return 0;
    priced.add(id);
    return execById.get(id)?.costUsd ?? 0;
  };

  const tally = input.tally ?? (() => {});
  const exits: Record<string, number> = {};
  for (const i of input.exitItems ?? []) if (i.machineId) exits[i.machineId] = (exits[i.machineId] ?? 0) + 1;
  for (const r of runs) {
    if (r.executor === 'exit') {
      /* the exit counts all that left by it; shipped and lead time leave out what was cancelled (an older run, of no outcome, shipped) */
      exits[r.machineId] = (exits[r.machineId] ?? 0) + 1;
      if (r.outcome !== 'cancelled') {
        const lead = r.finishedAt ? ms(r.startedAt, r.finishedAt) : 0;
        totals.shipped++; leadMs += lead;
        tally(r.finishedAt ?? r.startedAt, { shipped: 1, leadMs: lead });
      }
      continue;
    }
    let m = machines.get(r.machineId);
    if (!m) {
      const spec = onFloor.get(r.machineId);
      m = { machineId: r.machineId, name: spec?.name || r.machineName, executor: r.executor, onFloor: !!spec, runs: 0, completed: 0, failed: 0, questions: 0, avgRunMs: null, avgHumanMs: null, humanWaits: 0, humanMs: 0, costUsd: 0, outcomes: {}, runMs: 0, finished: 0 };
      machines.set(r.machineId, m);
    }
    m.runs++; totals.runs++;
    const failed = r.status === 'failed' || r.status === 'interrupted';
    if (r.status === 'completed') m.completed++;
    if (failed) { m.failed++; totals.failed++; }
    if (r.status === 'question') { m.questions++; totals.questions++; }
    if (r.outcome) m.outcomes[r.outcome] = (m.outcomes[r.outcome] ?? 0) + 1;

    if (r.executor === 'human_gate') {
      const waited = ms(r.startedAt, r.finishedAt ?? until);
      m.humanWaits++; m.humanMs += waited;
      tally(r.startedAt, { runs: 1, failed: failed ? 1 : 0, humanMs: waited });
      continue;
    }
    if (r.finishedAt && r.status !== 'interrupted') { m.runMs += ms(r.startedAt, r.finishedAt); m.finished++; }
    let waited = 0, cost = 0;
    if (r.status === 'question' && r.finishedAt) {
      const next = byTicket.get(r.ticketId)?.find((o) => o.id !== r.id && o.startedAt >= r.finishedAt!);
      waited = ms(r.finishedAt, next?.startedAt ?? until);
      m.humanWaits++; m.humanMs += waited;
    }
    if (r.executionId) cost += price(r.executionId);
    if (r.executor === 'panel') {
      const end = r.finishedAt ?? until;
      for (const e of execByTicket.get(r.ticketId) ?? []) if (e.startedAt >= r.startedAt && e.startedAt <= end) cost += price(e.id);
    }
    m.costUsd += cost;
    tally(r.startedAt, { runs: 1, failed: failed ? 1 : 0, humanMs: waited, costUsd: cost });
  }

  /* a zone's agent is a run like the others: one per lot (or per ticket let out), priced by its execution */
  for (const l of input.lots ?? []) {
    if (!l.executionId || !l.startedAt) continue;
    let m = machines.get(l.machineId);
    if (!m) {
      const spec = onFloor.get(l.machineId);
      m = { machineId: l.machineId, name: (spec && 'name' in spec && spec.name) || l.machineName || 'Zone', executor: 'agent', onFloor: !!spec, runs: 0, completed: 0, failed: 0, questions: 0, avgRunMs: null, avgHumanMs: null, humanWaits: 0, humanMs: 0, costUsd: 0, outcomes: {}, runMs: 0, finished: 0 };
      machines.set(l.machineId, m);
    }
    const failed = l.status === 'failed' || (l.status === 'open' && !!l.error);
    m.runs++; totals.runs++;
    if (l.status === 'done') m.completed++;
    if (failed) { m.failed++; totals.failed++; }
    if (l.finishedAt) { m.runMs += ms(l.startedAt, l.finishedAt); m.finished++; }
    const cost = price(l.executionId);
    m.costUsd += cost;
    tally(l.startedAt, { runs: 1, failed: failed ? 1 : 0, costUsd: cost });
  }

  for (const r of input.schedulerRuns ?? []) {
    if (r.outcome === 'skipped' || r.outcome === 'missed') continue;
    let m = machines.get(r.machineId);
    if (!m) {
      const spec = onFloor.get(r.machineId);
      m = { machineId: r.machineId, name: spec?.name || 'Scheduler', executor: 'agent', onFloor: !!spec, runs: 0, completed: 0, failed: 0, questions: 0, avgRunMs: null, avgHumanMs: null, humanWaits: 0, humanMs: 0, costUsd: 0, outcomes: {}, runMs: 0, finished: 0 };
      machines.set(r.machineId, m);
    }
    m.runs++; totals.runs++;
    if (r.outcome === 'ticket' || r.outcome === 'nothing') m.completed++;
    if (r.outcome === 'failed') { m.failed++; totals.failed++; }
    if (r.outcome !== 'running') m.outcomes[r.outcome] = (m.outcomes[r.outcome] ?? 0) + 1;
    if (r.finishedAt) { m.runMs += ms(r.startedAt, r.finishedAt); m.finished++; }
    const cost = r.executionId ? price(r.executionId) : 0;
    m.costUsd += cost;
    tally(r.startedAt, { runs: 1, failed: r.outcome === 'failed' ? 1 : 0, costUsd: cost });
  }

  const out: MachineStats[] = [];
  for (const { runMs, finished, ...m } of machines.values()) {
    m.avgRunMs = finished ? Math.round(runMs / finished) : null;
    m.avgHumanMs = m.humanWaits ? Math.round(m.humanMs / m.humanWaits) : null;
    m.costUsd = Math.round(m.costUsd * 10_000) / 10_000;
    totals.costUsd += m.costUsd; totals.humanMs += m.humanMs;
    out.push(m);
  }
  totals.costUsd = Math.round(totals.costUsd * 10_000) / 10_000;
  totals.avgLeadMs = totals.shipped ? Math.round(leadMs / totals.shipped) : null;
  out.sort((a, b) => b.costUsd - a.costUsd || b.runs - a.runs);
  return { since, until, days, machines: out, totals, exits };
}

const DAY_MS = 86_400_000;
const time = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : NaN);

/**
 * The stats of the last `days` days, with the totals of the `days` days before them (`previous`), from the rows read
 * since `now - 2·days`, and with `bucket`, the current period's series (see `computeSeries`). Each period keeps the rule the store reads by: a run counts if it started or finished in the
 * period (one that runs across the boundary counts in both), a Scheduler's run if it started there, an item if it was
 * archived there. The current period is exactly what `computeStats` gives over `[now - days, now]` alone.
 */
export function computeStatsWithPrevious(input: { runs: FactoryRunRow[]; executions: ExecutionCost[]; layout: FactoryLayout; now: number; days: number; exitItems?: { machineId: string | null; archivedAt: string | null }[]; schedulerRuns?: SchedulerRunRow[]; lots?: FactoryLotRow[]; /** How to cut the series; without it, no series. */ bucket?: StatsBucket }): FactoryStats {
  const { runs, executions, layout, now, days, bucket } = input;
  const sinceMs = now - days * DAY_MS, beforeMs = now - 2 * days * DAY_MS;
  const since = new Date(sinceMs).toISOString(), until = new Date(now).toISOString(), before = new Date(beforeMs).toISOString();
  /* the current period has no end (as the store reads it); the previous one ends where the current one starts */
  const inCurrent = (iso: string | null | undefined) => time(iso) >= sinceMs;
  const inPrevious = (iso: string | null | undefined) => { const t = time(iso); return t >= beforeMs && t < sinceMs; };
  const window = (inside: (iso: string | null | undefined) => boolean) => ({
    runs: runs.filter((r) => inside(r.startedAt) || inside(r.finishedAt)),
    exitItems: (input.exitItems ?? []).filter((i) => inside(i.archivedAt)),
    schedulerRuns: (input.schedulerRuns ?? []).filter((r) => inside(r.startedAt)),
    lots: (input.lots ?? []).filter((l) => inside(l.startedAt)),
  });
  const tallied = bucket ? tallyInto(since, until, bucket) : null;
  const current = computeStats({ ...window(inCurrent), executions, layout, since, until, days, ...(tallied ? { tally: tallied.tally } : {}) });
  const previous = computeStats({ ...window(inPrevious), executions, layout, since: before, until: since, days });
  return { ...current, previous: previous.totals, ...(bucket && tallied ? { bucket, series: tallied.series() } : {}) };
}

/** The period the stats are read over: whole days, 1 to 90, 7 when it cannot be read. */
export const statsSpan = (days: number): number => Math.max(1, Math.min(90, Math.floor(days) || 7));

/** How a period of `days` days is cut when the caller does not say: by the hour up to 2 days, by the day up to 60, by the week beyond. */
export function defaultBucket(days: number): StatsBucket {
  return days <= 2 ? 'hour' : days <= 60 ? 'day' : 'week';
}

/** The start of the bucket `ms` falls in, UTC-aligned: the hour, midnight, or Monday 00:00 (ISO week). */
export function bucketStart(ms: number, bucket: StatsBucket): number {
  if (bucket === 'hour') return Math.floor(ms / 3_600_000) * 3_600_000;
  const day = Math.floor(ms / DAY_MS) * DAY_MS;
  if (bucket === 'day') return day;
  return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;
}

const BUCKET_MS: Record<StatsBucket, number> = { hour: 3_600_000, day: DAY_MS, week: 7 * DAY_MS };

/**
 * The buckets of `[since, until]`, each empty: from the one `since` falls in to the one `until` falls in, and a
 * `tally` that adds to the bucket of the time it is given (before `since`: the first; after `until`: the last).
 */
function tallyInto(since: string, until: string, bucket: StatsBucket): { tally: (at: string, add: Tally) => void; series: () => SeriesPoint[] } {
  const first = bucketStart(time(since), bucket), last = bucketStart(time(until), bucket), step = BUCKET_MS[bucket];
  const rows: (Omit<SeriesPoint, 'avgLeadMs'> & { leadMs: number })[] = [];
  for (let t = first; t <= last; t += step) rows.push({ t: new Date(t).toISOString(), shipped: 0, runs: 0, failed: 0, costUsd: 0, humanMs: 0, leadMs: 0 });
  const tally = (at: string, add: Tally) => {
    const ms = time(at);
    const i = Number.isNaN(ms) ? 0 : Math.max(0, Math.min(rows.length - 1, Math.round((bucketStart(ms, bucket) - first) / step)));
    const row = rows[i];
    if (!row) return;
    row.runs += add.runs ?? 0; row.failed += add.failed ?? 0; row.costUsd += add.costUsd ?? 0;
    row.humanMs += add.humanMs ?? 0; row.shipped += add.shipped ?? 0; row.leadMs += add.leadMs ?? 0;
  };
  const series = () => rows.map(({ leadMs, ...r }) => ({ ...r, costUsd: Math.round(r.costUsd * 10_000) / 10_000, avgLeadMs: r.shipped ? Math.round(leadMs / r.shipped) : null }));
  return { tally, series };
}

/**
 * The period's totals bucket by bucket, from the same rows and by the same rules as `computeStats` (it is what
 * tallies them): each run counts whole in the bucket it started in (one that started before `since` in the first), its
 * cost and the human wait it caused with it; a shipment in the bucket it reached its exit. So the buckets add up to
 * the totals: `shipped`, `runs` and `failed` exactly, `costUsd` and `humanMs` to the rounding.
 */
export function computeSeries(input: { runs: FactoryRunRow[]; executions: ExecutionCost[]; layout: FactoryLayout; exitItems?: { machineId: string | null }[]; schedulerRuns?: SchedulerRunRow[]; lots?: FactoryLotRow[]; since: string; until: string; bucket: StatsBucket }): SeriesPoint[] {
  const { since, until, bucket } = input;
  const tallied = tallyInto(since, until, bucket);
  computeStats({ ...input, days: 0, tally: tallied.tally });
  return tallied.series();
}
