import type { JsonSchema } from '@fleex/shared';
import type { FactoryLotRow, LotTrigger, Weekday, ZoneBatch, ZoneSlot, ZoneSpec } from './types.js';
import { knownTimeZone, slotError } from './zoneHours.js';
import { dateTimeFormat } from '../domain/services/date-time-format.js';

/**
 * A zone that lets its tickets out together (`release: 'batch'`): a lot.
 *
 * A lot forms when enough tickets wait (`size`), or at a slot of the zone for what was already waiting
 * then. At that instant the engine writes down which tickets it is made of, and that list never changes: a ticket
 * that comes into the zone afterwards belongs to the next lot, and no second lot forms while one is open.
 *
 * With an action (`onRelease`), a persona runs once on the lot before it leaves. It is given the tickets by the Factory, in
 * its brief: it never lists the zone itself, which could hold more by the time it looks. What it answers is written
 * in the thread of each ticket of the lot, then those tickets, and only those, are let out. A run that fails keeps
 * the lot shut: it is tried again (3 times in all), then waits for a human, who runs it again or lets the lot out as
 * it is. A server that restarts takes the lot up again with the same tickets.
 *
 * A zone that lets out one ticket at a time (any other release) runs its action on each ticket instead, as it lets it
 * out (`releaseBrief`): a row of trigger `release`, with that ticket alone, under the same tries. Several may be open.
 */

export const LOT_MAX_ATTEMPTS = 3;
/** How long a lot waits before its run is tried again, by how many times it failed. */
export const LOT_RETRY_MS = [0, 30_000, 120_000];
export const LOT_RUN_TIMEOUT_MS = 15 * 60_000;
export const LOT_SIZE_MAX = 200;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const WEEKDAYS: readonly Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Keep the slots that can be used: an `at` needs HH:MM, an `every` a whole number of hours from 1 to 12, a `cron` some text. */
function normaliseSlots(raw: unknown): ZoneSlot[] {
  const out: ZoneSlot[] = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    if (!s || typeof s !== 'object') continue;
    const r = s as Record<string, unknown>;
    if (r['kind'] === 'at' && typeof r['time'] === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r['time'].trim())) {
      const days = [...new Set((Array.isArray(r['days']) ? r['days'] : []).filter((d): d is Weekday => WEEKDAYS.includes(d as Weekday)))];
      out.push({ kind: 'at', time: r['time'].trim(), ...(days.length ? { days } : {}) });
    } else if (r['kind'] === 'every' && Number.isInteger(r['hours']) && (r['hours'] as number) >= 1 && (r['hours'] as number) <= 12) out.push({ kind: 'every', hours: r['hours'] as number });
    else if (r['kind'] === 'cron' && str(r['cron'], 120)) out.push({ kind: 'cron', cron: str(r['cron'], 120) });
  }
  return out;
}

/** An agent as the zone keeps it: kept as soon as it is an object, even half written (the gap says what it lacks). */
export function normaliseOnRelease(raw: unknown): ZoneSpec['onRelease'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const persona = str(r['persona'], 120), model = str(r['model'], 120), prompt = typeof r['prompt'] === 'string' ? r['prompt'].slice(0, 60_000) : '';
  return { persona, prompt, ...(model ? { model } : {}) };
}

/** Opening hours: seven strings of 24 `0`/`1`; none when malformed or when every hour is open. */
export function normaliseHours(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 7 || !raw.every((d) => typeof d === 'string' && /^[01]{24}$/.test(d))) return undefined;
  return raw.every((d) => !d.includes('0')) ? undefined : [...raw];
}

/**
 * Keep what can be used of a zone's lot settings. The old shape (a `schedule`, a `timezone` and a `run` inside the lot
 * settings) is read as the new one: the schedule becomes a slot, and the time zone and the run, which now belong to
 * the zone, are given back apart as `legacy`.
 */
export function normaliseBatch(raw: unknown): { batch: ZoneBatch; legacy: { timezone?: string; run?: ZoneSpec['onRelease'] } } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, batch: ZoneBatch = {}, legacy: { timezone?: string; run?: ZoneSpec['onRelease'] } = {};
  const size = Math.floor(Number(r['size']));
  if (Number.isFinite(size) && size >= 1) batch.size = Math.min(LOT_SIZE_MAX, size);
  let slots = normaliseSlots(r['slots']);
  const sc = r['schedule'] as { mode?: unknown; time?: unknown; cron?: unknown } | undefined;
  if (!slots.length && sc && typeof sc === 'object') slots = normaliseSlots([sc.mode === 'cron' ? { kind: 'cron', cron: sc.cron } : sc.mode === 'daily' ? { kind: 'at', time: sc.time } : null]);
  if (slots.length) batch.slots = slots;
  const tz = str(r['timezone'], 120);
  if (tz) legacy.timezone = tz;
  const run = normaliseOnRelease(r['run']);
  if (run && (run.persona || run.prompt.trim())) legacy.run = run;
  return { batch, legacy };
}

/** What a zone lacks to do what it is set to do, in a few words; null when it is set up. */
export function zoneGap(spec: Pick<ZoneSpec, 'release' | 'batch' | 'timezone' | 'onRelease'> & Partial<Pick<ZoneSpec, 'hours'>>): string | null {
  /* a grid read in a time zone the runtime does not know is read as always open (`isOpen`): say so */
  if (spec.hours?.length && spec.timezone && !knownTimeZone(spec.timezone)) return `unknown time zone ${spec.timezone}`;
  /* a batch zone with no threshold and no slot forms its lots by hand only: a setting of its own, not a gap */
  if (spec.release === 'batch') for (const slot of spec.batch?.slots ?? []) { const err = slotError(slot, spec.timezone); if (err) return err; }
  if (spec.onRelease && !spec.onRelease.persona) return 'no persona for its action';
  if (spec.onRelease && !spec.onRelease.prompt.trim()) return 'no prompt for its action';
  return null;
}

