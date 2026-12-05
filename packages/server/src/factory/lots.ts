import type { JsonSchema } from '@fleex/shared';
import type { FactoryLotRow, LotTrigger, SchedulerSchedule, ZoneBatch, ZoneSpec } from './types.js';
import { CronExpressionParser } from 'cron-parser';
import type { RoutineTrigger } from '@fleex/shared';
import { assertTriggerValid, nextRunTimes } from '../domain/services/routine-schedule.js';

/**
 * A zone that lets its tickets out together (`release: 'batch'`): a lot.
 *
 * A lot forms when enough tickets wait (`size`), or at a slot of the zone's schedule for what was already waiting
 * then. At that instant the engine writes down which tickets it is made of, and that list never changes: a ticket
 * that comes into the zone afterwards belongs to the next lot, and no second lot forms while one is open.
 *
 * With an action (`run`), a persona runs once on the lot before it leaves. It is given the tickets by the Factory, in
 * its brief: it never lists the zone itself, which could hold more by the time it looks. What it answers is written
 * in the thread of each ticket of the lot, then those tickets, and only those, are let out. A run that fails keeps
 * the lot shut: it is tried again (3 times in all), then waits for a human, who runs it again or lets the lot out as
 * it is. A server that restarts takes the lot up again with the same tickets.
 */

export const LOT_MAX_ATTEMPTS = 3;
/** How long a lot waits before its run is tried again, by how many times it failed. */
export const LOT_RETRY_MS = [0, 30_000, 120_000];
export const LOT_RUN_TIMEOUT_MS = 15 * 60_000;
export const LOT_SIZE_MAX = 200;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Keep what can be used of a zone's lot settings; a schedule or an action half written is kept, and said as a gap. */
export function normaliseBatch(raw: unknown): ZoneBatch {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, out: ZoneBatch = {};
  const size = Math.floor(Number(r['size']));
  if (Number.isFinite(size) && size >= 1) out.size = Math.min(LOT_SIZE_MAX, size);
  const sc = r['schedule'] as { mode?: unknown; time?: unknown; cron?: unknown } | undefined;
  if (sc?.mode === 'cron' && typeof sc.cron === 'string' && sc.cron.trim()) out.schedule = { mode: 'cron', cron: sc.cron.trim().slice(0, 120) };
  else if (sc?.mode === 'daily' && typeof sc.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(sc.time.trim())) out.schedule = { mode: 'daily', time: sc.time.trim() };
  const tz = str(r['timezone'], 120);
  if (tz) out.timezone = tz; else if (out.schedule) out.timezone = 'UTC';
  const run = r['run'] as Record<string, unknown> | undefined;
  if (run && typeof run === 'object') {
    const persona = str(run['persona'], 120), model = str(run['model'], 120), prompt = typeof run['prompt'] === 'string' ? run['prompt'].slice(0, 60_000) : '';
    if (persona || prompt.trim()) out.run = { persona, prompt, ...(model ? { model } : {}) };
  }
  return out;
}

/** What a batch zone lacks to form lots, in a few words; null when it is set up. */
export function batchGap(batch: ZoneBatch | undefined): string | null {
  if (!batch?.size && !batch?.schedule) return 'no threshold and no schedule';
  if (batch.schedule) { const err = batchScheduleError(batch.schedule, batch.timezone); if (err) return err; }
  if (batch.run && !batch.run.persona) return 'no persona for its action';
  if (batch.run && !batch.run.prompt.trim()) return 'no prompt for its action';
  return null;
}

/** A zone's schedule as a routine trigger (as a Scheduler's is read), or null when it has none. */
function triggerOf(schedule: SchedulerSchedule | undefined, timezone: string | undefined): RoutineTrigger | null {
  if (!schedule || !timezone) return null;
  if (schedule.mode === 'daily') { const [h, m] = schedule.time.split(':').map(Number); return { kind: 'cron', cron: `${m} ${h} * * *`, timezone }; }
  return { kind: 'cron', cron: schedule.cron, timezone };
}
/** Why a schedule cannot be used, in words; null when it can. */
export function batchScheduleError(schedule: SchedulerSchedule | undefined, timezone: string | undefined): string | null {
  const trigger = triggerOf(schedule, timezone);
  if (!trigger) return schedule ? 'no time zone' : 'no schedule';
  try { assertTriggerValid(trigger); return null; } catch (err) { return err instanceof Error ? err.message : String(err); }
}

