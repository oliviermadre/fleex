import { TICKET_PRIORITIES, TICKET_TYPES } from '@fleex/shared';
import type { JsonSchema } from '@fleex/shared';
import type { SplitSettings, StationSpec } from './types.js';

/**
 * A splitter: a station that makes several tickets of one. Its agent reads the ticket and proposes; the Factory does
 * the rest, so nothing is created that the floor does not know of:
 *
 * - `pass`: the ticket is small enough, it goes on as it came;
 * - `split`: the ticket is cancelled and replaced by the tickets proposed;
 * - `promoted`: the same, and the tickets are gathered in an epic made of what the ticket said (an epic's description
 *   is given to every run of its tickets).
 *
 * Every ticket created carries the tag `from:<n>` and, at the top of its thread, which ticket it was made from; the
 * ticket it was made from is told which ones replaced it, then cancelled, and leaves the floor. The tickets are born in
 * the splitter, done: its arms send them on, as they do of anything a station concluded.
 *
 * Nothing orders the tickets or holds one back for another: they must each stand alone. A zone released by hand
 * behind the splitter is where a human puts them in order when they do not.
 */

export const SPLIT_OUTCOMES = ['promoted', 'split', 'pass'] as const;
export type SplitOutcome = (typeof SPLIT_OUTCOMES)[number];
export const SPLIT_MAX_DEFAULT = 8, SPLIT_MAX_LIMIT = 20;
/** The tag a ticket born of a split carries: `from:<number of the ticket it was made from>`. */
export const FROM_TAG = 'from:';
export const fromTag = (displayId: number): string => `${FROM_TAG}${displayId}`;
export const bornOfSplit = (tags: readonly string[]): boolean => tags.some((t) => /^from:\d+$/.test(t));

export function normaliseSplit(raw: unknown): SplitSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const max = Math.floor(Number(r['max']));
  return {
    max: Number.isFinite(max) ? Math.max(2, Math.min(SPLIT_MAX_LIMIT, max)) : SPLIT_MAX_DEFAULT,
    epic: r['epic'] === 'always' || r['epic'] === 'never' ? r['epic'] : 'auto',
    ...(r['resplit'] === true ? { resplit: true } : {}),
  };
}

/** What the agent answers with: a decision, and what it takes to carry it out. */
export const SPLIT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['epic', 'split', 'pass'], description: '`pass`: the ticket stays as it is. `split`: it is replaced by the tickets you give. `epic`: the same, and they are gathered in an epic.' },
    reason: { type: 'string', description: 'Why, in a sentence or two. Written in the thread of the ticket.' },
    epic: {
      type: 'object', description: 'For `epic` only.',
      properties: {
        name: { type: 'string', description: 'A short name.' },
        description: { type: 'string', description: 'What the whole is for and what every ticket of it must know: it is given to each agent that works on one of them.' },
        emoji: { type: 'string', description: 'One emoji.' },
      },
    },
    tickets: {
      type: 'array', description: 'For `epic` and `split`: the tickets that replace this one.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string', description: 'All it takes to do this ticket alone: it is read without the others.' },
          type: { type: 'string', enum: [...TICKET_TYPES], description: 'Optional: the ticket it replaces gives its own when you say nothing.' },
          priority: { type: 'string', enum: [...TICKET_PRIORITIES], description: 'Optional, as for the type.' },
        },
      },
    },
  },
  required: ['decision', 'reason'],
};

/** What the splitter's agent is told after the station's own prompt. */
export function splitInstructions(settings: SplitSettings, origin: { displayId: number }): string {
  const max = settings.max ?? SPLIT_MAX_DEFAULT, epic = settings.epic ?? 'auto';
  return [
    `You are the agent of a Factory splitter. You decide whether ticket #${origin.displayId} should be worked as it is, or replaced by several smaller tickets.`,
    '',
    'How to answer:',
    '- `pass`: the ticket can be done and shipped in one go. Give no ticket.',
    `- \`split\`: give the tickets that replace it, ${max} at most, at least 2.${epic === 'always' ? ' Here they are always gathered in an epic: answer `epic`.' : ''}`,
    epic === 'never'
      ? '- This splitter makes no epic: never answer `epic`.'
      : '- `epic`: as `split`, when the tickets serve one goal worth following as a whole. Give the epic a name and a description: the description is handed to every agent that later works on one of its tickets, so write there what they all must know (the goal, the constraints, the decisions already taken).',
    '',
    'Rules for the tickets:',
    '- Each must be independent: doable, testable and shippable alone, in any order, from the main branch. If two pieces cannot be, they are one ticket.',
    '- Each description must stand alone: it is read without this ticket and without the others.',
    '- Together they cover the whole of this ticket, and nothing else.',
    '- Do not create tickets or epics yourself (no CLI, no MCP tool): the Factory creates what you give, cancels this ticket and says in each where it comes from.',
  ].join('\n');
}