/**
 * Which tickets make a lot now, or null when none is due. `waiting` is what stands in the zone and was not let out,
 * oldest first. Nothing forms while the zone is closed (`open` false): a lot forms in open hours only. By size: once
 * that many wait, a lot takes every ticket that waits (not only the first `size`). By slot: all that were already
 * waiting at the latest slot that fell in open hours (`lastGreen`); what came after it is for the next one. A slot
 * missed while the server was down or the zone closed is caught up, since what waited then still waits.
 */
export function dueLot(batch: ZoneBatch | undefined, waiting: readonly { ticketId: string; since: string }[], open: boolean, lastGreen: number | null): { trigger: LotTrigger; ticketIds: string[]; dueAt: string | null } | null {
  if (!batch || !open || !waiting.length) return null;
  if (lastGreen !== null && batch.slots?.length) {
    const ids = waiting.filter((t) => Date.parse(t.since) < lastGreen).map((t) => t.ticketId);
    if (ids.length) return { trigger: 'schedule', ticketIds: ids, dueAt: new Date(lastGreen).toISOString() };
  }
  if (batch.size && waiting.length >= batch.size) return { trigger: 'size', ticketIds: waiting.map((t) => t.ticketId), dueAt: null };
  return null;
}

/** The run of a lot answers in its comment; the schema only asks it to say it is done. */
export const LOT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { done: { type: 'boolean', description: 'True once you have done what was asked on the whole lot.' } },
};

/** A ticket of a lot, as its run is told of it. */
export interface LotMember { displayId: number; title: string; description: string; type: string; priority: string; status: string; tags: string[]; repos: string[] }

/**
 * What a zone's run writes in the thread of the tickets it ran on. A ticket run alone, or a lot of one, gets the
 * whole answer; each ticket of a bigger lot only a note: the answer, the same for all, is read once, with the lot.
 */
export function lotComment(o: { zone: string; persona: string; members: readonly number[]; reply: string; lot: boolean }): string {
  const n = o.members.length, list = o.members.map((d) => `#${d}`).join(', ');
  const heading = o.lot ? `**${o.zone}: lot of ${n} ticket${n > 1 ? 's' : ''}** (${list})` : `**${o.zone}: ticket ${list}**`;
  if (n <= 1) return `${heading}\n\n${o.reply}`;
  return `${heading}\n\nWorked on by ${o.persona}, together with the other tickets of this lot. Its answer is kept with the lot: open the zone "${o.zone}" on the factory floor, tab Activity.`;
}

/** The brief of a lot's run: which lot, and its tickets in full. The agent is told not to look for others. */
export function lotBrief(zone: Pick<ZoneSpec, 'name'>, lot: Pick<FactoryLotRow, 'trigger' | 'createdAt' | 'attempts'>, members: readonly LotMember[], timezone = 'UTC'): string {
  const name = zone.name || 'Zone';
  const when = dateTimeFormat('en-GB', { timeZone: timezone, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(lot.createdAt));
  const why = lot.trigger === 'size' ? 'enough tickets were waiting' : lot.trigger === 'schedule' ? 'its schedule came' : 'someone asked for it';
  const clip = (s: string) => (s.length > 6000 ? `${s.slice(0, 6000)}\n[…cut]` : s);
  return [
    `You are the agent of the Factory zone "${name}", which lets its tickets out together, as a lot. This lot was formed on ${when} (${timezone}) because ${why}.`,
    '',
    `The lot is made of exactly these ${members.length} ticket${members.length > 1 ? 's' : ''}. The list is closed:`,
    '- Work on these tickets only. Do not list the zone, the floor or the board to find others: what arrived since belongs to the next lot.',
    `- What you answer is kept with the lot, in the zone's history${members.length > 1 ? ', and each ticket gets a note pointing to it' : ', and written in its thread'}; then they leave the zone together.`,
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

/**
 * The brief of the run a zone makes on one ticket as it lets it out (any release but `batch`): this ticket in full,
 * and nothing else. What it answers is written in the ticket's thread, then the ticket may leave.
 */
export function releaseBrief(zone: Pick<ZoneSpec, 'name'>, member: LotMember, timezone = 'UTC', at: string | number = Date.now()): string {
  const name = zone.name || 'Zone';
  const when = dateTimeFormat('en-GB', { timeZone: timezone, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at));
  const description = member.description.trim();
  return [
    `You are the agent of the Factory zone "${name}". This ticket is being let out of the zone: it was let out on ${when} (${timezone}), and it leaves once you are done.`,
    '',
    '- Work on this ticket only. Do not list the zone, the floor or the board to find others: each ticket the zone lets out has a run of its own.',
    '- What you answer is written in its thread, then it leaves the zone.',
    '',
    `## Ticket #${member.displayId} — ${member.title}`,
    [member.type && `type: ${member.type}`, member.priority && `priority: ${member.priority}`, `status: ${member.status}`, member.tags.length && `tags: ${member.tags.join(', ')}`, member.repos.length && `repositories: ${member.repos.join(', ')}`].filter(Boolean).join(' · '),
    '',
    (description.length > 6000 ? `${description.slice(0, 6000)}\n[…cut]` : description) || '(no description)',
  ].join('\n');
}