/** The latest slot of a zone's schedule at or before `now` (ms), and the next one after it; nulls with no usable schedule. */
export function batchSlots(schedule: SchedulerSchedule | undefined, timezone: string | undefined, now: number): { last: number | null; next: number | null } {
  const trigger = triggerOf(schedule, timezone);
  if (!trigger || trigger.kind !== 'cron' || batchScheduleError(schedule, timezone)) return { last: null, next: null };
  try {
    const last = CronExpressionParser.parse(trigger.cron.trim(), { currentDate: new Date(now + 1000), tz: trigger.timezone }).prev().toDate().getTime();
    const next = nextRunTimes(trigger, new Date(now), 1)[0]?.getTime() ?? null;
    return { last, next };
  } catch { return { last: null, next: null }; }
}

/**
 * Which tickets make a lot now, or null when none is due. `waiting` is what stands in the zone and was not let out,
 * oldest first. By size: the oldest `size` of them, once that many wait. By schedule: all that were already waiting at
 * the latest slot (`lastSlot`); what came after it is for the next one. Nothing else is read: a slot missed while the
 * server was down is caught up, since what waited then still waits.
 */
export function dueLot(batch: ZoneBatch | undefined, waiting: readonly { ticketId: string; since: string }[], lastSlot: number | null): { trigger: LotTrigger; ticketIds: string[]; dueAt: string | null } | null {
  if (!batch || !waiting.length) return null;
  if (lastSlot !== null && batch.schedule) {
    const ids = waiting.filter((t) => Date.parse(t.since) < lastSlot).map((t) => t.ticketId);
    if (ids.length) return { trigger: 'schedule', ticketIds: ids, dueAt: new Date(lastSlot).toISOString() };
  }
  if (batch.size && waiting.length >= batch.size) return { trigger: 'size', ticketIds: waiting.slice(0, batch.size).map((t) => t.ticketId), dueAt: null };
  return null;
}

/** The run of a lot answers in its comment; the schema only asks it to say it is done. */
export const LOT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { done: { type: 'boolean', description: 'True once you have done what was asked on the whole lot.' } },
};

/** A ticket of a lot, as its run is told of it. */
export interface LotMember { displayId: number; title: string; description: string; type: string; priority: string; status: string; tags: string[]; repos: string[] }

/** The brief of a lot's run: which lot, and its tickets in full. The agent is told not to look for others. */
export function lotBrief(zone: Pick<ZoneSpec, 'name'>, lot: Pick<FactoryLotRow, 'trigger' | 'createdAt' | 'attempts'>, members: readonly LotMember[], timezone = 'UTC'): string {
  const name = zone.name || 'Zone';
  const when = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(lot.createdAt));
  const why = lot.trigger === 'size' ? 'enough tickets were waiting' : lot.trigger === 'schedule' ? 'its schedule came' : 'someone asked for it';
  const clip = (s: string) => (s.length > 6000 ? `${s.slice(0, 6000)}\n[…cut]` : s);
  return [
    `You are the agent of the Factory zone "${name}", which lets its tickets out together, as a lot. This lot was formed on ${when} (${timezone}) because ${why}.`,
    '',
    `The lot is made of exactly these ${members.length} ticket${members.length > 1 ? 's' : ''}. The list is closed:`,
    '- Work on these tickets only. Do not list the zone, the floor or the board to find others: what arrived since belongs to the next lot.',
    '- What you answer is written in the thread of each of them, then they leave the zone together.',
    '',
    ...members.flatMap((m, i) => [
      `## ${i + 1}. Ticket #${m.displayId} — ${m.title}`,
      [m.type && `type: ${m.type}`, m.priority && `priority: ${m.priority}`, `status: ${m.status}`, m.tags.length && `tags: ${m.tags.join(', ')}`, m.repos.length && `repositories: ${m.repos.join(', ')}`].filter(Boolean).join(' · '),
      '',
      clip(m.description.trim()) || '(no description)',
      '',
    ]),
  ].join('\n');
}