export interface PlannedTicket { title: string; description: string; type: string | null; priority: string | null }
export type SplitPlan =
  | { kind: 'pass'; reason: string }
  | { kind: 'split'; reason: string; tickets: PlannedTicket[] }
  | { kind: 'epic'; reason: string; tickets: PlannedTicket[]; epic: { name: string; description: string; emoji: string | null } }
  | { kind: 'invalid'; reason: string };

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * Read the agent's answer as a plan, whole or not at all: a plan that cannot be carried out entirely is refused before
 * anything is created. `origin` is what an epic falls back on when the station makes one of every split.
 */
export function readPlan(fields: Record<string, unknown>, settings: SplitSettings, origin: { title: string; description: string }): SplitPlan {
  const decision = text(fields['decision']), reason = text(fields['reason']).slice(0, 2000);
  if (decision === 'pass') return { kind: 'pass', reason };
  if (decision !== 'split' && decision !== 'epic') return { kind: 'invalid', reason: 'no decision (epic, split or pass)' };
  const max = settings.max ?? SPLIT_MAX_DEFAULT, raw = Array.isArray(fields['tickets']) ? fields['tickets'] : [];
  if (raw.length < 2) return { kind: 'invalid', reason: 'a split needs at least 2 tickets' };
  if (raw.length > max) return { kind: 'invalid', reason: `${raw.length} tickets proposed, this splitter creates ${max} at most` };
  const tickets: PlannedTicket[] = [], seen = new Set<string>();
  for (const [i, r] of raw.entries()) {
    const t = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const title = text(t['title']).replace(/\s+/g, ' '), description = text(t['description']);
    if (!title) return { kind: 'invalid', reason: `ticket ${i + 1} has no title` };
    if (title.length > 200) return { kind: 'invalid', reason: `the title of ticket ${i + 1} is longer than 200 characters` };
    if (!description) return { kind: 'invalid', reason: `ticket ${i + 1} ("${title}") has no description` };
    if (seen.has(title.toLowerCase())) return { kind: 'invalid', reason: `two tickets are named "${title}"` };
    seen.add(title.toLowerCase());
    const type = text(t['type']).toLowerCase(), priority = text(t['priority']).toLowerCase();
    tickets.push({
      title, description,
      type: (TICKET_TYPES as readonly string[]).includes(type) ? type : null,
      priority: (TICKET_PRIORITIES as readonly string[]).includes(priority) ? priority : null,
    });
  }
  const mode = settings.epic ?? 'auto';
  if (mode === 'never' || (mode === 'auto' && decision === 'split')) return { kind: 'split', reason, tickets };
  const e = (fields['epic'] && typeof fields['epic'] === 'object' ? fields['epic'] : {}) as Record<string, unknown>;
  const name = (text(e['name']).replace(/\s+/g, ' ') || (mode === 'always' ? origin.title : '')).slice(0, 120);
  if (!name) return { kind: 'invalid', reason: 'the epic has no name' };
  const emoji = text(e['emoji']);
  return { kind: 'epic', reason, tickets, epic: { name, description: text(e['description']) || origin.description, emoji: emoji && emoji.length <= 8 ? emoji : null } };
}

/** The ticket a splitter works on, as it needs it. */
export interface SplitOrigin {
  id: string; displayId: number; boardId: string; title: string; description: string;
  type: string; priority: string; tags: string[]; repos: string[];
}

/** What it takes to carry a plan out. Each call is one write of plain Fleex; `apply` puts them in order and undoes them. */
export interface SplitWrites {
  /** The tickets of the board that already carry this tag (not archived): what an earlier split of the same ticket left. */
  ticketsTagged(boardId: string, tag: string): Promise<{ id: string; displayId: number }[]>;
  createEpic(input: { boardId: string; name: string; description: string; emoji: string | null }): Promise<{ id: string; name: string }>;
  removeEpic(id: string): Promise<void>;
  createTicket(input: { boardId: string; title: string; description: string; type: string; priority: string; tags: string[]; repos: string[]; author: string }): Promise<{ id: string; displayId: number }>;
  removeTicket(id: string): Promise<void>;
  addToEpic(ticketId: string, epicId: string): Promise<void>;
  comment(ticketId: string, author: string, body: string): Promise<void>;
  cancel(ticketId: string): Promise<void>;
}

export interface SplitResult { outcome: SplitOutcome; born: string[]; epicId: string | null }

/**
 * Carry a plan out. Everything is created first, the ticket it replaces is cancelled last: if anything fails on the
 * way, what was created is removed and the ticket stays as it was, so a run that failed can simply be run again.
 */
export async function applySplit(w: SplitWrites, station: Pick<StationSpec, 'name'>, origin: SplitOrigin, plan: Exclude<SplitPlan, { kind: 'invalid' }>): Promise<SplitResult> {
  const name = station.name || 'Splitter', author = `Factory → ${name}`;
  if (plan.kind === 'pass') return { outcome: 'pass', born: [], epicId: null };
  const tag = fromTag(origin.displayId);
  const left = await w.ticketsTagged(origin.boardId, tag);
  if (left.length) throw new Error(`Ticket #${origin.displayId} was already split: ${left.map((t) => `#${t.displayId}`).join(', ')} carr${left.length > 1 ? 'y' : 'ies'} the tag ${tag}. Remove ${left.length > 1 ? 'them' : 'it'} (or the tag) before splitting it again.`);

  const source = `Ticket #${origin.displayId} — ${origin.title}`;
  let epic: { id: string; name: string } | null = null;
  const born: { id: string; displayId: number; title: string }[] = [];
  try {
    if (plan.kind === 'epic') {
      epic = await w.createEpic({
        boardId: origin.boardId, name: plan.epic.name, emoji: plan.epic.emoji,
        description: `${plan.epic.description}\n\n---\nSource: ${source} (split by ${name}).`,
      });
    }
    /* what the ticket carried goes to each: its repositories (they start from the main branch), its tags, its type and priority unless the plan says otherwise */
    const tags = [...new Set([...origin.tags.filter((t) => !t.startsWith(FROM_TAG)), tag])];
    for (const t of plan.tickets) {
      const created = await w.createTicket({
        boardId: origin.boardId, title: t.title, description: t.description,
        type: t.type ?? origin.type, priority: t.priority ?? origin.priority, tags, repos: origin.repos, author,
      });
      born.push({ ...created, title: t.title });
      if (epic) await w.addToEpic(created.id, epic.id);
    }
    const siblings = (but: string) => born.filter((b) => b.id !== but).map((b) => `#${b.displayId}`).join(', ');
    for (const b of born) {
      await w.comment(b.id, author, [
        `**Generated by ${name} from ticket #${origin.displayId}**`,
        '',
        epic ? `${source} was split into ${born.length} tickets and is the source of the epic **${epic.name}**.` : `${source} was split into ${born.length} tickets.`,
        `The others: ${siblings(b.id)}. This one stands alone: it does not wait for them.`,
      ].join('\n'));
    }
  } catch (err) {
    /* undo what was created, newest first; what cannot be undone is said, the tag finds it */
    const stuck: string[] = [];
    for (const b of born.reverse()) await w.removeTicket(b.id).catch(() => { stuck.push(`#${b.displayId}`); });
    if (epic) await w.removeEpic(epic.id).catch(() => { stuck.push(`the epic "${epic!.name}"`); });
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(`The split could not be carried out: ${why}${stuck.length ? `. Could not remove ${stuck.join(', ')}` : ''}`);
  }
  /* from here the split stands: the ticket is told, then cancelled. A failure now leaves it to a human, with what was created named */
  const list = born.map((b) => `- #${b.displayId} ${b.title}`).join('\n');
  await w.comment(origin.id, author, [
    epic ? `**${name}: promoted to the epic ${epic.name}**` : `**${name}: split into ${born.length} tickets**`,
    '',
    ...(plan.reason ? [plan.reason, ''] : []),
    list,
    '',
    'This ticket is cancelled: the work goes on in those.',
  ].join('\n'));
  await w.cancel(origin.id);
  return { outcome: epic ? 'promoted' : 'split', born: born.map((b) => b.id), epicId: epic?.id ?? null };
}
