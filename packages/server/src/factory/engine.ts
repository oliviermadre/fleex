import { resolveArm } from './arm-letters.js';
import { normaliseScript, scriptOutcomes } from './script-runner.js';
import { describeChoice, dispatch, dispatchOutcomes, normaliseFallback, normaliseRules } from './dispatch.js';
import { jevGap, jevName, jevOutcomes, normaliseJev } from './jev.js';
import { NO_JEV_KEY } from './jev-runner.js';
import { applyTag } from './tags.js';
import { applyOps, normaliseOps, type TicketChange } from './set-ops.js';
import { randomUUID } from 'node:crypto';
import { LAYOUT_VERSION, upgradeLayout } from './layout-versions.js';
import { PULLED_SOURCES, SOURCE_FIELDS } from './item-sources.js';
import { htmlToText, looksLikeHtml, type TicketStatus } from '@fleex/shared';
import type { FactoryStorePort, LotStorePort } from './factory-store.port.js';
import { isOpen, lastGreenSlot, lastRedSlot, nextChange, nextGreenSlot } from './zoneHours.js';
import { dueLot, LOT_MAX_ATTEMPTS, LOT_RETRY_MS, normaliseBatch, normaliseHours, normaliseOnRelease, zoneGap } from './lots.js';
import type { StationRunnerPort } from './station-runner.js';
import { normaliseSplit, SPLIT_OUTCOMES } from './split.js';
import { acceptsOutcome, conditionsOf, evaluateAll, evaluateAny, isConditional, needsGithub, needsMergeState, normaliseConditions, normaliseList, QUESTION_OUTCOME, takesQuestions, type Verdict } from './conditions.js';
import {
  AREA_LABELS, DEFAULT_FLOOR_ID, DEFAULT_SETTINGS, DX, DY, GROUP_SLOTS, ITEM_SOURCES, RUNS, SET_ASIDE,
  type AreaLabel, type ArmSpec, type BeltSpec, type ItemFields, type ItemRule, type FactoryFloorRow, type FactoryGroup, type FactoryItemInfo, type FactoryItemRow, type FactoryLayout, type FactoryRunRow, type FactorySettings,
  type FactoryTicketInfo, type FactoryTicketState, type GithubSnapshot, type PrSnapshot, type ArmCondition, type IntakeSpec, type IntakePullRow, type ItemBody, type ItemInput, type ItemReading, type MachineSpec, type SchedulerSpec, type TeleporterSpec, type WebhookSpec, type WebhookState, type GithubIntakeSpec, type GithubIntakeView, GITHUB_EVERY, type StationSpec, type ZoneSpec, type FactoryLotRow, type ZoneLotView, type ZoneHoursView,
} from './types.js';

/** Tiles per second on a belt. */
const BELT_SPEED = 1.2;
/** How many times faster a fast belt carries a ticket. */
export const FAST_BELT = 2;
/** How many times faster a fast arm swings than a plain one. */
export const FAST_ARM = 2;
/** Seconds for an arm to swing one way: slow enough for the half turn to be watched. */
const ARM_SWING = 1.1;
/** How long a ticket rests in a station once it is done there, before an arm may take it: long enough to be seen. */
const STATION_REST_MS = 1000;
/** How long a ticket stays in a teleporter before it is sent on, or taken out: long enough to be seen there. */
const TELEPORT_REST_MS = 800;
/** A toll's arm is shorter than an arm: its swing takes this share of an arm's. */
const TOLL_SWING = 0.6;
const FLUSH_EVERY_MS = 2000;
/* a full re-read of every ticket on the floor, as a safety net: what is changed in Fleex reaches the floor by its events, at once */
const REFRESH_INFO_EVERY_MS = 30_000;
/* how many tickets are re-read at once: on a remote database each read is a round trip */
const REFRESH_CONCURRENCY = 8;
const HOUR_MS = 3_600_000;
/** What an intake's DROPPED counter covers. */
const DROPPED_WINDOW_MS = 24 * HOUR_MS;
/** How long an intake keeps a conversation that moves, unless it says otherwise. */
const DEFAULT_QUIET_SEC = 120;
/** How much of a message's body an item keeps: its text, and its HTML part. */
const BODY_TEXT_MAX = 100_000, BODY_HTML_MAX = 500_000;
/** How often the pull requests of a ticket waiting on them are read again on GitHub; sooner while a merge state is being computed. */
const GITHUB_EVERY_MS = 30_000, GITHUB_MERGE_EVERY_MS = 10_000;
/** A ticket an arm or a toll looked at within this long is still waiting on GitHub. */
const GITHUB_WANTED_MS = 2_000;

interface Machine {
  spec: MachineSpec;
  /** Arms that take from this machine. */
  takers: Machine[];
  src: Machine | null;
  dst: Machine | null;
  /** Belts: the ticket on the tile. Arms: the ticket in the gripper. Bridges: the ticket travelling east-west. Teleporters: the ticket it holds. */
  item: Ticket | null;
  /** Bridges: the ticket travelling north-south. */
  item2: Ticket | null;
  armState: 'rest' | 'carry' | 'back';
  armP: number;
  /** A belt with a gantry: whether what it changed on the ticket it holds is being written, or could not be. */
  gate: 'idle' | 'writing' | 'failed';
  gateRetryAt: number;
}
interface Ticket {
  ticketId: string;
  machineId: string | null;
  s: FactoryTicketState;
  createdAt: string;
  info: FactoryTicketInfo | null;
  /** When its current run started (ISO): told to the page while it runs, for the station's run clock. Not saved: a run does not outlive a restart. */
  runStartedAt?: string;
  /** How its last run ended, and in which station: told to the page while it stays there done or failed. Not saved. */
  lastRun?: FactoryLastRun & { machineId: string };
  /** Which rule of a dispatch station held for it (-1: none, the fallback), and which station: told to the page while it waits there to be taken. Not saved. */
  dispatched?: { machineId: string; rule: number };
  /** Set when this is an item and not a ticket: its row, which is where it is saved. */
  item?: FactoryItemRow;
  /** What GitHub said of its pull requests: read for a ticket waiting before an arm or a toll that looks at them, let go when it moves on. */
  gh?: GithubSnapshot;
  /** When an arm or a toll last looked at its pull requests, whether it wanted their merge state, and when one last had to wait for GitHub. */
  ghWantAt?: number; ghWantMerge?: boolean; ghWaitAt?: number;
  /** When its pull requests were last asked for, answered or not. */
  ghTriedAt?: number;
}
/** What GitHub says of one pull request; the merge state only when it was asked for. */
export interface PrRead { state: PrSnapshot['state']; isDraft: boolean; ciStatus: PrSnapshot['ciStatus']; mergeable?: PrSnapshot['mergeable']; mergeStateStatus?: PrSnapshot['mergeStateStatus'] }

/**
 * What arms and tolls see of an item: the type `src:<its source>` (what the page draws it from), no priority, no board,
 * and its tags with `source:<its source>` added, so that "type is src:slack" or "tag value source is slack" routes it.
 */
export function itemInfo(row: FactoryItemRow): FactoryTicketInfo {
  return {
    id: row.id, displayId: 0, title: row.title, type: `src:${row.source}`, priority: 'none', status: 'todo', tags: [...row.tags.filter((t) => !t.startsWith('source:')), `source:${row.source}`],
    boardId: '', complexity: null, favorite: false, blocked: false,
  };
}
const itemOf = (row: FactoryItemRow): FactoryItemInfo => ({ source: row.source, author: row.author, excerpt: row.excerpt, url: row.url, messages: row.messages, lastActivityAt: row.lastActivityAt, fields: row.fields });

/** Whether a rule holds for an item: on a field every item has, or on one of its source's. */
export function ruleHolds(r: ItemRule, i: { title: string; author: string; excerpt: string; fields: ItemFields }): boolean {
  const raw = r.field === 'author' ? i.author : r.field === 'title' ? i.title : r.field === 'text' ? `${i.title}\n${i.excerpt}` : i.fields[r.field];
  const have = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map((v) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v)).toLowerCase());
  const wanted = r.op === 'contains' ? [r.value.trim().toLowerCase()] : r.value.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (!wanted.length || !wanted[0]) return false;
  /* a yes-or-no field the source did not fill is a no */
  if (!have.length && (wanted[0] === 'no')) have.push('no');
  if (r.op === 'contains') return have.some((h) => h.includes(wanted[0]!));
  const any = have.some((h) => wanted.includes(h));
  return r.op === 'is' ? any : !any;
}
/**
 * Whether an intake lets an item in: not when a drop rule holds; and when it has keep rules, only when one of them
 * holds. Returns the rule that decided, if any.
 */
export function lets(rules: readonly ItemRule[] | undefined, i: Parameters<typeof ruleHolds>[1]): { in: boolean; by: ItemRule | null } {
  /* a rule with no value yet is being written: it decides nothing */
  const all = (rules ?? []).filter((r) => r.value.trim()), drop = all.find((r) => !r.keep && ruleHolds(r, i));
  if (drop) return { in: false, by: drop };
  const keeps = all.filter((r) => r.keep);
  if (!keeps.length) return { in: true, by: null };
  const keep = keeps.find((r) => ruleHolds(r, i));
  return keep ? { in: true, by: keep } : { in: false, by: null };
}
/** What a source sent beyond what every item has, made safe to keep: short keys, short strings, short lists. */
function cleanFields(input: unknown): ItemFields {
  const out: ItemFields = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>).slice(0, 30)) {
    const key = k.trim().slice(0, 40); if (!key) continue;
    if (typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'string' || typeof v === 'number') out[key] = String(v).slice(0, 500);
    else if (Array.isArray(v)) out[key] = v.filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => String(x).slice(0, 200)).slice(0, 50);
  }
  return out;
}

/** An agent execution running on a ticket that no station of the floor started: someone launched it by hand. */
export interface FactoryAgentRun { executionId: string; startedAt: string }
/** The run a zone makes on a ticket it lets out, while it is ahead or failed (`open`: not started, or to start again). */
export interface FactoryReleaseRun { status: 'open' | 'running' | 'failed'; attempts: number; error: string | null }
/** How a station's run ended: how long it took (ms), and what its execution cost (null when not known: a script, a read that failed or was too slow). */
export interface FactoryLastRun { ok: boolean; ms: number; costUsd: number | null }
/** How long the end of a run waits for what its execution cost before the ticket is let out without it. */
export const RUN_COST_WAIT_MS = 500;

export interface FactorySnapshot {
  floor: { id: string; name: string; layout: FactoryLayout; settings: FactorySettings };
  tickets: (FactoryTicketState & { ticketId: string; machineId: string | null; info: FactoryTicketInfo | null; /** When it was handed over to the Factory (ISO). */ handedAt: string; /** Set on an item, which is not a ticket. */ item?: FactoryItemInfo; /** While it runs: when its run started (ISO). `since` is when it came into the station, a wait for a free place included. */ runStartedAt?: string; /** An agent launched by hand runs on it: it waits for no one meanwhile. Not counted in the floor's limits. */ agentRun?: FactoryAgentRun; /** Done or failed in a station: how its run there ended, from the patch where it ended and while it stays there. */ lastRun?: FactoryLastRun; /** Sent on by a dispatch station and still on it: the rule that held (-1: none, the fallback). */ dispatchRule?: number; /** Let out by a zone that runs its agent on each ticket, and not gone yet: where that run stands. */ releaseRun?: FactoryReleaseRun })[];
  /** What each intake dropped over the last 24 hours, by its id. */
  /** Each webhook, by its id: whether it has a key, and the calls it received and refused over the last 24 hours. */
  webhooks?: Record<string, WebhookState>;
  /** Each GitHub Intake, by its id: its last pull, its 24-hour counters, an import in progress (`github-intake.ts`). */
  githubIntakes?: Record<string, GithubIntakeView>;
  intakes?: Record<string, { dropped: number; /** A pulled intake (Gmail): its last pull, and what went wrong with it. */ pulledAt?: string | null; pullError?: string | null }>;
  /** `p` is how far each arm has swung (0 at its source, 1 at its destination) and `state` which way it is going, so the page can carry the motion on between two snapshots. */
  arms: { id: string; p: number; state: 'rest' | 'carry' | 'back'; carrying: string | null }[];
  /** Seconds an arm takes to swing one way. */
  armSwing: number;
  /** Tiles a belt carries a ticket per second, and how many times faster a fast belt does: the page draws tickets moving at that pace between two snapshots. */
  beltSpeed: number;
  fastBelt: number;
  /** Every pace of the floor, the ones above included: what a page needs to carry a motion on between two snapshots, whatever it draws with, and holds no copy of. */
  pace: FloorPace;
  runsLastHour: number;
  running: number;
  /** Where each Scheduler stands (next slot, runs in flight, last outcome, pause), by its id (`scheduler.ts`). */
  schedulers?: Record<string, unknown>;
  /** Where each batch zone stands: its open lot and its next slot, by the zone's id (`lots.ts`). */
  lots?: Record<string, ZoneLotView>;
  /** Whether each zone that has opening hours is open now, and when that changes, by the zone's id. */
  zones?: Record<string, ZoneHoursView>;
  serverTime: string;
  /** Something to tell the human once (the floor was started over for a new layout version), or null. */
  notice: string | null;
  /** GitHub could not be asked the last time it was (and when): the conditions on pull requests do not hold until it answers. */
  github?: { error: string; at: string } | null;
}

/**
 * The paces of the floor. The engine moves tickets and arms by them; the page only carries a motion on between two snapshots
 * by them, so that no way of drawing the floor shows a ticket somewhere, or an arm swinging for a time, the engine does not.
 */
export interface FloorPace {
  /** Tiles a belt carries a ticket per second. */
  beltSpeed: number;
  /** How many times faster a fast belt carries one. */
  fastBelt: number;
  /** Seconds an arm takes to swing one way. */
  armSwing: number;
  /** How many times faster a fast arm swings. */
  fastArm: number;
  /** A toll's arm swings in this share of an arm's time. */
  tollSwing: number;
  /** How long a ticket rests in a station once done, before an arm may take it. */
  stationRestMs: number;
  /** How long a ticket stays in a teleporter before it is sent on or taken out. */
  teleportRestMs: number;
}

export interface FactoryEngineDeps {
  store: FactoryStorePort;
  runner: StationRunnerPort;
  /** Null when the ticket is gone or archived: the Factory lets go of it. */
  loadTicket(ticketId: string): Promise<FactoryTicketInfo | null>;
  setStatus(ticketId: string, status: TicketStatus): Promise<void>;
  /** Write on a ticket what a Set gantry changed. The gantry holds the ticket until this resolves. */
  applyChange?(ticketId: string, change: TicketChange): Promise<void>;
  logger: { warn(msg: string, meta?: Record<string, unknown>): void; info(msg: string, meta?: Record<string, unknown>): void };
  now?: () => number;
  /** Stop the agent execution a run started: a human took the ticket off the station while it ran. */
  cancelExecution?(executionId: string): Promise<unknown>;
  /** Write a gate decision in the ticket's thread, in the human's name. */
  recordDecision?(ticketId: string, gate: string, outcome: string, reason: string): Promise<void>;
  /** A dispatch station sent a ticket to a lane: a line in its thread says where and by which rule. */
  recordDispatch?(ticketId: string, station: string, lane: string, why: string): Promise<void>;
  /** Whether a Jev key is saved (Settings › Connectors). Without one a Jev station holds what it takes and starts nothing. */
  jevReady?(): boolean;
  /** Paces of the floor, for tests that do not want to wait for them. */
  timing?: { armSwing?: number; stationRestMs?: number; teleportRestMs?: number };
  /**
   * Ask an item's source for it again (a mail's whole thread): what a station running on it is told, and what an item
   * kept before its message was kept whole is filled from. Null when its source cannot be asked.
   */
  readItem?(item: FactoryItemRow): Promise<ItemReading | null>;
  /**
   * Read pull requests on GitHub (`org/name#n`, lowercase): each one's state and CI, and the merge state of those in
   * `detail`. A pull request missing from the answer could not be read. Throws when GitHub cannot be asked at all.
   * Without it, a ticket with pull requests never gets an answer: its conditions on them are taken for errors.
   */
  readPrs?(refs: string[], detail: string[]): Promise<Map<string, PrRead>>;
  /** Where a webhook stands, as the snapshot tells the page (`WebhookService.state`). Without it the snapshot has no `webhooks`. */
  webhookState?(machineId: string): WebhookState;
  /** Where a GitHub Intake stands (`GithubIntakeService.view`). Without it the snapshot has no `githubIntakes`. */
  githubView?(machineId: string): GithubIntakeView;
  /** Runs written on another floor now belong to this one: machines came here with their history (`setLayout`). */
  adopted?(machineIds: string[]): void;
  /** The floor this engine runs: the home floor (`default`) when it is not said. */
  floorId?: string;
  /**
   * The agent executions running on a ticket, whoever launched them: an @mention, a skill, a panel, a workflow, a
   * station (`FactoryModule`, from the execution cache). Without it the floor only knows the runs of its stations.
   */
  agentRuns?(ticketId: string): FactoryAgentRun[];
  /** What an agent execution cost (USD), null when not known (`FactoryModule`, from the agent event store). Without it a run's cost is not told. */
  runCost?(executionId: string): Promise<number | null>;
  /** Told each time a run of the floor ends having cost something: a station's, a Scheduler's, a zone's agent's (`FactoryFloor`, for the pages watching the cost). */
  spent?(e: { machineId: string; costUsd: number; at: string }): void;
  /** What a floor that does not exist yet is created with: its name, and the settings it starts from. */
  fresh?: { name: string; settings?: Partial<FactorySettings> };
  /** The other floors of the factory, when it has several (`FactoryModule`). Without it the floor is alone. */
  factory?: FactoryPeers;
  /** Where the lots of batch zones are written (`lots.ts`). Without it they live in memory only (tests). */
  lots?: LotStorePort;
  /**
   * Run a zone's action on a lot: once, on exactly `ticketIds`, which it is given in its brief. On success what it
   * answered is written in each of those tickets' threads before this resolves. Without it a lot with an action fails.
   */
  runLot?(zone: ZoneSpec, lot: FactoryLotRow, ticketIds: string[], onExecutionStarted: (executionId: string) => void): Promise<{ status: 'completed' | 'failed'; executionId: string | null; error: string | null; reply: string | null }>;
}

/** What a layout must not take from the other floors of the factory, and what it may lead to there. */
export interface OtherFloors {
  /** The ids of their machines: an id names one machine in the whole factory. */
  machineIds: ReadonlySet<string>;
  /** The identifiers of their webhooks: an identifier is an address, the same for every floor. */
  webhooks: ReadonlySet<string>;
  /** Their arrivals, floor by floor: where a departure of this floor may lead. */
  arrivals: ReadonlyMap<string, ReadonlySet<string>>;
}

/** What a floor asks of the factory it is one floor of. */
export interface FactoryPeers {
  /** Another floor, running; null when there is none by this id. */
  engine(floorId: string): FactoryEngine | null;
  /** The floor that holds this ticket or item now, or null. */
  holder(ticketId: string): FactoryEngine | null;
  /** The floor that holds the item of this conversation now, or null. */
  itemHolder(source: string, key: string): FactoryEngine | null;
  /** What the floors other than this one already use. */
  others(floorId: string): OtherFloors;
  /** Runs in flight, and runs started this last hour, over every floor: the limits are the factory's, not a floor's. */
  running(): number;
  runsLastHour(): number;
  /** The runs a previous process left `running`, flagged once for every floor. */
  interrupted(nowIso: string): Promise<ReadonlySet<string>>;
}

/**
 * What a station lacks to run anything, in a few words; null when it has it. A station placed and not yet set, or one
 * imported from a floor whose persona this instance does not have: it takes tickets in and starts nothing on them.
 */
export function setupGap(spec: StationSpec): string | null {
  if (spec.exec === 'agent' || spec.exec === 'skill' || spec.exec === 'panel') return spec.ref ? null : `no ${spec.exec === 'agent' ? 'persona' : spec.exec}`;
  if (spec.exec === 'script') return spec.script && (spec.script.lines.some((l) => l.value.trim()) || spec.script.action) ? null : 'nothing to run';
  if (spec.exec === 'dispatch') return spec.rules?.length ? null : 'no rule';
  if (spec.exec === 'jev') return jevGap(spec.jev);
  if (spec.exec === 'split') return spec.ref ? null : 'no persona';
  return null;
}

export class FactoryError extends Error {}

/** The zone a handed-over ticket lands in: it sets no status and keeps tickets until they are moved or released. */
function inboundZone(x: number, y: number): ZoneSpec {
  return { id: randomUUID(), kind: 'zone', x, y, w: 4, h: 6, name: 'Inbound', status: '', release: 'manual', inbound: true };
}
/** A floor as it starts: only Inbound, in the middle of the smallest floor the page shows (300 tiles by 150, from 0,0). */
function freshLayout(): FactoryLayout {
  return { version: LAYOUT_VERSION, w: 4, h: 6, machines: [inboundZone(148, 72)] };
}

/*
 * `question` is the outcome a run gets when the agent asks instead of answering. Only an arm that asks for it takes
 * such a ticket out of its station: any other arm leaves it there, so an unanswered ticket never carries on down the
 * normal path.
 */
export { QUESTION_OUTCOME };
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const ids = (v: unknown): string[] | null => (Array.isArray(v) && v.length > 0 && v.every(isId) ? v : null);
/** The saved selections as the web sent them, made safe to keep: always `GROUP_SLOTS` slots, anything malformed an empty one. */
export function cleanGroups(input: unknown): FactoryGroup[] {
  const list = Array.isArray(input) ? input : [];
  return Array.from({ length: GROUP_SLOTS }, (_, i): FactoryGroup => {
    const g = list[i] as Record<string, unknown> | null | undefined;
    if (!g || typeof g !== 'object') return null;
    if (isId(g['machine'])) return { machine: g['machine'] };
    if (isId(g['ticket'])) return { ticket: g['ticket'] };
    const machines = ids(g['machines']); if (machines) return { machines };
    const tickets = ids(g['tickets']); if (tickets) return { tickets };
    return null;
  });
}
/**
 * The saved selections of several floors made one, the factory's: slot by slot, the first floor's (the home floor,
 * given first) where it has one, else the next floor's that has one. Null when no floor ever saved any.
 */
export function mergeGroups(lists: readonly (readonly FactoryGroup[] | undefined)[]): FactoryGroup[] | null {
  const kept = lists.filter((l): l is readonly FactoryGroup[] => Array.isArray(l));
  if (!kept.length) return null;
  return Array.from({ length: GROUP_SLOTS }, (_, i) => kept.map((l) => l[i] ?? null).find((g) => g !== null) ?? null);
}
function isBox(m: Machine | null): boolean { return !!m && (m.spec.kind === 'station' || m.spec.kind === 'zone' || m.spec.kind === 'exit' || m.spec.kind === 'desk' || m.spec.kind === 'intake' || m.spec.kind === 'scheduler' || m.spec.kind === 'webhook' || m.spec.kind === 'github'); }
/** A dock where tickets are born, already free to go: a desk, a Scheduler, a webhook or a GitHub Intake. */
const bornAt = (kind: string): boolean => kind === 'desk' || kind === 'scheduler' || kind === 'webhook' || kind === 'github';
/** A desk's defaults as the page sent them: short strings, and nothing else. */
function cleanDefaults(input: unknown): { boardId?: string; type?: string; priority?: string } | undefined {
  const d = input && typeof input === 'object' ? input as Record<string, unknown> : {}, out: Record<string, string> = {};
  for (const k of ['boardId', 'type', 'priority'] as const) if (typeof d[k] === 'string' && d[k].trim()) out[k] = (d[k] as string).trim().slice(0, 120);
  return Object.keys(out).length ? out : undefined;
}

/** A Scheduler's slug: its name in kebab-case, made unique among the Schedulers already read (`-2`, `-3`…). */
export function schedulerSlug(name: string, taken: readonly string[]): string {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'scheduler';
  let slug = base, n = 2;
  while (taken.includes(slug)) slug = `${base}-${n++}`;
  return slug;
}
/**
 * A Scheduler as the page sent it, made safe to keep: a dock of 3 by 3, short strings, a schedule of a known shape. Its
 * slug is set once, from the first name other than the default one, and kept as it is after that (a rename keeps the tag).
 */
function normaliseScheduler(m: SchedulerSpec, before: readonly MachineSpec[]): void {
  m.w = 3; m.h = 3;
  const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  m.name = typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '';
  const taken = before.filter((o): o is SchedulerSpec => o.kind === 'scheduler' && !!o.slug).map((o) => o.slug!);
  const slug = str(m.slug, 80);
  if (slug && !taken.includes(slug)) m.slug = slug;
  else if (m.name && m.name !== 'Scheduler') m.slug = schedulerSlug(m.name, taken);
  else delete m.slug;
  if (Array.isArray(m.tags)) m.tags = [...new Set(m.tags.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 80)).filter((x) => x && !x.startsWith('source:')))].slice(0, 20);
  else delete m.tags;
  for (const k of ['persona', 'model', 'timezone'] as const) { const v = str(m[k], 120); if (v) m[k] = v; else delete m[k]; }
  if (typeof m.prompt === 'string' && m.prompt.length > 60_000) throw new FactoryError(`the prompt of ${m.name || 'a Scheduler'} is too long`);
  if (typeof m.prompt !== 'string' || !m.prompt.trim()) delete m.prompt;
  const repos = Array.isArray(m.repos) ? [...new Set(m.repos.filter((r): r is string => typeof r === 'string' && /^[\w.-]+\/[\w.-]+$/.test(r.trim())).map((r) => r.trim()))].slice(0, 20) : [];
  if (repos.length) m.repos = repos; else delete m.repos;
  const sc = m.schedule as { mode?: unknown; time?: unknown; cron?: unknown } | undefined;
  if (sc?.mode === 'cron' && typeof sc.cron === 'string') m.schedule = { mode: 'cron', cron: sc.cron.trim().slice(0, 120) };
  else if (sc?.mode === 'daily' && typeof sc.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(sc.time.trim())) m.schedule = { mode: 'daily', time: sc.time.trim() };
  else delete m.schedule;
  const defaults = cleanDefaults(m.defaults); if (defaults) m.defaults = defaults; else delete m.defaults;
  if (m.on === true) m.on = true; else delete m.on;
}

/**
 * A GitHub Intake as the page sent it, made safe to keep: a dock of 3 by 3, a Project of a known shape, a filter of
 * 1000 characters at most, an interval among `GITHUB_EVERY`. Its slug is set once, as a Scheduler's, and kept unique
 * among the GitHub Intakes of the floor (a copy gets `-2`).
 */
function normaliseGithub(m: GithubIntakeSpec, before: readonly MachineSpec[]): void {
  m.w = 3; m.h = 3;
  m.name = typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '';
  const taken = before.filter((o): o is GithubIntakeSpec => o.kind === 'github' && !!o.slug).map((o) => o.slug!);
  const slug = typeof m.slug === 'string' ? m.slug.trim().slice(0, 64) : '';
  if (slug && /^[a-z0-9-]+$/.test(slug) && !taken.includes(slug)) m.slug = slug;
  else if (slug || (m.name && m.name !== 'GitHub Intake')) m.slug = schedulerSlug(m.name || slug, taken).slice(0, 64);
  else delete m.slug;
  const p = m.project as Partial<GithubIntakeSpec['project']> | undefined;
  if (p && (p.ownerType === 'org' || p.ownerType === 'user') && typeof p.owner === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(p.owner) && Number.isInteger(p.number) && p.number! > 0) {
    m.project = { ownerType: p.ownerType, owner: p.owner, number: p.number!, title: typeof p.title === 'string' ? p.title.trim().slice(0, 200) : '' };
  } else delete m.project;
  if (typeof m.filter === 'string' && m.filter.length > 1000) throw new FactoryError(`the filter of ${m.name || 'a GitHub Intake'} is too long`);
  if (typeof m.filter === 'string' && m.filter.trim()) m.filter = m.filter.trim(); else delete m.filter;
  const defaults = cleanDefaults(m.defaults); if (defaults) m.defaults = defaults; else delete m.defaults;
  m.everySec = GITHUB_EVERY.includes(Number(m.everySec)) ? Number(m.everySec) : 300;
  if (m.off === true) m.off = true; else delete m.off;
  /* a station knows a Project and a filter, never a view nor the URL pasted (D2) */
  for (const k of ['view', 'url', 'viewUrl']) delete (m as unknown as Record<string, unknown>)[k];
}

/** The largest side of an area, in tiles; the colour of one given none. */
const AREA_MAX = 200, AREA_COLOR = '#60a5fa';
/** Two rectangles of tiles that meet with neither wholly inside the other. */
function crosses(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  const meet = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const holds = (o: typeof a, i: typeof a) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
  return meet && !holds(a, b) && !holds(b, a);
}

/** What a webhook's address can end with: `[a-z0-9]` words joined by dashes, 64 characters at most. */
export const isWebhookIdentifier = (v: string): boolean => v.length >= 1 && v.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v);
/** A name as an identifier: lower case, accents dropped, anything else a dash. */
export function slugify(name: string): string {
  const s = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56).replace(/-+$/, '');
  return s || 'webhook';
}
/** `base`, or `base-2`, `base-3`… the first that is not taken. */
export function freeIdentifier(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The machines something is written of outside the layout: runs, what left by them, a state, a key. */
const KEEPS_HISTORY: ReadonlySet<string> = new Set(['station', 'exit', 'scheduler', 'webhook', 'github']);

/** Reject a layout that cannot be built: out of bounds, overlapping, or with malformed machines. Returns it normalised. */
export function normaliseLayout(input: FactoryLayout, among?: { floorId: string; others: OtherFloors }): FactoryLayout {
  if (!Array.isArray(input?.machines)) throw new FactoryError('layout.machines must be an array');
  if (input.machines.length > 20_000) throw new FactoryError('too many machines');
  const taken = new Set<string>(), ids = new Set<string>(), machines: MachineSpec[] = [];
  /* the slugs Jev stations already have are theirs: a station that has none yet takes another */
  const jevSlugs = new Set<string>(), jevKept = new Set(input.machines.map((m) => (m?.kind === 'station' && m.exec === 'jev' ? jevName(m.jev?.slug, 24) : '')).filter(Boolean));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const raw of input.machines) {
    const m = { ...raw } as MachineSpec;
    if (!m || typeof m.id !== 'string' || !m.id || ids.has(m.id)) throw new FactoryError('every machine needs a unique id');
    if (among?.others.machineIds.has(m.id)) throw new FactoryError(`machine ${m.id} already stands on another floor: an id names one machine in the whole factory`);
    ids.add(m.id);
    m.x = Math.floor(m.x); m.y = Math.floor(m.y);
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y) || Math.abs(m.x) > 100_000 || Math.abs(m.y) > 100_000) throw new FactoryError(`machine ${m.id} has no usable position`);
    if (m.kind === 'belt' || m.kind === 'arm' || m.kind === 'label' || m.kind === 'bridge') {
      m.w = 1; m.h = 1;
      if (m.kind === 'arm') {
        m.when = normaliseConditions(m); delete m.filter;
        /* a colour is paint, nothing more: kept when it is one, dropped otherwise */
        if (typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color)) m.color = m.color.toLowerCase(); else delete m.color;
        if (m.fast === true) m.fast = true; else delete m.fast;
        /* a name is how a human calls it: kept when it says something */
        const name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) : '';
        if (name) m.name = name; else delete m.name;
      }
      if (m.kind === 'belt') {
        if (m.fast === true) m.fast = true; else delete m.fast;
        if (m.toll) {
          /* a toll is a gantry, and its arm reaches across the belt, never along it */
          const out = [0, 1, 2, 3].includes(m.toll.out) && (m.toll.out + m.dir) % 2 === 1 ? m.toll.out : (((m.dir + 1) % 4) as 0 | 1 | 2 | 3);
          /* reject is the default and is written as nothing: the tolls saved before modes stay as they were */
          m.toll = { when: normaliseList(m.toll.when).filter((c) => c.field !== 'waited'), out, ...(m.toll.mode === 'pass' ? { mode: 'pass' as const } : {}) };
          if (m.set === undefined) m.set = [];
        } else delete m.toll;
        if (m.set !== undefined) m.set = normaliseOps(m.set);
      }
    }
    else if (m.kind === 'teleporter') {
      m.w = 1; m.h = 1;
      m.role = m.role === 'arrival' ? 'arrival' : 'departure';
      m.name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) : '';
      if (typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color)) m.color = m.color.toLowerCase(); else delete m.color;
      /* only a departure leads somewhere; where to is checked once every machine is known */
      if (m.role !== 'departure' || typeof m.to !== 'string' || !m.to) delete m.to;
      /* another floor is named only by a departure that leads somewhere, and never this floor itself */
      if (!m.to || typeof m.toFloor !== 'string' || !m.toFloor || m.toFloor === among?.floorId) delete m.toFloor;
    }
    else if (m.kind === 'station') {
      /* a status station is two tiles a side; the others are machines the page draws with places, a tray and a bay: 5 by 4 unless said otherwise */
      if (m.exec === 'native') { m.w = 2; m.h = 2; }
      else { m.w = Math.max(3, Math.min(8, Math.floor(m.w || 5))); m.h = Math.max(3, Math.min(6, Math.floor(m.h || 5))); }
      m.outcomes = Array.isArray(m.outcomes) && m.outcomes.length ? m.outcomes.map(String).filter(Boolean) : ['ok'];
      if (!m.outcomes.length) m.outcomes = ['ok'];
      m.cap = Math.max(1, Math.min(50, Math.floor(m.cap || 8)));
      if (!['agent', 'skill', 'panel', 'script', 'jev', 'human_gate', 'native', 'dispatch', 'split'].includes(m.exec)) throw new FactoryError(`unknown station executor "${String(m.exec)}"`);
      /* a script station concludes by itself: its ways out are its own, and follow what it is told about a repository it has nothing to run for */
      if (m.exec === 'script') { m.script = normaliseScript(m.script); m.outcomes = scriptOutcomes(m.script); } else delete m.script;
      /* a dispatch station's ways out are the lanes its table names, then its fallback */
      if (m.exec === 'dispatch') { m.rules = normaliseRules(m.rules); m.fallback = normaliseFallback(m.fallback); m.outcomes = dispatchOutcomes(m.rules, m.fallback); }
      else { delete m.rules; delete m.fallback; }
      /* a Jev station's ways out are the lanes of its table; its slug names its tags, and is its own on the floor */
      if (m.exec === 'jev') {
        const jev = normaliseJev(m.jev, m.name, new Set([...jevKept, ...jevSlugs]));
        if (jevSlugs.has(jev.slug)) { const base = jev.slug.slice(0, 20); for (let i = 2; jevSlugs.has(jev.slug); i++) jev.slug = `${base}-${i}`; }
        jevSlugs.add(jev.slug); m.jev = jev; m.outcomes = jevOutcomes(jev);
      } else delete m.jev;
      /* a splitter's ways out are its own: what it made of the ticket */
      if (m.exec === 'split') { m.split = normaliseSplit(m.split); m.outcomes = [...SPLIT_OUTCOMES]; delete m.mode; } else delete m.split;
      m.model = (m.exec === 'agent' || m.exec === 'skill' || m.exec === 'split') && typeof m.model === 'string' && m.model.trim() ? m.model.trim().slice(0, 120) : undefined;
      if (m.off === true && RUNS.includes(m.exec)) m.off = true; else delete m.off;
      if (typeof m.prompt === 'string' && m.prompt.length > 60_000) throw new FactoryError(`the instructions of ${m.name || 'a station'} are too long`);
    } else if (m.kind === 'zone') {
      m.w = Math.max(2, Math.min(30, Math.floor(m.w || 4))); m.h = Math.max(2, Math.min(30, Math.floor(m.h || 4)));
      m.release = m.release === 'auto' ? 'auto' : m.release === 'batch' ? 'batch' : 'manual';
      /* what forms its lots is kept only while it lets out by lots */
      const { batch, legacy } = normaliseBatch(m.batch);
      if (m.release === 'batch') m.batch = batch; else delete m.batch;
      m.hours = normaliseHours(m.hours); if (!m.hours) delete m.hours;
      m.timezone = (typeof m.timezone === 'string' ? m.timezone.trim().slice(0, 120) : '') || legacy.timezone || (m.hours || batch.slots?.length ? 'UTC' : undefined);
      if (!m.timezone) delete m.timezone;
      m.onRelease = normaliseOnRelease(m.onRelease ?? legacy.run); if (!m.onRelease) delete m.onRelease;
      m.inbound = m.inbound === true && !machines.some((o) => o.kind === 'zone' && o.inbound);
      if (m.needsYou === true) m.needsYou = true; else delete m.needsYou;
    } else if (m.kind === 'exit') {
      m.w = Math.max(1, Math.min(60, Math.floor(m.w || 3))); m.h = Math.max(1, Math.min(60, Math.floor(m.h || 3)));
      /* done is the default, and is kept as no field at all: an exit set before this option was stays as it was saved */
      if (m.status === 'cancelled') m.status = 'cancelled'; else delete m.status;
    }
    else if (m.kind === 'desk') {
      /* a desk is a dock three tiles wide, three high (two for one built before docks were) */
      m.w = 3; m.h = m.h === 2 ? 2 : 3;
      m.name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) : '';
      const defaults = cleanDefaults(m.defaults); if (defaults) m.defaults = defaults; else delete m.defaults;
    }
    else if (m.kind === 'webhook') {
      /* a dock, as a desk: three by three */
      m.w = 3; m.h = 3;
      m.name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) : '';
      const defaults = cleanDefaults(m.defaults); if (defaults) m.defaults = defaults; else delete m.defaults;
      if (m.off === true) m.off = true; else delete m.off;
      if (m.imported && typeof m.imported === 'object') m.imported = typeof m.imported.from === 'string' && isWebhookIdentifier(m.imported.from) ? { from: m.imported.from } : {}; else delete m.imported;
      /* none given (the CLI, the MCP): one from its name, made unique once every machine is known */
      const given = typeof m.identifier === 'string' ? m.identifier.trim() : '';
      if (given && !isWebhookIdentifier(given)) throw new FactoryError(`"${given}" is not a webhook identifier: use letters, digits and dashes only (1 to 64)`);
      m.identifier = given;
    }
    else if (m.kind === 'github') normaliseGithub(m, machines);
    else if (m.kind === 'intake') {
      /* a dock of three by three (two high for one built before), as a desk */
      m.w = 3; m.h = m.h === 2 ? 2 : 3;
      if (!ITEM_SOURCES.includes(m.source)) throw new FactoryError(`unknown item source "${String(m.source)}"`);
      m.name = typeof m.name === 'string' ? m.name.trim().slice(0, 40) : '';
      m.quietSec = Math.max(0, Math.min(7 * 86_400, Math.floor(Number(m.quietSec ?? DEFAULT_QUIET_SEC) || 0)));
      /*
       * rules on this source's own fields only: what every item has (who from, title, text) is not filtered on, it is
       * too broad to say anything of a source. A rule still being written (no value yet) is kept, and holds for nothing.
       * The drop rules of older floors were on those common fields: they are let go.
       */
      const known = new Set(SOURCE_FIELDS[m.source].map((f) => f.key)), pulled = PULLED_SOURCES[m.source];
      /* a pulled source is filtered by its own search: its intake has no rules, and asks at an interval */
      if (pulled) {
        m.query = typeof m.query === 'string' ? m.query.trim().slice(0, 1000) : '';
        m.everySec = Math.max(60, Math.min(86_400, Math.floor(Number(m.everySec ?? pulled.everySec) || pulled.everySec)));
      } else { delete m.query; delete m.everySec; }
      m.rules = pulled ? [] : (Array.isArray(m.rules) ? m.rules : [])
        .filter((r) => r && known.has(r.field) && ['contains', 'is', 'is_not'].includes(r.op) && typeof r.value === 'string')
        .slice(0, 100).map((r) => ({ field: r.field, op: r.op, value: r.value.trim().slice(0, 300), ...(r.keep === true ? { keep: true } : {}) }));
      delete m.drop;
    }
    else if (m.kind === 'scheduler') normaliseScheduler(m, machines);
    else if (m.kind === 'area') {
      m.w = Math.max(1, Math.min(AREA_MAX, Math.floor(m.w || 1))); m.h = Math.max(1, Math.min(AREA_MAX, Math.floor(m.h || 1)));
      m.name = typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 40) : 'Area';
      m.color = typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color) ? m.color.toLowerCase() : AREA_COLOR;
      if (!AREA_LABELS.includes(m.label as AreaLabel)) m.label = 'bl';
      /* two areas nest or keep apart: one across the edge of another would be two places at once */
      for (const o of machines) if (o.kind === 'area' && crosses(m, o)) throw new FactoryError(`the areas "${m.name}" and "${o.name}" cross: one must lie wholly inside the other, or apart`);
    }
    else throw new FactoryError(`unknown machine kind "${String((m as { kind?: string }).kind)}"`);
    if ((m.kind === 'belt' || m.kind === 'arm') && ![0, 1, 2, 3].includes(m.dir)) throw new FactoryError('belts and arms need a direction 0..3');
    /* a label and an area take no tile: machines stand on them */
    if (m.kind !== 'label' && m.kind !== 'area') for (let j = m.y; j < m.y + m.h; j++) for (let i = m.x; i < m.x + m.w; i++) {
      const k = `${i},${j}`;
      if (taken.has(k)) throw new FactoryError(`two machines overlap at ${k}`);
      taken.add(k);
    }
    x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y); x1 = Math.max(x1, m.x + m.w); y1 = Math.max(y1, m.y + m.h);
    machines.push(m);
  }
  /* the intakes of a source are served in order: 1 first, kept dense; those without one come after, as they were built */
  const bySource = new Map<string, IntakeSpec[]>();
  for (const m of machines) if (m.kind === 'intake') bySource.set(m.source, [...(bySource.get(m.source) ?? []), m]);
  for (const list of bySource.values()) {
    const rank = (m: IntakeSpec) => (Number.isFinite(Number(m.priority)) && Number(m.priority) > 0 ? Number(m.priority) : 1e9);
    list.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).forEach(({ m }, i) => { m.priority = i + 1; });
  }
  /* a webhook's identifier is its address: two of them cannot share one; one without gets its name's, suffixed until free */
  const hooks = machines.filter((m): m is WebhookSpec => m.kind === 'webhook'), used = new Set<string>();
  for (const m of hooks) if (m.identifier) {
    if (used.has(m.identifier)) throw new FactoryError(`Another webhook on this floor already uses "${m.identifier}".`);
    if (among?.others.webhooks.has(m.identifier)) throw new FactoryError(`A webhook on another floor already uses "${m.identifier}".`);
    used.add(m.identifier);
  }
  for (const m of hooks) if (!m.identifier) { m.identifier = freeIdentifier(slugify(m.name || 'webhook'), among ? new Set([...used, ...among.others.webhooks]) : used); used.add(m.identifier); }
  /*
   * a departure leads to an arrival of this floor, to one of another floor, or nowhere: it then keeps what it is
   * given, and the page says so. Where the other floors are not known (a layout checked on its own), what it says of
   * another floor is kept as it is.
   */
  const arrivals = new Set(machines.filter((m) => m.kind === 'teleporter' && m.role === 'arrival').map((m) => m.id));
  for (const m of machines) {
    if (m.kind !== 'teleporter' || !m.to) continue;
    if (m.toFloor) { if (among && !among.others.arrivals.get(m.toFloor)?.has(m.to)) { delete m.to; delete m.toFloor; } }
    else if (!arrivals.has(m.to)) delete m.to;
  }
  /* the floor has no edge: `w` and `h` only record how far what is built extends */
  return { version: LAYOUT_VERSION, w: machines.length ? x1 - x0 : 0, h: machines.length ? y1 - y0 : 0, machines };
}

/**
 * The floor, as it runs. Nothing is routed in advance: a ticket reacts to what
 * it stands on. The engine owns the in-memory state, persists what changes, and
 * is the only writer of the three `factory_*` tables.
 */
export class FactoryEngine {
  private floor: FactoryFloorRow = { id: DEFAULT_FLOOR_ID, name: 'Factory', layout: freshLayout(), settings: { ...DEFAULT_SETTINGS }, createdAt: '', updatedAt: '' };
  private machines: Machine[] = [];
  private byId = new Map<string, Machine>();
  private grid = new Map<string, Machine>();
  private tickets = new Map<string, Ticket>();
  private dirty = new Set<string>();
  /** Tickets a dispatch station is reading again before it decides: not twice at once. */
  private dispatching = new Set<string>();
  private runStarts: number[] = [];
  /** Runs no station of the floor owns (a Scheduler's) in flight: counted in the floor's limits. */
  private outsideRuns = 0;
  /** Runs in flight, by id: what a human stopping one needs to find its execution. */
  private openRuns = new Map<string, FactoryRunRow>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private lastFlush = 0;
  private lastRefresh = 0;
  private ready = false;
  private sweeping: Promise<void> | null = null;
  private flushing: Promise<void> | null = null;
  /** Something the page should tell once: the floor was started over because its layout could not be carried to this version. */
  private notice: string | null = null;
  /** The item on the floor for each conversation, by `source\u0000key`. */
  private itemKeys = new Map<string, string>();
  /** What each intake dropped since the window began, by its id. */
  private dropped = new Map<string, number>();
  /** Where each pulled intake stands (`IntakePuller`), by its id. */
  private pulls = new Map<string, IntakePullRow>();
  private readonly now: () => number;
  private readonly armSwing: number;
  private readonly restMs: number;
  private readonly portMs: number;
  /** The open lot of each batch zone, by the zone's id: one at most (`lots.ts`). */
  private lots = new Map<string, FactoryLotRow>();
  /** The open run of each ticket released by a zone, keyed by ticket id (trigger `release` rows). */
  private releaseRuns = new Map<string, FactoryLotRow>();
  /** Lots formed and not written yet: nothing is done on one until it is. */
  private lotsUnsaved = new Set<string>();
  /** When a lot whose run failed may be tried again, by its id. */
  private lotRetryAt = new Map<string, number>();
  /** The slots of each batch zone's schedule, kept until the next one comes or the schedule changes. */
  private lotSlots = new Map<string, { key: string; lastGreen: number | null; lastRed: number | null; nextGreen: number | null; readAt: number }>();
  /** The latest lot let out of each zone since this process started. */
  private lastLots = new Map<string, { at: string; tickets: number }>();
  /** A read of pull requests in flight: never two at once. */
  private ghReading = false;
  /** GitHub could not be asked the last time: what went wrong, and when. */
  private ghError: { error: string; at: string } | null = null;

  constructor(private readonly deps: FactoryEngineDeps) {
    if (deps.floorId) this.floor = { ...this.floor, id: deps.floorId };
    if (deps.fresh) this.floor = { ...this.floor, name: deps.fresh.name, settings: { ...DEFAULT_SETTINGS, ...deps.fresh.settings } };
    this.now = deps.now ?? (() => Date.now());
    this.armSwing = deps.timing?.armSwing ?? ARM_SWING;
    this.restMs = deps.timing?.stationRestMs ?? STATION_REST_MS;
    this.portMs = deps.timing?.teleportRestMs ?? TELEPORT_REST_MS;
  }

  // ---------- lifecycle ----------

  /** Load the floor and its tickets. Runs left `running` by a previous process are flagged, their tickets wait for a human. */
  async init(): Promise<void> {
    const nowIso = new Date(this.now()).toISOString();
    const existing = await this.deps.store.getFloor(this.floor.id);
    let startedOver = false;
    if (existing) {
      this.floor = { ...existing, settings: { ...DEFAULT_SETTINGS, ...existing.settings } };
      const { layout, from } = upgradeLayout(existing.layout);
      if (layout && layout !== existing.layout) { this.floor = { ...this.floor, layout, updatedAt: nowIso }; await this.deps.store.saveFloor(this.floor); }
      else if (!layout) {
        /* it cannot be carried over: keep it as it was under another id, and start from an empty floor */
        await this.deps.store.saveFloor({ ...existing, id: `${this.floor.id}@v${from}-${this.now()}`, name: `${existing.name} (layout v${from})`, updatedAt: nowIso });
        this.floor = { ...this.floor, layout: freshLayout(), updatedAt: nowIso };
        await this.deps.store.saveFloor(this.floor);
        startedOver = true;
        this.notice = `The floor was started over: machines changed size (layout v${from} to v${LAYOUT_VERSION}) and what was built could not be carried over. The previous layout is kept as an archive, and the tickets are back in Inbound. Import your plans again.`;
        this.deps.logger.info('Factory: the floor was started over for a new layout version', { from, to: LAYOUT_VERSION });
      }
    } else { this.floor = { ...this.floor, createdAt: nowIso, updatedAt: nowIso }; await this.deps.store.saveFloor(this.floor); }
    this.build(this.floor.layout);
    /* flagged once for the whole factory when it has several floors: the store knows no floor there */
    const interrupted = this.deps.factory ? await this.deps.factory.interrupted(nowIso) : new Set((await this.deps.store.interruptRunningRuns(nowIso)).map((r) => r.id));
    for (const row of await this.deps.store.listTickets(this.floor.id)) {
      const t: Ticket = { ticketId: row.ticketId, machineId: row.machineId, s: row.state, createdAt: row.createdAt, info: null };
      if (t.s.phase === 'running') { t.s.phase = 'failed'; t.s.note = interrupted.has(t.s.runId ?? '') ? 'Run interrupted by a server restart' : 'Run interrupted'; this.dirty.add(t.ticketId); }
      this.tickets.set(t.ticketId, t);
      if (startedOver) { const inbound = this.machines.find((m) => m.spec.kind === 'zone' && m.spec.inbound); if (inbound) { this.accept(inbound, t); t.s.outcome = ''; continue; } }
      this.attach(t);
    }
    for (const row of await this.deps.store.listItems(this.floor.id)) {
      const t: Ticket = { ticketId: row.id, machineId: row.machineId, s: row.state ?? this.looseState(), createdAt: row.createdAt, info: itemInfo(row), item: row };
      /* as for a ticket: a run left in flight by the previous process is over, and the item waits for someone */
      if (t.s.phase === 'running') { t.s.phase = 'failed'; t.s.note = interrupted.has(t.s.runId ?? '') ? 'Run interrupted by a server restart' : 'Run interrupted'; this.dirty.add(t.ticketId); }
      this.tickets.set(t.ticketId, t); this.itemKeys.set(`${row.source}\u0000${row.sourceKey}`, row.id);
      if (startedOver) { const inbound = this.machines.find((m) => m.spec.kind === 'zone' && m.spec.inbound); if (inbound) { this.accept(inbound, t); t.s.outcome = ''; continue; } }
      this.attach(t);
    }
    this.pulls = new Map((await this.deps.store.listIntakePulls(this.floor.id)).map((r) => [r.intakeId, r]));
    this.dropped = new Map(Object.entries(await this.deps.store.countDropped(this.floor.id, new Date(this.now() - DROPPED_WINDOW_MS).toISOString())));
    const sinceIso = new Date(this.now() - HOUR_MS).toISOString();
    const n = await this.deps.store.countRunsSince(this.floor.id, sinceIso);
    for (let i = 0; i < n; i++) this.runStarts.push(this.now());
    /* a lot left open by the previous process is taken up again with the same tickets; its run, if one was in flight, starts over */
    for (const lot of await (this.deps.lots?.listOpenLots(this.floor.id) ?? Promise.resolve([]))) {
      if (lot.status === 'running') { lot.status = 'open'; lot.error = 'Run interrupted by a server restart'; this.saveLot(lot); }
      if (lot.trigger === 'release') { const ticketId = lot.ticketIds[0]; if (ticketId) this.releaseRuns.set(ticketId, lot); } else this.lots.set(lot.machineId, lot);
    }
    await this.refreshInfos();
    this.ready = true;
  }

  /** Start ticking. `enabled` is read at every tick, so the flag can be flipped without a restart. */
  start(enabled: () => boolean, everyMs = 250): void {
    if (this.timer) return;
    this.lastTick = this.now();
    this.timer = setInterval(() => {
      const t = this.now(), dt = Math.min(1, (t - this.lastTick) / 1000);
      this.lastTick = t;
      /* `enabled` first: it is what loads the floor */
      if (!enabled() || !this.ready) return;
      try { this.tick(dt); } catch (err) { this.deps.logger.warn('Factory tick failed', { error: err instanceof Error ? err.message : String(err) }); }
      if (t - this.lastFlush > FLUSH_EVERY_MS) { this.lastFlush = t; void this.flush(); }
      if (t - this.lastRefresh > REFRESH_INFO_EVERY_MS) { this.lastRefresh = t; void this.refreshInfos(); }
    }, everyMs);
    if (typeof this.timer === 'object' && 'unref' in this.timer) this.timer.unref();
  }

  async stop(): Promise<void> { if (this.timer) clearInterval(this.timer); this.timer = null; await this.flush(); }

  // ---------- floor ----------

  private at(x: number, y: number): Machine | null { return this.grid.get(`${x},${y}`) ?? null; }

  private build(layout: FactoryLayout): void {
    this.machines = layout.machines.map((spec) => ({ spec, takers: [], src: null, dst: null, item: null, item2: null, armState: 'rest' as const, armP: 0, gate: 'idle' as const, gateRetryAt: 0 }));
    this.byId = new Map(this.machines.map((m) => [m.spec.id, m]));
    this.grid = new Map();
    for (const m of this.machines) {
      if (m.spec.kind === 'label' || m.spec.kind === 'area') continue;
      for (let j = m.spec.y; j < m.spec.y + m.spec.h; j++) for (let i = m.spec.x; i < m.spec.x + m.spec.w; i++) this.grid.set(`${i},${j}`, m);
    }
    for (const m of this.machines) {
      if (m.spec.kind !== 'arm') continue;
      const d = m.spec.dir;
      m.src = this.at(m.spec.x - DX[d], m.spec.y - DY[d]); m.dst = this.at(m.spec.x + DX[d], m.spec.y + DY[d]);
      if (m.src) m.src.takers.push(m);
    }
  }

  /** Put a loaded ticket back on the machine it was saved on; if that machine is gone, it lies on the floor. */
  private attach(t: Ticket): void {
    const m = t.machineId ? this.byId.get(t.machineId) ?? null : null;
    if (!m) { if (t.machineId || t.s.phase !== 'loose') { t.machineId = null; t.s.phase = 'loose'; t.s.note = ''; this.dirty.add(t.ticketId); } return; }
    /* what a toll's arm was carrying goes back under the toll: it was rejected, and will be again */
    if (m.spec.kind === 'belt' && t.s.phase === 'arm') { t.s.phase = 'belt'; t.s.p = 0.5; this.dirty.add(t.ticketId); }
    if (m.spec.kind === 'belt' || m.spec.kind === 'teleporter') { if (m.item) { t.machineId = null; t.s.phase = 'loose'; this.dirty.add(t.ticketId); } else m.item = t; }
    else if (m.spec.kind === 'bridge') { const lane = t.s.fx !== 0 ? 'item' : 'item2'; if (m[lane]) { t.machineId = null; t.s.phase = 'loose'; this.dirty.add(t.ticketId); } else m[lane] = t; }
    else if (m.spec.kind === 'arm') { if (m.item) { t.machineId = null; t.s.phase = 'loose'; this.dirty.add(t.ticketId); } else { m.item = t; m.armState = 'carry'; m.armP = t.s.p; } }
  }

  /**
   * Replace the layout. Tickets standing on a machine that disappears are left on the floor where it stood, except those
   * waiting on a Scheduler's dock: they were never routed, so they go to Inbound (RG-20).
   */
  async setLayout(input: FactoryLayout): Promise<void> {
    const layout = normaliseLayout(input, this.deps.factory ? { floorId: this.floor.id, others: this.deps.factory.others(this.floor.id) } : undefined);
    const schedulersBefore = new Set(this.machines.filter((m) => m.spec.kind === 'scheduler').map((m) => m.spec.id));
    const before = new Set(this.floor.layout.machines.map((m) => m.id));
    this.floor = { ...this.floor, layout, updatedAt: new Date(this.now()).toISOString() };
    this.build(layout);
    const toInbound: Ticket[] = [];
    for (const t of this.tickets.values()) {
      const m = t.machineId ? this.byId.get(t.machineId) : null;
      if (!m && t.machineId && schedulersBefore.has(t.machineId)) { toInbound.push(t); continue; }
      if (m && t.s.phase === 'running' && m.spec.kind !== 'station') { t.s.phase = 'loose'; t.machineId = null; this.dirty.add(t.ticketId); continue; }
      if (m && (m.spec.kind === 'station' || m.spec.kind === 'zone' || m.spec.kind === 'desk' || m.spec.kind === 'intake' || m.spec.kind === 'scheduler' || m.spec.kind === 'webhook' || m.spec.kind === 'github')) { t.s.x = m.spec.x; t.s.y = m.spec.y; continue; }
      if (!m && t.machineId) this.dirty.add(t.ticketId);
      this.attach(t);
    }
    await this.deps.store.saveFloor(this.floor);
    await this.adopt(layout.machines.filter((m) => !before.has(m.id) && KEEPS_HISTORY.has(m.kind)).map((m) => m.id));
    if (toInbound.length) {
      /* in two steps: `this.byId` is rebuilt while the Inbound zone is created */
      const inboundId = await this.ensureInbound();
      const inbound = this.byId.get(inboundId)!;
      for (const t of toInbound) { t.machineId = null; this.accept(inbound, t); t.s.outcome = ''; }
    }
    await this.flush();
  }

  /**
   * Machines new to this floor may come from another one (cut there, put down here, with their ids): what was written
   * of them there follows, so that a station keeps its runs, its costs and its times wherever it stands. A floor that
   * is alone has nowhere to take from. The layout is saved either way: a history that could not follow is said, and
   * `fleex factory reattach` brings it back.
   */
  private async adopt(machineIds: string[]): Promise<void> {
    if (!machineIds.length || !this.deps.factory) return;
    try { if (await this.deps.store.rehomeMachines(this.floor.id, machineIds)) this.deps.adopted?.(machineIds); }
    catch (err) { this.deps.logger.warn('Factory: the history of machines new to a floor could not follow them', { floorId: this.floor.id, error: String(err) }); }
  }

  async setSettings(patch: Partial<FactorySettings>): Promise<void> {
    const s = { ...this.floor.settings };
    if (patch.maxRunsPerHour != null) s.maxRunsPerHour = Math.max(0, Math.min(500, Math.floor(patch.maxRunsPerHour)));
    if (patch.maxConcurrentRuns != null) s.maxConcurrentRuns = Math.max(1, Math.min(50, Math.floor(patch.maxConcurrentRuns)));
    if (patch.groups !== undefined) s.groups = cleanGroups(patch.groups);
    this.floor = { ...this.floor, settings: s, updatedAt: new Date(this.now()).toISOString() };
    await this.deps.store.saveFloor(this.floor);
  }

  /**
   * What tells a floor from the others: its name, its colour, where it stands among them. `archivedAt` is set by the
   * factory when the floor is removed (it is kept, and no longer runs).
   */
  async setIdentity(patch: { name?: string; color?: string | null; position?: number; archivedAt?: string }): Promise<void> {
    const s = { ...this.floor.settings };
    let name = this.floor.name;
    if (patch.name !== undefined) {
      name = String(patch.name).trim().slice(0, 40);
      if (!name) throw new FactoryError('A floor needs a name');
    }
    if (patch.color !== undefined) {
      if (patch.color === null || patch.color === '') delete s.color;
      else if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) s.color = patch.color.toLowerCase();
      else throw new FactoryError('A floor colour is written #rrggbb');
    }
    if (patch.position !== undefined && Number.isFinite(patch.position)) s.position = Math.max(1, Math.floor(patch.position));
    if (patch.archivedAt !== undefined) s.archivedAt = patch.archivedAt;
    this.floor = { ...this.floor, name, settings: s, updatedAt: new Date(this.now()).toISOString() };
    await this.deps.store.saveFloor(this.floor);
  }

  // ---------- tickets ----------

  private inside(m: Machine): Ticket[] {
    const out: Ticket[] = [];
    for (const t of this.tickets.values()) if (t.machineId === m.spec.id) out.push(t);
    return out.sort((a, b) => a.s.since.localeCompare(b.s.since));
  }

  /** Whether a machine can take one more ticket. A bridge takes one per lane, so it needs to know which way the ticket would cross. */
  private canTake(m: Machine | null, dir?: number): boolean {
    if (!m) return false;
    if (m.spec.kind === 'belt') return !m.item;
    /* a departure takes one ticket; nothing on the floor goes into an arrival, which only receives from its departures */
    if (m.spec.kind === 'teleporter') return m.spec.role === 'departure' && !m.item;
    /* a ticket is born at a desk (see `transfer`): nothing on the floor goes into one */
    if (m.spec.kind === 'desk' || m.spec.kind === 'webhook' || m.spec.kind === 'github') return false;
    /* nor into an intake: it only receives from its source */
    if (m.spec.kind === 'intake') return false;
    /* nor into a Scheduler: a ticket is born there from its agent's answer */
    if (m.spec.kind === 'scheduler') return false;
    if (m.spec.kind === 'bridge') return dir !== undefined && !(dir % 2 === 0 ? m.item : m.item2);   // 0 and 2 cross east-west
    if (m.spec.kind === 'station') {
      /* its places are for what it works on; what is done waits apart, and intake stops when that piles up as high */
      let busy = 0, done = 0;
      for (const t of this.inside(m)) { if (t.s.phase === 'out') done++; else if (!SET_ASIDE.includes(t.s.phase)) busy++; }
      return busy < m.spec.cap && done < m.spec.cap;
    }
    return m.spec.kind === 'zone' || m.spec.kind === 'exit';
  }

  private detach(t: Ticket): void {
    const m = t.machineId ? this.byId.get(t.machineId) : null;
    if (m && m.item === t) { m.item = null; if (m.spec.kind === 'arm') m.armState = 'back'; if (m.gate === 'failed') m.gate = 'idle'; }
    if (m && m.item2 === t) { m.item2 = null; if (m.spec.kind === 'belt') m.armState = 'back'; }
    t.machineId = null;
    /* what GitHub said was for where it stood: wherever it goes next asks again */
    this.forgetGithub(t);
  }

  /** The only way a ticket changes place. */
  private accept(m: Machine, t: Ticket, fx?: number, fy?: number, p?: number): void {
    const spec = m.spec;
    t.machineId = spec.id; t.s.since = new Date(this.now()).toISOString(); t.s.released = false; delete t.s.releasedTo; t.s.runId = null; t.s.note = ''; t.s.x = spec.x; t.s.y = spec.y;
    this.dirty.add(t.ticketId);
    if (spec.kind === 'belt') { m.item = t; t.s.phase = 'belt'; t.s.p = p ?? 0.5; t.s.fx = fx ?? DX[spec.dir]; t.s.fy = fy ?? DY[spec.dir]; }
    else if (spec.kind === 'bridge') { t.s.phase = 'belt'; t.s.p = p ?? 0; t.s.fx = fx ?? 1; t.s.fy = fy ?? 0; if (t.s.fx !== 0) m.item = t; else m.item2 = t; }
    else if (spec.kind === 'teleporter') { m.item = t; t.s.phase = 'port'; t.s.p = 0; }
    else if (spec.kind === 'station') {
      /* a dispatch station reads what the station before concluded: keep it until it has decided */
      const before = t.s.outcome;
      t.s.outcome = '';
      if (spec.exec === 'dispatch') { t.s.phase = 'wait'; t.s.outcome = before; }
      else if (spec.exec === 'human_gate') { t.s.phase = 'review'; this.openRun(spec, t, 'needs_review'); }
      else if (spec.exec === 'native') {
        t.s.phase = 'out'; t.s.outcome = spec.outcomes[0] ?? 'ok';
        if (spec.sets) this.applyStatus(t, spec.sets);
      } else t.s.phase = 'wait';
    } else if (spec.kind === 'zone') { t.s.phase = 'zone'; if (spec.status) this.applyStatus(t, spec.status); }
    /* a desk holds what was just created there, already free to go: the first arm that wants it takes it */
    else if (bornAt(spec.kind)) { t.s.phase = 'zone'; t.s.released = true; }
    /* an intake holds an item until its conversation has been quiet long enough (`updateIntake`) */
    else if (spec.kind === 'intake') { t.s.phase = 'zone'; }
    else if (spec.kind === 'exit' && t.item) {
      /* an item is not shipped: it is archived, at the very least */
      this.archive(t, 'exit');
    }
    else if (spec.kind === 'exit') {
      const target = spec.status === 'cancelled' ? 'cancelled' : 'done';
      this.applyStatus(t, target);
      /* a row for what left: from hand-over to exit, which is the lead time the stats report (of the shipped ones only) */
      this.saveRun({
        id: randomUUID(), ticketId: t.ticketId, floorId: this.floor.id, machineId: spec.id, machineName: spec.name || 'Exit', executor: 'exit',
        status: 'completed', outcome: target === 'cancelled' ? 'cancelled' : 'shipped', executionId: null, error: null, startedAt: t.createdAt, finishedAt: t.s.since,
      });
      this.tickets.delete(t.ticketId); this.dirty.delete(t.ticketId);
      void this.deps.store.removeTicket(t.ticketId).catch((err) => this.deps.logger.warn('Factory: could not release a shipped ticket', { ticketId: t.ticketId, error: String(err) }));
    }
  }

  /**
   * A dispatch station decides on what the ticket is now: it is read again first (what the station before wrote may
   * not have reached the floor yet), then the first rule that holds names the lane. Nothing runs and no limit applies;
   * the visit is recorded as a run whose outcome is the lane. While it waits in the station, its `outcome` is what the
   * station before concluded, which a rule can look at. A station with no rule keeps what it takes until it has one.
   */
  private updateDispatch(m: Machine): void {
    const spec = m.spec as StationSpec;
    for (const t of this.inside(m)) {
      if (t.s.phase !== 'wait' || this.dispatching.has(t.ticketId)) continue;
      if (!spec.rules?.length) {
        const note = `${spec.name || 'The dispatch'} is not set up (no rule): it sends nothing on until it has one`;
        if (t.s.note !== note) { t.s.note = note; this.dirty.add(t.ticketId); }
        continue;
      }
      this.dispatching.add(t.ticketId);
      const decide = () => {
        this.dispatching.delete(t.ticketId);
        /* moved off the station, or the station changed, meanwhile: the next tick sees it again */
        const now = this.byId.get(spec.id)?.spec as StationSpec | undefined;
        if (t.machineId !== spec.id || t.s.phase !== 'wait' || !now?.rules?.length) return;
        const { to, rule } = dispatch(now.rules, now.fallback ?? 'triage', t.info, t.s.outcome);
        const nowIso = new Date(this.now()).toISOString();
        this.saveRun({
          id: randomUUID(), ticketId: t.ticketId, floorId: this.floor.id, machineId: now.id, machineName: now.name || 'Dispatch', executor: 'dispatch',
          status: 'completed', outcome: to, executionId: null, error: null, startedAt: t.s.since, finishedAt: nowIso,
          ...(t.item ? { reply: `${now.name || 'Dispatch'} → ${to} (${describeChoice(now.rules, rule)})`, deliverableId: null } : {}),
        });
        t.s.phase = 'out'; t.s.outcome = to; t.s.since = nowIso; t.s.runId = null; t.s.note = '';
        t.dispatched = { machineId: now.id, rule };
        this.dirty.add(t.ticketId);
        if (this.deps.recordDispatch && !t.item) void this.deps.recordDispatch(t.ticketId, now.name || 'Dispatch', to, describeChoice(now.rules, rule))
          .catch((err) => this.deps.logger.warn('Factory: could not write a dispatch in the thread', { ticketId: t.ticketId, error: String(err) }));
      };
      if (t.item) decide(); else void this.reread(t).then(decide, decide);
    }
  }

  private applyStatus(t: Ticket, status: TicketStatus): void {
    /* an item has no status to set */
    if (t.item) return;
    if (t.info && t.info.status === status) return;
    if (t.info) t.info = { ...t.info, status };
    void this.deps.setStatus(t.ticketId, status).catch((err) => this.deps.logger.warn('Factory: could not set a ticket status', { ticketId: t.ticketId, status, error: String(err) }));
  }

  private openRun(spec: StationSpec, t: Ticket, status: FactoryRunRow['status']): FactoryRunRow {
    const run: FactoryRunRow = {
      id: randomUUID(), ticketId: t.ticketId, floorId: this.floor.id, machineId: spec.id, machineName: spec.name || 'Station', executor: spec.exec,
      status, outcome: null, executionId: null, error: null, startedAt: new Date(this.now()).toISOString(), finishedAt: null,
    };
    /* a visit to an item keeps what the station answers: it has no thread */
    if (t.item) { run.reply = null; run.deliverableId = null; }
    t.s.runId = run.id;
    this.saveRun(run);
    return run;
  }

  /** A ticket's visit goes to `factory_runs`; an item's (it carries `reply`) to `factory_item_runs`. */
  private saveRun(run: FactoryRunRow): void {
    if ('reply' in run) { void this.deps.store.saveItemRun(run).catch((err) => this.deps.logger.warn('Factory: could not save an item run', { runId: run.id, error: String(err) })); return; }
    void this.deps.store.saveRun(run).catch((err) => this.deps.logger.warn('Factory: could not save a run', { runId: run.id, error: String(err) }));
  }

  // ---------- arms ----------

  // ---------- GitHub ----------

  /** What arms and tolls see of a ticket: its info, with what GitHub said of its pull requests when it was asked. */
  private view(t: Ticket): FactoryTicketInfo | null {
    if (!t.info || t.info.github === t.gh) return t.info;
    const { github: _, ...rest } = t.info;
    t.info = t.gh ? { ...rest, github: t.gh } : rest;
    return t.info;
  }
  private forgetGithub(t: Ticket): void {
    t.gh = undefined; t.ghWantAt = undefined; t.ghWantMerge = undefined; t.ghWaitAt = undefined; t.ghTriedAt = undefined;
  }

  /**
   * Evaluate conditions on a ticket, all of which must hold (`all`) or any of which is enough. Conditions on pull
   * requests mark the ticket as waiting on GitHub, which `pumpGithub` then reads: only tickets an arm or a toll looks
   * at are ever read, and the first time at once.
   */
  private verdict(list: readonly ArmCondition[], t: Ticket, all: boolean, since: string | null = null): Verdict {
    if (!t.item && needsGithub(list) && (t.info?.links?.prs.length ?? 0) > 0) {
      t.ghWantAt = this.now();
      if (needsMergeState(list)) t.ghWantMerge = true;
      if (!t.gh) t.gh = { status: 'pending', readAt: null, prs: [] };
    }
    const v = (all ? evaluateAll : evaluateAny)(list, this.view(t), t.s.outcome, this.now(), since);
    if (v === 'unknown') t.ghWaitAt = this.now();
    return v;
  }

  /** Read on GitHub the pull requests of the tickets waiting on them: those never read, read too long ago, or read without the merge state now wanted. */
  private pumpGithub(): void {
    if (this.ghReading) return;
    const now = this.now(), due: Ticket[] = [];
    for (const t of this.tickets.values()) {
      if (t.item || !t.gh || t.ghWantAt === undefined || now - t.ghWantAt > GITHUB_WANTED_MS) continue;
      const computing = t.gh.prs.some((p) => p.state === 'OPEN' && (p.mergeable === 'UNKNOWN' || p.mergeStateStatus === 'UNKNOWN'));
      /* a pull request linked since the last read is read at once */
      const moved = t.gh.status === 'ok' && (t.info?.links?.prs ?? []).some((r) => !t.gh!.prs.some((p) => p.ref === r));
      const stale = t.gh.status === 'pending' || moved || (t.ghWantMerge && !t.gh.detail) || now - (t.ghTriedAt ?? 0) >= (computing ? GITHUB_MERGE_EVERY_MS : GITHUB_EVERY_MS);
      if (stale) due.push(t);
    }
    if (!due.length) return;
    const refs = new Set<string>(), detail = new Set<string>();
    for (const t of due) for (const r of t.info?.links?.prs ?? []) { refs.add(r); if (t.ghWantMerge) detail.add(r); }
    this.ghReading = true;
    for (const t of due) t.ghTriedAt = now;
    const at = new Date(now).toISOString();
    const read = this.deps.readPrs ? this.deps.readPrs([...refs], [...detail]) : Promise.reject(new Error('GitHub is not connected'));
    void read.then((answers) => {
      this.ghError = null;
      for (const t of due) {
        if (!t.gh || this.tickets.get(t.ticketId) !== t) continue;
        const was = new Map(t.gh.prs.map((p) => [p.ref, p])), prs: PrSnapshot[] = [], missing: string[] = [];
        for (const ref of t.info?.links?.prs ?? []) {
          const a = answers.get(ref);
          if (!a) { missing.push(ref); continue; }
          const [repo = '', n = '0'] = ref.split('#');
          const unknown = a.state === 'OPEN' && (a.mergeable === 'UNKNOWN' || a.mergeStateStatus === 'UNKNOWN');
          prs.push({ ref, repo, number: Number(n), state: a.state, isDraft: a.isDraft, ciStatus: a.ciStatus,
            ...(a.mergeable ? { mergeable: a.mergeable } : {}), ...(a.mergeStateStatus ? { mergeStateStatus: a.mergeStateStatus } : {}),
            ...(unknown ? { unknownSince: was.get(ref)?.unknownSince ?? at } : {}) });
        }
        t.gh = missing.length
          ? { status: 'error', readAt: at, error: `GitHub did not answer for ${missing.join(', ')}`, prs, detail: !!t.ghWantMerge }
          : { status: 'ok', readAt: at, prs, detail: !!t.ghWantMerge };
      }
    }).catch((err) => {
      const error = err instanceof Error ? err.message : String(err);
      this.ghError = { error, at };
      this.deps.logger.warn('Factory: could not read pull requests on GitHub', { error });
      for (const t of due) if (t.gh && this.tickets.get(t.ticketId) === t) t.gh = { ...t.gh, status: 'error', error };
    }).finally(() => { this.ghReading = false; });
  }

  // ---------- arms ----------

  /* an arm alone knows how long a ticket has waited: it reads it where it stands, a toll reads it as it goes by */
  private armVerdict(arm: Machine, t: Ticket): Verdict { return this.verdict(conditionsOf(arm.spec as ArmSpec), t, true, t.s.since); }

  /**
   * An arm with no condition is the "otherwise" of its source: it leaves alone what a conditional neighbour is after.
   * While any conditional arm of the same source cannot tell yet (GitHub has not answered), no arm of that source
   * takes the ticket: where it goes does not depend on which answer comes first.
   */
  private wants(arm: Machine, t: Ticket): boolean {
    const spec = arm.spec as ArmSpec;
    const others = (arm.src ? arm.src.takers : []).filter((o) => o !== arm && isConditional(o.spec as ArmSpec));
    const mine = isConditional(spec) ? this.armVerdict(arm, t) : 'yes';
    if (mine === 'no') return false;
    const theirs = others.map((o) => this.armVerdict(o, t));
    if (mine === 'unknown' || theirs.includes('unknown')) return false;
    return isConditional(spec) || !theirs.includes('yes');
  }

  /** Whether the arms that take from a machine are waiting on GitHub for this ticket: it is then held where it is. */
  private armsWait(m: Machine, t: Ticket): boolean {
    return m.takers.some((a) => isConditional(a.spec as ArmSpec) && this.armVerdict(a, t) === 'unknown');
  }

  /** A ticket that is done in a station stays in view a moment before an arm takes it, however fast the station was. */
  private rested(t: Ticket): boolean { return this.restMs <= 0 || this.now() - Date.parse(t.s.since) >= this.restMs; }

  private pickFor(arm: Machine): Ticket | null {
    const s = arm.src, spec = arm.spec as ArmSpec;
    if (!s) {
      const x = spec.x - DX[spec.dir], y = spec.y - DY[spec.dir];
      for (const t of this.tickets.values()) if (t.s.phase === 'loose' && t.s.x === x && t.s.y === y && this.wants(arm, t)) return t;
      return null;
    }
    if (s.spec.kind === 'belt') return s.item && this.wants(arm, s.item) ? s.item : null;
    if (s.spec.kind === 'station') return this.inside(s).find((t) => ((t.s.phase === 'out' && this.rested(t)) || (t.s.phase === 'question' && takesQuestions(spec))) && this.wants(arm, t)) ?? null;
    if (s.spec.kind === 'zone' || s.spec.kind === 'desk' || s.spec.kind === 'intake' || s.spec.kind === 'scheduler' || s.spec.kind === 'webhook' || s.spec.kind === 'github') {
      /* released by an arm picked by hand: that arm takes it, whatever its conditions, and no other; gone from the floor, the pick is forgotten */
      const picked = (t: Ticket) => (t.s.releasedTo && s.takers.some((a) => a.spec.id === t.s.releasedTo) ? t.s.releasedTo : null);
      return this.inside(s).find((t) => t.s.released && (picked(t) ? picked(t) === spec.id : this.wants(arm, t))) ?? null;
    }
    /* out of an arrival only: what is in a departure is on its way somewhere else */
    if (s.spec.kind === 'teleporter') return s.spec.role === 'arrival' && s.item && this.ported(s.item) && this.wants(arm, s.item) ? s.item : null;
    return null;
  }

  private updateArm(a: Machine, dt: number): void {
    const spec = a.spec as ArmSpec, step = (dt / this.armSwing) * (spec.fast ? FAST_ARM : 1);
    if (a.armState === 'carry' && a.item) {
      a.armP = Math.min(1, a.armP + step); a.item.s.p = a.armP;
      if (a.armP < 1) return;
      if (a.dst ? !this.canTake(a.dst, spec.dir) : false) return;
      const t = a.item; a.item = null; a.armState = 'back';
      /* dropped on a bridge, a ticket crosses it the way the arm points */
      if (a.dst?.spec.kind === 'bridge') this.accept(a.dst, t, DX[spec.dir], DY[spec.dir], 0.5);
      else if (a.dst) this.accept(a.dst, t);
      else { t.machineId = null; t.s.phase = 'loose'; t.s.x = spec.x + DX[spec.dir]; t.s.y = spec.y + DY[spec.dir]; this.dirty.add(t.ticketId); }
    } else if (a.armState === 'back' || (a.armState === 'carry' && !a.item)) { a.armP -= step; if (a.armP <= 0) { a.armP = 0; a.armState = 'rest'; } }
    else {
      if (a.dst && !this.canTake(a.dst, spec.dir)) return;
      const pick = this.pickFor(a);
      if (!pick) return;
      this.detach(pick);
      a.item = pick; a.armState = 'carry'; a.armP = 0;
      pick.machineId = spec.id; pick.s.phase = 'arm'; pick.s.p = 0; pick.s.x = spec.x; pick.s.y = spec.y;
      this.dirty.add(pick.ticketId);
    }
  }

  // ---------- belts ----------

  private updateBelt(b: Machine, dt: number): void {
    const t = b.item, spec = b.spec as BeltSpec;
    if (spec.toll) this.updateTollArm(b, spec.toll.out, dt);
    if (!t) return;
    /* under a gantry it stops in the middle of the tile until what the gantry changes is written on it */
    const gated = spec.set !== undefined && !this.underGantry(b, t);
    /* an arm that wants this ticket gets it: the belt holds it in the middle of the tile */
    /* a toll then tests it: what it rejects stays in the middle too, until the toll's arm is free to take it */
    /* reject mode: one condition that holds rejects; pass mode: all must hold, or it is rejected. Not known yet: it waits there */
    const toll: Verdict = !spec.toll || gated || t.s.p > 0.5 ? 'no'
      : spec.toll.mode === 'pass' ? ({ yes: 'no', no: 'yes', unknown: 'unknown' } as const)[this.verdict(spec.toll.when, t, true)]
      : this.verdict(spec.toll.when, t, false);
    const rejected = toll === 'yes';
    const held = gated || rejected || toll === 'unknown' || this.armsWait(b, t) || b.takers.some((a) => this.wants(a, t));
    t.s.p = Math.min(t.s.p + BELT_SPEED * (spec.fast ? FAST_BELT : 1) * dt, held && t.s.p <= 0.5 ? 0.5 : 1);
    if (rejected && spec.toll) {
      if (t.s.p < 0.5 || b.armState !== 'rest') return;
      const dst = this.at(spec.x + DX[spec.toll.out], spec.y + DY[spec.toll.out]);
      if (dst && !this.canTake(dst, spec.toll.out)) return;             // nowhere to put it yet: it waits, and so does the line
      b.item = null; b.item2 = t; b.armState = 'carry'; b.armP = 0;
      t.s.phase = 'arm'; t.s.p = 0; this.dirty.add(t.ticketId);
      return;
    }
    if (t.s.p < 1) return;
    const n = this.at(spec.x + DX[spec.dir], spec.y + DY[spec.dir]);
    if (this.hand(n, t, DX[spec.dir], DY[spec.dir])) b.item = null;
  }

  /** The arm of a toll: it carries what was rejected from the middle of the belt to the tile beside it, then comes back. Shorter than an arm, so quicker. */
  private updateTollArm(b: Machine, out: 0 | 1 | 2 | 3, dt: number): void {
    const step = dt / (this.armSwing * TOLL_SWING);
    if (b.armState === 'carry' && b.item2) {
      b.armP = Math.min(1, b.armP + step); b.item2.s.p = b.armP;
      if (b.armP < 1) return;
      const dst = this.at(b.spec.x + DX[out], b.spec.y + DY[out]);
      if (dst && !this.canTake(dst, out)) return;
      const t = b.item2; b.item2 = null; b.armState = 'back';
      if (dst?.spec.kind === 'bridge') this.accept(dst, t, DX[out], DY[out], 0.5);
      else if (dst) this.accept(dst, t);
      else { t.machineId = null; t.s.phase = 'loose'; t.s.x = b.spec.x + DX[out]; t.s.y = b.spec.y + DY[out]; this.dirty.add(t.ticketId); }
    } else if (b.armState !== 'rest') { b.armP -= step; if (b.armP <= 0) { b.armP = 0; b.armState = 'rest'; } }
  }

  /** How long a gantry waits before it tries again to write what it could not. */
  private static readonly GATE_RETRY_MS = 5000;

  /**
   * A ticket under a Set gantry. Returns true once the gantry is done with it. What the gantry changes is applied
   * to the engine's own copy and written on the ticket; the ticket only goes on once that write is confirmed, and
   * what the engine knows of it is then read again, so that whatever looks at the ticket next (an arm, a toll) sees
   * what was written and nothing older. `released` marks a ticket the gantry has already dealt with: a restart of
   * the server does not count it twice.
   */
  private underGantry(b: Machine, t: Ticket): boolean {
    if (t.s.released) return true;
    if (t.s.p < 0.5 || b.gate === 'writing') return false;
    if (b.gate === 'failed' && this.now() < b.gateRetryAt) return false;
    const done = () => { b.gate = 'idle'; t.s.released = true; if (t.s.note) t.s.note = ''; this.dirty.add(t.ticketId); };
    const spec = b.spec as BeltSpec, ops = spec.set ?? [];
    /* what a gantry sets are a ticket's fields: an item goes under it untouched */
    if (!t.info || !ops.length || t.item) { done(); return true; }
    const before = t.info, { info, change } = applyOps(before, ops);
    if (!change) { done(); return true; }
    if (!this.deps.applyChange) { t.info = info; done(); return true; }
    b.gate = 'writing'; t.info = info;
    const here = () => b.item === t && this.tickets.get(t.ticketId) === t;
    void this.deps.applyChange(t.ticketId, change)
      .then(async () => { const fresh = await this.deps.loadTicket(t.ticketId).catch(() => null); if (fresh) t.info = fresh; if (here()) done(); else b.gate = 'idle'; })
      .catch((err) => {
        /* nothing was written: what the engine knows goes back to what it was, and the gantry tries again in a moment */
        if (t.info === info) t.info = before;
        if (!here()) { b.gate = 'idle'; return; }
        b.gate = 'failed'; b.gateRetryAt = this.now() + FactoryEngine.GATE_RETRY_MS;
        t.s.note = 'The gantry could not write on the ticket: it tries again'; this.dirty.add(t.ticketId);
        this.deps.logger.warn('Factory: a gantry could not write on a ticket', { ticketId: t.ticketId, error: err instanceof Error ? err.message : String(err) });
      });
    return false;
  }

  /** Pass a ticket travelling in a direction to the next tile, if that tile can take it now. */
  private hand(n: Machine | null, t: Ticket, fx: number, fy: number): boolean {
    if (!n) return false;
    if (n.spec.kind === 'belt') { if (n.item) return false; this.accept(n, t, fx, fy, 0); return true; }
    if (n.spec.kind === 'bridge') { if (fx !== 0 ? n.item : n.item2) return false; this.accept(n, t, fx, fy, 0); return true; }
    if ((isBox(n) || n.spec.kind === 'teleporter') && this.canTake(n)) { this.accept(n, t); return true; }
    return false;
  }

  /**
   * Whether the lane of a bridge that a ticket crosses in a direction is a fast one. A bridge has no speed of its own:
   * a lane goes at the speed of the belt that feeds it, the one before the run of bridges the ticket is crossing; fed
   * by an arm (no belt before it), at the speed of the belt it leads to.
   */
  private fastLane(m: Machine, fx: number, fy: number): boolean {
    const end = (sx: number, sy: number): Machine | null => {
      let x = m.spec.x + sx, y = m.spec.y + sy, n = this.at(x, y), guard = 0;
      while (n && n.spec.kind === 'bridge' && guard++ < 2000) { x += sx; y += sy; n = this.at(x, y); }
      return n;
    };
    const along = (n: Machine | null): BeltSpec | null => (n && n.spec.kind === 'belt' && DX[n.spec.dir] === fx && DY[n.spec.dir] === fy ? n.spec : null);
    const before = along(end(-fx, -fy));
    return before ? before.fast === true : along(end(fx, fy))?.fast === true;
  }

  /** A bridge carries each of its two tickets straight across, whatever the other lane does. */
  private updateBridge(m: Machine, dt: number): void {
    for (const lane of ['item', 'item2'] as const) {
      const t = m[lane];
      if (!t) continue;
      t.s.p = Math.min(1, t.s.p + BELT_SPEED * (this.fastLane(m, t.s.fx, t.s.fy) ? FAST_BELT : 1) * dt);
      if (t.s.p < 1) continue;
      const { fx, fy } = t.s;
      m[lane] = null;
      if (!this.hand(this.at(m.spec.x + fx, m.spec.y + fy), t, fx, fy)) m[lane] = t;
    }
  }

  // ---------- stations and zones ----------

  private runningCount(): number { let n = this.outsideRuns; for (const t of this.tickets.values()) if (t.s.phase === 'running') n++; return n; }

  /**
   * Room for one more run, as a Scheduler asks before it starts one (its runs count in the floor's limits as a station's
   * do): null when there is, otherwise why not, in a few words.
   */
  roomForRun(opts: { hourly?: boolean } = {}): { reason: 'halted' | 'hour' | 'concurrent'; text: string; limit: number; used: number } | null {
    const s = this.floor.settings;
    if (s.halted) return { reason: 'halted', text: 'Factory halted', limit: 0, used: 0 };
    const hour = this.allRunsLastHour();
    if (opts.hourly !== false && hour >= s.maxRunsPerHour) return { reason: 'hour', text: `Floor limit: ${s.maxRunsPerHour} runs an hour`, limit: s.maxRunsPerHour, used: hour };
    const running = this.allRunning();
    if (running >= s.maxConcurrentRuns) return { reason: 'concurrent', text: `Floor limit: ${s.maxConcurrentRuns} runs at once`, limit: s.maxConcurrentRuns, used: running };
    return null;
  }
  /** A run that is no station's (a Scheduler's) starts, or ends: it counts in the floor's limits while it runs. */
  outsideRunStarted(): void { this.outsideRuns++; this.runStarts.push(this.now()); }
  outsideRunEnded(): void { this.outsideRuns = Math.max(0, this.outsideRuns - 1); }
  /** The runs in flight here with no ticket (a Scheduler's): what a floor's count adds to its tickets at work. */
  outsideRunning(): number { return this.outsideRuns; }
  /** The floor's id, read without building a snapshot (the snapshot asks the Scheduler for its views, which need this id). */
  floorId(): string { return this.floor.id; }
  /** The Schedulers of the floor, as the layout has them. */
  schedulers(): SchedulerSpec[] { return this.ready ? this.machines.filter((m) => m.spec.kind === 'scheduler').map((m) => m.spec as SchedulerSpec) : []; }
  /** The GitHub Intakes of the floor, as the layout has them. */
  githubIntakes(): GithubIntakeSpec[] { return this.ready ? this.machines.filter((m) => m.spec.kind === 'github').map((m) => m.spec as GithubIntakeSpec) : []; }
  /** The tickets waiting on a machine's dock (a Scheduler's, a desk's). */
  waitingOn(machineId: string): number { let n = 0; for (const t of this.tickets.values()) if (t.machineId === machineId) n++; return n; }
  /** What the page is told of each Scheduler beside the layout (`scheduler.ts`); set once the Scheduler service exists. */
  schedulerViews: (() => Record<string, unknown>) | null = null;

  private runsLastHour(): number {
    const cutoff = this.now() - HOUR_MS;
    while (this.runStarts.length && this.runStarts[0]! < cutoff) this.runStarts.shift();
    return this.runStarts.length;
  }
  /** This floor's own runs in flight and started this last hour: what the factory adds up over its floors. */
  ownRunning(): number { return this.ready ? this.runningCount() : 0; }
  ownRunsLastHour(): number { return this.ready ? this.runsLastHour() : 0; }
  /** The same over the whole factory: the limits and the emergency stop are the factory's, whatever the floor. */
  private allRunning(): number { return this.deps.factory ? this.deps.factory.running() : this.runningCount(); }
  private allRunsLastHour(): number { return this.deps.factory ? this.deps.factory.runsLastHour() : this.runsLastHour(); }

  private updateStation(m: Machine): void {
    const spec = m.spec as StationSpec;
    if (spec.exec === 'dispatch') { this.updateDispatch(m); return; }
    if (spec.exec === 'human_gate' || spec.exec === 'native') return;
    const inside = this.inside(m);
    let running = inside.filter((t) => t.s.phase === 'running').length;
    /* the floor's counts are taken once, at the first ticket that waits, and kept up as runs start: not once per ticket */
    let hour = -1, all = -1;
    for (const t of inside) {
      if (t.s.phase !== 'wait') continue;
      const s = this.floor.settings;
      if (hour < 0) { hour = this.allRunsLastHour(); all = this.allRunning(); }
      const gap = setupGap(spec);
      const note = gap ? `${spec.name || 'The station'} is not set up (${gap}): it starts nothing until it is`
        : this.agentRunOf(t) ? 'An agent launched by hand works on it: the station waits for it to finish'
        : spec.exec === 'jev' && this.deps.jevReady && !this.deps.jevReady() ? NO_JEV_KEY
        : spec.off ? `${spec.name || 'The station'} is switched off`
        : running >= spec.cap ? `${spec.name || 'The station'} works on ${spec.cap} at once`
        : hour >= s.maxRunsPerHour ? `Limit of ${s.maxRunsPerHour} runs per hour reached: the Factory waits`
        : all >= s.maxConcurrentRuns ? `${s.maxConcurrentRuns} Factory runs already in flight` : '';
      if (note) { if (t.s.note !== note) { t.s.note = note; this.dirty.add(t.ticketId); } continue; }
      this.startRun(m, t); running++; hour++; all++;
    }
  }

  /**
   * The agent run launched by hand on a ticket, if one runs: an execution on it that is not its station's own run.
   * Two can run at once (a mention, then a panel): the oldest stands for them.
   */
  private agentRunOf(t: Ticket): FactoryAgentRun | null {
    /* its station runs it: whatever runs on it then is that run's (a skill or a panel says its executions only at the end) */
    if (t.s.phase === 'running') return null;
    const runs = this.deps.agentRuns?.(t.ticketId);
    if (!runs?.length) return null;
    const own = new Set<string>();
    for (const r of this.openRuns.values()) if (r.ticketId === t.ticketId && r.executionId) own.add(r.executionId);
    return runs.filter((r) => !own.has(r.executionId)).sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0] ?? null;
  }

  private startRun(m: Machine, t: Ticket): void {
    const spec = m.spec as StationSpec;
    t.s.phase = 'running'; t.s.note = ''; this.dirty.add(t.ticketId);
    t.runStartedAt = new Date(this.now()).toISOString();
    this.runStarts.push(this.now());
    const run = this.openRun(spec, t, 'running');
    this.openRuns.set(run.id, run);
    /* where each outcome leads, so the agent is told what its answer does */
    const targets: Record<string, string> = {};
    for (const o of spec.outcomes) {
      const arm = m.takers.find((a) => acceptsOutcome(a.spec as ArmSpec, o)) ?? m.takers.find((a) => !isConditional(a.spec as ArmSpec));
      const dest = arm ? this.leadsTo(arm.dst, (arm.spec as ArmSpec).dir) : null;
      targets[o] = dest?.spec.name || (dest ? dest.spec.kind : 'nowhere yet');
    }
    const started = (executionId: string) => { run.executionId = executionId; this.saveRun(run); };
    /* an item is its brief: what it is, and what stations said about it before */
    const going = t.item
      ? Promise.all([this.deps.store.listItemRuns(t.ticketId).catch(() => []), this.deps.store.getItemBody(t.ticketId).catch(() => null), this.read(t.item!)])
        .then(([earlier, kept, reading]) => this.deps.runner.run(spec, t.ticketId, run.id, targets, started, {
          item: t.item!, earlier: earlier.filter((r) => r.id !== run.id), body: reading?.body ?? kept, conversation: reading?.conversation ?? [],
        }))
      : this.deps.runner.run(spec, t.ticketId, run.id, targets, started);
    /* how the run ended, for the page: told in the same patch as the ticket being done or failed */
    const startedAt = Date.parse(t.runStartedAt);
    const ended = (ok: boolean, finishedAt: number, costUsd: number | null) => { t.lastRun = { machineId: spec.id, ok, ms: Math.max(0, finishedAt - startedAt), costUsd }; };
    void going
      .then(async (res) => {
        const finishedAt = this.now();
        const costUsd = (res.status === 'completed' || res.status === 'failed') && !res.born?.length ? await this.runCost(res.executionId ?? run.executionId) : null;
        this.spent(spec.id, res.executionId ?? run.executionId, costUsd);
        this.openRuns.delete(run.id);
        run.finishedAt = new Date(finishedAt).toISOString(); run.executionId = res.executionId ?? run.executionId; run.error = res.error;
        if ('reply' in run) { run.reply = res.reply ?? null; run.deliverableId = res.deliverableId ?? null; }
        /* a splitter replaced the ticket: it is cancelled wherever it stands now, and what was made of it is born here */
        if (res.status === 'completed' && res.born?.length) {
          run.status = 'completed'; run.outcome = res.outcome; this.saveRun(run);
          void this.replace(t, m, res.born, res.outcome);
          return;
        }
        const still = this.tickets.get(t.ticketId) === t && t.machineId === spec.id && t.s.runId === run.id;
        if (!still) { run.status = res.status === 'failed' ? 'failed' : 'interrupted'; this.saveRun(run); return; }
        if (res.verdict) run.verdict = res.verdict;
        if (res.status === 'completed' && res.tags?.length) {
          /* what the station concluded is written before the ticket may leave: the arm that takes it reads it */
          const done = () => { run.status = 'completed'; run.outcome = res.outcome; this.saveRun(run); if (this.tickets.get(t.ticketId) === t && t.s.runId === run.id) { ended(true, finishedAt, costUsd); t.s.phase = 'out'; t.s.outcome = res.outcome; t.s.since = new Date(this.now()).toISOString(); this.dirty.add(t.ticketId); } };
          void this.writeTags(t, res.tags).then(done, (err) => {
            run.status = 'failed'; run.error = `Its tags could not be written: ${err instanceof Error ? err.message : String(err)}`; this.saveRun(run);
            if (this.tickets.get(t.ticketId) === t && t.s.runId === run.id) { ended(false, finishedAt, costUsd); t.s.phase = 'failed'; t.s.note = run.error; this.dirty.add(t.ticketId); }
          });
          return;
        }
        if (res.status === 'completed') { ended(true, finishedAt, costUsd); run.status = 'completed'; run.outcome = res.outcome; t.s.phase = 'out'; t.s.outcome = res.outcome; t.s.since = run.finishedAt; }
        else if (res.status === 'question') { run.status = 'question'; t.s.phase = 'question'; t.s.outcome = QUESTION_OUTCOME; t.s.note = t.item ? 'The agent asked a question: read it on the item, then run it again or send it on' : 'The agent asked a question in the ticket thread'; }
        else { ended(false, finishedAt, costUsd); run.status = 'failed'; t.s.phase = 'failed'; t.s.note = res.error ?? 'The run failed'; }
        this.saveRun(run); this.dirty.add(t.ticketId);
      })
      .catch((err) => {
        this.openRuns.delete(run.id);
        run.status = 'failed'; run.error = err instanceof Error ? err.message : String(err); run.finishedAt = new Date(this.now()).toISOString(); this.saveRun(run);
        if (this.tickets.get(t.ticketId) === t && t.s.runId === run.id) { ended(false, this.now(), null); t.s.phase = 'failed'; t.s.note = run.error; this.dirty.add(t.ticketId); }
      });
  }

  /**
   * What a run's execution cost, read before its ticket is let out so the page has it when the run ends. Never longer
   * than `RUN_COST_WAIT_MS`, never a failure: past it, or when the read fails, it is not known (null).
   */
  /**
   * A run of this floor ended: say what it cost, once known and when it is something. `known` spares the read when the
   * caller already has it. Never a failure: a cost not told is found at the next read of the totals.
   */
  spent(machineId: string, executionId: string | null, known?: number | null): void {
    if (!this.deps.spent) return;
    void (known != null ? Promise.resolve(known) : this.runCost(executionId)).then((costUsd) => {
      if (costUsd && costUsd > 0) this.deps.spent!({ machineId, costUsd, at: new Date(this.now()).toISOString() });
    }).catch(() => undefined);
  }
  private async runCost(executionId: string | null): Promise<number | null> {
    const read = this.deps.runCost;
    if (!executionId || !read) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), RUN_COST_WAIT_MS); });
    try {
      const cost = await Promise.race([read(executionId).catch(() => null), late]);
      return typeof cost === 'number' && Number.isFinite(cost) ? cost : null;
    } finally { clearTimeout(timer); }
  }

  /**
   * A splitter made tickets of one: the one it ran on leaves the floor (it is cancelled, plain Fleex keeps it), and
   * those it made are born in the station, done, with what the splitter concluded: its arms send them on. A station
   * removed meanwhile: they are born in Inbound.
   */
  private async replace(origin: Ticket, m: Machine, born: string[], outcome: string): Promise<void> {
    if (this.tickets.get(origin.ticketId) === origin) {
      this.detach(origin); this.tickets.delete(origin.ticketId); this.dirty.delete(origin.ticketId);
      await this.deps.store.removeTicket(origin.ticketId).catch((err) => this.deps.logger.warn('Factory: could not take a split ticket off the floor', { ticketId: origin.ticketId, error: String(err) }));
    }
    const here = this.byId.get(m.spec.id) === m;
    for (const ticketId of born) {
      try {
        if (this.tickets.has(ticketId)) continue;
        if (!here) { await this.transfer(ticketId); continue; }
        const info = await this.deps.loadTicket(ticketId);
        if (!info) continue;
        const nowIso = new Date(this.now()).toISOString();
        const t: Ticket = { ticketId, machineId: m.spec.id, createdAt: nowIso, info, s: { ...this.looseState(), x: m.spec.x, y: m.spec.y, phase: 'out', outcome } };
        this.tickets.set(ticketId, t); this.dirty.add(ticketId);
      } catch (err) { this.deps.logger.warn('Factory: could not put a ticket born of a split on the floor', { ticketId, error: String(err) }); }
    }
    await this.flush().catch(() => undefined);
  }

  /**
   * Set `key:value` tags on a ticket (by the ordinary path, then read again) or on an item (its own row), each
   * replacing what its key had. Resolves once whatever reads the ticket next will see them.
   */
  private async writeTags(t: Ticket, tags: readonly string[]): Promise<void> {
    const before = t.info?.tags ?? [];
    let next: readonly string[] = before;
    for (const tag of tags) next = applyTag(next, 'set', tag);
    if (next === before) return;
    if (t.item) {
      t.item = { ...t.item, tags: [...next], updatedAt: new Date(this.now()).toISOString() }; t.info = itemInfo(t.item);
      await this.deps.store.saveItem(t.item);
      return;
    }
    if (!this.deps.applyChange) { if (t.info) t.info = { ...t.info, tags: [...next] }; return; }
    await this.deps.applyChange(t.ticketId, { fields: { tags: [...next] } });
    const fresh = await this.deps.loadTicket(t.ticketId).catch(() => null);
    if (fresh) t.info = fresh; else if (t.info) t.info = { ...t.info, tags: [...next] };
  }

  /** The first machine a belt leads to, following the belts as they point. */
  private leadsTo(m: Machine | null, dir: number = 0): Machine | null {
    let guard = 0;
    while (m && (m.spec.kind === 'belt' || m.spec.kind === 'bridge') && guard++ < 5000) {
      if (m.spec.kind === 'belt') dir = m.spec.dir;
      m = this.at(m.spec.x + DX[dir as 0], m.spec.y + DY[dir as 0]);
    }
    return m && m.spec.kind !== 'belt' && m.spec.kind !== 'bridge' ? m : null;
  }

  private updateZone(m: Machine): void {
    const spec = m.spec as ZoneSpec;
    if (spec.release === 'batch' || this.lots.has(spec.id)) { this.updateBatch(m); return; }
    if (spec.release !== 'auto') return;
    /* an agent half written would fail every ticket in turn: nothing is let out until it is set up (a human's Release still fails at once, saying why) */
    if (spec.onRelease && zoneGap(spec)) return;
    if (spec.hours && !isOpen(spec.hours, spec.timezone || 'UTC', this.now())) return;   // closed: its tickets stay (a human's release() is not held by the grid)
    const inside = this.inside(m);
    /* what an arm of this zone would take: a ticket none of them wants is not let out, and holds no one back */
    const taken = (t: Ticket) => !m.takers.length || m.takers.some((a) => this.wants(a, t));
    if (inside.some((t) => t.s.released && taken(t))) return;       // one at a time: the arm takes it, then the next one is let out
    /* with an agent, a ticket whose run is ahead is still on its way out; one whose run failed is set aside and holds no one back */
    if (inside.some((t) => { const r = this.releaseRuns.get(t.ticketId); return !!r && r.status !== 'failed'; })) return;
    const next = inside.find((t) => !t.s.released && !this.releaseRuns.has(t.ticketId) && taken(t));
    if (!next) return;
    this.letOut(m, next);
  }

  /**
   * A zone lets a ticket out: at once, or, when the zone runs its agent on each ticket it lets out (any release but
   * `batch`), once that run is done (`updateReleaseRuns`). The arm picked by hand, if any, is kept on the ticket meanwhile.
   */
  private letOut(m: Machine, t: Ticket): void {
    const spec = m.spec as ZoneSpec;
    if (spec.kind !== 'zone' || spec.release === 'batch' || !spec.onRelease) { t.s.released = true; this.dirty.add(t.ticketId); return; }
    const kept = this.releaseRuns.get(t.ticketId);
    /* a run asked for in the zone it was moved from is over; one failed here is run again from its first try (a human's Release is a Retry) */
    if (kept && kept.machineId !== spec.id) this.dropLot(kept);
    else if (kept) { if (kept.status === 'failed') this.reopenRun(kept); return; }
    const row = this.newLotRow(spec, 'release', [t.ticketId], null);
    this.releaseRuns.set(t.ticketId, row);
    this.writeNewLot(row, () => { if (this.releaseRuns.get(t.ticketId) === row) this.releaseRuns.delete(t.ticketId); });
  }

  // ---------- lots ----------

  private saveLot(lot: FactoryLotRow): void {
    void this.deps.lots?.saveLot({ ...lot }).catch((err) => this.deps.logger.warn('Factory: could not save a lot', { lotId: lot.id, error: String(err) }));
  }

  /** The slots of a batch zone around now: read again when the next green one came, a minute went by, or its slots or hours changed. */
  private slotsOf(spec: ZoneSpec): { lastGreen: number | null; lastRed: number | null; nextGreen: number | null } {
    const slots = spec.batch?.slots, tz = spec.timezone || 'UTC', key = JSON.stringify([slots ?? null, spec.hours ?? null, tz]), now = this.now();
    const kept = this.lotSlots.get(spec.id);
    if (kept && kept.key === key && now >= kept.readAt && now - kept.readAt < 60_000 && (kept.nextGreen === null || now < kept.nextGreen)) return kept;
    const lastGreen = slots?.length ? lastGreenSlot(slots, spec.hours, tz, now) : null;
    const lastRed = slots?.length ? lastRedSlot(slots, spec.hours, tz, now) : null;
    const nextGreen = slots?.length ? nextGreenSlot(slots, spec.hours, tz, now) : null;
    const read = { key, lastGreen, lastRed, nextGreen, readAt: now };
    this.lotSlots.set(spec.id, read);
    return read;
  }

  /** What stands in a zone and was not let out, oldest first: what its next lot is made of. */
  private waitingIn(m: Machine): Ticket[] { return this.inside(m).filter((t) => !t.s.released); }

  /**
   * Form a lot of these tickets, now: the list is written down in the same instant it was read, and nothing is done on
   * the lot until the storage holds it. If the storage refuses (another instance formed one for this zone), it is let go.
   */
  private openLot(m: Machine, due: { trigger: FactoryLotRow['trigger']; ticketIds: string[]; dueAt: string | null }): FactoryLotRow {
    const spec = m.spec as ZoneSpec;
    const lot = this.newLotRow(spec, due.trigger, due.ticketIds, due.dueAt);
    this.lots.set(spec.id, lot);
    this.writeNewLot(lot, () => { if (this.lots.get(spec.id) === lot) this.lots.delete(spec.id); });
    return lot;
  }

  private newLotRow(spec: ZoneSpec, trigger: FactoryLotRow['trigger'], ticketIds: string[], dueAt: string | null): FactoryLotRow {
    return {
      id: randomUUID(), floorId: this.floor.id, machineId: spec.id, machineName: spec.name ?? '', trigger, status: 'open',
      ticketIds: [...ticketIds], dueAt, attempts: 0, createdAt: new Date(this.now()).toISOString(), startedAt: null, finishedAt: null, executionId: null, error: null, reply: null,
    };
  }

  /** Write a new lot (or a ticket's run); nothing is done on it until the storage holds it, and it is let go if refused. */
  private writeNewLot(lot: FactoryLotRow, letGo: () => void): void {
    if (!this.deps.lots) return;
    this.lotsUnsaved.add(lot.id);
    void this.deps.lots.saveLot({ ...lot }).then(() => { this.lotsUnsaved.delete(lot.id); }, (err) => {
      this.lotsUnsaved.delete(lot.id);
      letGo();
      this.deps.logger.warn('Factory: could not write a lot, it is let go', { machineId: lot.machineId, trigger: lot.trigger, error: String(err) });
    });
  }

  /** Whether a lot (or a ticket's run) is still the one the engine holds: once closed, what its run says moves nothing. */
  private held(lot: FactoryLotRow): boolean {
    return lot.trigger === 'release' ? this.releaseRuns.get(lot.ticketIds[0] ?? '') === lot : this.lots.get(lot.machineId) === lot;
  }

  /** The tickets of a lot that still stand in its zone, not let out: what its run is given, and what leaves with it. */
  private membersOf(lot: FactoryLotRow): Ticket[] {
    const out: Ticket[] = [];
    for (const id of lot.ticketIds) { const t = this.tickets.get(id); if (t && t.machineId === lot.machineId && !t.s.released) out.push(t); }
    return out;
  }

  /**
   * A lot is over: its tickets, and only they, are let out (unless it is closed without), and the zone may form the next.
   * The same for a ticket's run: the ticket leaves (by the arm picked by hand, if any), or stays where it is.
   */
  private closeLot(lot: FactoryLotRow, release: boolean): void {
    if (release) {
      const members = this.membersOf(lot);
      for (const t of members) { t.s.released = true; this.dirty.add(t.ticketId); }
      if (lot.trigger !== 'release') this.lastLots.set(lot.machineId, { at: new Date(this.now()).toISOString(), tickets: members.length });
    }
    /* its history must not say it let them out: it was dropped (a ticket moved, the zone changed mode or was removed) */
    else lot.error ??= 'Closed without letting its tickets out';
    lot.status = 'done'; lot.finishedAt = new Date(this.now()).toISOString();
    this.saveLot(lot);
    if (lot.trigger === 'release') { const id = lot.ticketIds[0] ?? ''; if (this.releaseRuns.get(id) === lot) this.releaseRuns.delete(id); }
    else if (this.lots.get(lot.machineId) === lot) this.lots.delete(lot.machineId);
    this.lotRetryAt.delete(lot.id);
  }

  /** Closed without letting anything out; its run, if one is in flight, is stopped. */
  private dropLot(lot: FactoryLotRow): void {
    if (lot.status === 'running' && lot.executionId && this.deps.cancelExecution) void this.deps.cancelExecution(lot.executionId).catch(() => undefined);
    this.closeLot(lot, false);
  }

  private updateBatch(m: Machine): void {
    const spec = m.spec as ZoneSpec;
    let lot = this.lots.get(spec.id) ?? null;
    /* the zone no longer lets out by lots: what was frozen is given back to it as it was */
    if (spec.release !== 'batch') { if (lot && lot.status !== 'running') this.closeLot(lot, false); return; }
    if (!lot) {
      if (zoneGap(spec)) return;
      const due = dueLot(spec.batch, this.waitingIn(m).map((t) => ({ ticketId: t.ticketId, since: t.s.since })), isOpen(spec.hours, spec.timezone || 'UTC', this.now()), this.slotsOf(spec).lastGreen);
      if (!due) return;
      lot = this.openLot(m, due);
    }
    if (this.lotsUnsaved.has(lot.id) || lot.status !== 'open') return;
    const members = this.membersOf(lot), run = spec.onRelease;
    /* nothing to run, or no one left to run it on (they were taken out by hand): it leaves as it is */
    if (!run || !members.length) { this.closeLot(lot, true); return; }
    if (this.now() < (this.lotRetryAt.get(lot.id) ?? 0)) return;
    const gap = zoneGap(spec);
    if (gap || !this.deps.runLot) { lot.status = 'failed'; lot.error = gap ? `The zone is not set up: ${gap}` : 'Lots cannot run here'; this.saveLot(lot); return; }
    if (this.roomForRun()) return;
    this.startLot(spec, lot, members.map((t) => t.ticketId));
  }

  private startLot(spec: ZoneSpec, lot: FactoryLotRow, ticketIds: string[]): void {
    lot.status = 'running'; lot.attempts++; lot.startedAt = new Date(this.now()).toISOString(); lot.error = null; lot.executionId = null;
    this.saveLot(lot); this.outsideRunStarted();
    const fail = (error: string) => {
      lot.error = error;
      if (lot.attempts >= LOT_MAX_ATTEMPTS) lot.status = 'failed';
      else { lot.status = 'open'; this.lotRetryAt.set(lot.id, this.now() + (LOT_RETRY_MS[lot.attempts] ?? 120_000)); }
      this.saveLot(lot);
    };
    void this.deps.runLot!(spec, lot, ticketIds, (executionId) => { lot.executionId = executionId; this.saveLot(lot); })
      .then((res) => {
        lot.executionId = res.executionId ?? lot.executionId;
        this.spent(lot.machineId, lot.executionId);
        /* closed meanwhile (a human let it out, the zone was removed): what the run said is kept, nothing else moves */
        if (!this.held(lot)) { if (res.status === 'completed' && res.reply) { lot.reply = res.reply; this.saveLot(lot); } return; }
        if (res.status === 'completed') { lot.reply = res.reply; lot.error = null; this.closeLot(lot, true); }
        else fail(res.error ?? 'The run failed');
      }, (err) => { if (this.held(lot)) fail(err instanceof Error ? err.message : String(err)); })
      .finally(() => this.outsideRunEnded());
  }

  /** Lots whose zone is gone: closed, nothing let out (their tickets are wherever the removal put them). */
  private sweepLots(): void {
    for (const lot of [...this.lots.values()]) {
      const m = this.byId.get(lot.machineId);
      if ((!m || m.spec.kind !== 'zone') && lot.status !== 'running') this.closeLot(lot, false);
    }
  }

  /**
   * The runs of the tickets zones let out one by one: started in the order they were asked for, as the floor's limits
   * allow; tried again as a lot's are. The grid is not read: what was let out leaves, open or closed. A ticket that is
   * no longer in its zone, or a zone that no longer runs an agent on each ticket, closes its row and lets nothing out.
   */
  private updateReleaseRuns(): void {
    for (const [ticketId, row] of [...this.releaseRuns]) {
      const t = this.tickets.get(ticketId), m = this.byId.get(row.machineId), spec = m?.spec.kind === 'zone' ? m.spec : null;
      if (!t || !spec || t.machineId !== row.machineId || t.s.phase !== 'zone' || t.s.released || spec.release === 'batch' || !spec.onRelease) { this.dropLot(row); continue; }
      if (this.lotsUnsaved.has(row.id) || row.status !== 'open') continue;
      if (this.now() < (this.lotRetryAt.get(row.id) ?? 0)) continue;
      const gap = zoneGap(spec);
      if (gap || !this.deps.runLot) { row.status = 'failed'; row.error = gap ? `The zone is not set up: ${gap}` : 'Lots cannot run here'; this.saveLot(row); continue; }
      if (this.roomForRun()) continue;                              // no room: the rows behind are still looked at, to drop the stale ones
      this.startLot(spec, row, [ticketId]);
    }
  }

  private releaseRunOf(ticketId: string): FactoryLotRow {
    const row = this.releaseRuns.get(ticketId);
    if (!row) throw new FactoryError('This ticket has no run on its way out');
    return row;
  }

  /** A human runs again, from its first try, the run of a ticket that failed too often. */
  async retryReleaseRun(ticketId: string): Promise<void> {
    const row = this.releaseRunOf(ticketId);
    if (row.status !== 'failed') throw new FactoryError('This ticket\'s run is not waiting for you');
    this.reopenRun(row);
  }

  private reopenRun(row: FactoryLotRow): void { row.status = 'open'; row.attempts = 0; row.error = null; this.lotRetryAt.delete(row.id); this.saveLot(row); }

  /** A human lets a ticket out as it is, without its run, whatever that run's state: it failed, or is not wanted this time (one in flight is stopped). */
  async skipReleaseRun(ticketId: string): Promise<void> {
    const row = this.releaseRunOf(ticketId);
    if (row.status === 'running' && row.executionId && this.deps.cancelExecution) void this.deps.cancelExecution(row.executionId).catch(() => undefined);
    this.closeLot(row, true);
    await this.flush();
  }

  private batchZone(machineId: string): Machine {
    const m = this.byId.get(machineId);
    if (!m || m.spec.kind !== 'zone' || m.spec.release !== 'batch') throw new FactoryError('This is not a zone that lets out by lots');
    return m;
  }

  /** A human forms a lot now, of everything that waits in the zone, whatever its threshold and schedule say. */
  async formLot(machineId: string): Promise<void> {
    const m = this.batchZone(machineId);
    if (this.lots.has(machineId)) throw new FactoryError('This zone already has a lot open');
    const zs = m.spec as ZoneSpec, gap = zs.onRelease ? zoneGap(zs) : null;
    if (gap) throw new FactoryError(`The zone is not set up: ${gap}`);
    const waiting = this.waitingIn(m);
    if (!waiting.length) throw new FactoryError('Nothing waits in this zone');
    this.openLot(m, { trigger: 'manual', ticketIds: waiting.map((t) => t.ticketId), dueAt: null });
  }

  /** A human runs again the action of a lot that failed too often. */
  async retryLot(machineId: string): Promise<void> {
    this.batchZone(machineId);
    const lot = this.lots.get(machineId);
    if (!lot || lot.status !== 'failed') throw new FactoryError('This zone has no lot waiting for you');
    lot.status = 'open'; lot.attempts = 0; this.lotRetryAt.delete(lot.id); this.saveLot(lot);
  }

  /** A human lets a lot out as it is, without its action (it failed, or is not wanted this time). */
  async releaseLot(machineId: string): Promise<void> {
    const lot = this.lots.get(machineId);
    if (!lot) throw new FactoryError('This zone has no lot open');
    if (lot.status === 'running' && lot.executionId && this.deps.cancelExecution) void this.deps.cancelExecution(lot.executionId).catch(() => undefined);
    this.closeLot(lot, true);
    await this.flush();
  }

  /** Where each batch zone stands, as the page is told. */
  private lotViews(): Record<string, ZoneLotView> {
    const out: Record<string, ZoneLotView> = {};
    for (const m of this.machines) {
      if (m.spec.kind !== 'zone' || m.spec.release !== 'batch') continue;
      const lot = this.lots.get(m.spec.id), { nextGreen: next, lastRed, lastGreen } = this.slotsOf(m.spec), skipped = lastRed !== null && (lastGreen === null || lastRed > lastGreen) ? lastRed : null;
      out[m.spec.id] = {
        lot: lot ? { id: lot.id, status: lot.status, trigger: lot.trigger, ticketIds: lot.ticketIds, attempts: lot.attempts, createdAt: lot.createdAt, startedAt: lot.startedAt, error: lot.error, executionId: lot.executionId } : null,
        nextAt: next === null ? null : new Date(next).toISOString(),
        skippedAt: skipped === null ? null : new Date(skipped).toISOString(), last: this.lastLots.get(m.spec.id) ?? null, gap: zoneGap(m.spec),
      };
    }
    return out;
  }

  /** Whether each zone that has opening hours is open now, and when that changes; and, for any zone but a batch one, what it lacks to let out by itself. */
  private zoneViews(): Record<string, ZoneHoursView> {
    const out: Record<string, ZoneHoursView> = {}, now = this.now();
    for (const m of this.machines) {
      if (m.spec.kind !== 'zone') continue;
      /* a batch zone says what it lacks in its lot view; any other one here, even without hours */
      const gap = m.spec.release === 'batch' ? null : zoneGap(m.spec);
      if (!m.spec.hours && !gap) continue;
      const tz = m.spec.timezone || 'UTC', change = nextChange(m.spec.hours, tz, now);
      out[m.spec.id] = { open: isOpen(m.spec.hours, tz, now), nextChange: change === null ? null : new Date(change).toISOString(), ...(gap ? { gap } : {}) };
    }
    return out;
  }

  /** An intake lets out the items whose conversation has been quiet for its delay. */
  private updateIntake(m: Machine): void {
    const quiet = ((m.spec as IntakeSpec).quietSec ?? DEFAULT_QUIET_SEC) * 1000, now = this.now();
    for (const t of this.inside(m)) {
      if (t.s.released || !t.item) continue;
      if (now - Date.parse(t.item.lastActivityAt) >= quiet) { t.s.released = true; this.dirty.add(t.ticketId); }
    }
  }

  // ---------- teleporters ----------

  /** A ticket in a teleporter stays in view a moment before it is sent on, or taken out. */
  private ported(t: Ticket): boolean { return this.portMs <= 0 || this.now() - Date.parse(t.s.since) >= this.portMs; }

  /**
   * Send what waits in the departures: to each arrival that is free, the ticket that has waited longest among the
   * departures that lead to it. The others stay where they are until an arm has emptied the arrival.
   */
  private updateTeleporters(): void {
    const next = new Map<Machine, Machine>(), far: Machine[] = [];
    for (const d of this.machines) {
      if (d.spec.kind !== 'teleporter' || d.spec.role !== 'departure' || !d.item || !d.spec.to || !this.ported(d.item)) continue;
      if (d.spec.toFloor && d.spec.toFloor !== this.floor.id) { far.push(d); continue; }
      const a = this.byId.get(d.spec.to);
      if (!a || a.spec.kind !== 'teleporter' || a.spec.role !== 'arrival' || a.item) continue;
      const first = next.get(a);
      if (!first || d.item.s.since < first.item!.s.since) next.set(a, d);
    }
    for (const [a, d] of next) { const t = d.item!; d.item = null; this.accept(a, t); }
    /* to another floor: the longest wait first, each one as soon as the arrival it leads to is free over there */
    far.sort((a, b) => a.item!.s.since.localeCompare(b.item!.s.since));
    for (const d of far) {
      const spec = d.spec as TeleporterSpec, there = this.deps.factory?.engine(spec.toFloor!) ?? null;
      if (!there || !there.arrivalFree(spec.to!)) continue;
      there.takeIn(this.handOut(d.item!), spec.to!);
    }
  }

  /** Whether an arrival of this floor can receive what another floor sends it now. */
  arrivalFree(machineId: string): boolean {
    const a = this.ready ? this.byId.get(machineId) : undefined;
    return !!a && a.spec.kind === 'teleporter' && a.spec.role === 'arrival' && !a.item;
  }

  /**
   * A ticket or an item leaves for another floor: this one forgets it, and writes nothing more of it. Whoever calls
   * hands it to the other floor at once (`takeIn`), in the same breath: between the two it is nowhere.
   */
  private handOut(t: Ticket): Ticket {
    this.detach(t);
    this.tickets.delete(t.ticketId); this.dirty.delete(t.ticketId); this.dispatching.delete(t.ticketId);
    if (t.item) this.itemKeys.delete(`${t.item.source}\u0000${t.item.sourceKey}`);
    return t;
  }

  /**
   * What another floor sends: on the machine named when it can take it (an arrival, Inbound), on the floor beside it
   * otherwise. It is this floor's from now on, and is saved as such.
   */
  private takeIn(t: Ticket, machineId: string | null): void {
    if (t.item) { t.item = { ...t.item, floorId: this.floor.id }; this.itemKeys.set(`${t.item.source}\u0000${t.item.sourceKey}`, t.ticketId); }
    this.tickets.set(t.ticketId, t);
    const m = machineId ? this.byId.get(machineId) ?? null : null;
    if (m && ((m.spec.kind === 'teleporter' && !m.item) || m.spec.kind === 'zone')) { this.accept(m, t); if (m.spec.kind === 'zone') t.s.outcome = ''; return; }
    t.machineId = null; t.s.phase = 'loose'; t.s.x = m ? m.spec.x : 0; t.s.y = m ? m.spec.y + m.spec.h : 0;
    t.s.since = new Date(this.now()).toISOString(); t.s.runId = null; t.s.note = ''; t.s.released = false; delete t.s.releasedTo;
    this.dirty.add(t.ticketId);
  }

  /**
   * Send everything this floor holds to another floor's Inbound: what the factory does before it removes a floor.
   * Refused while a run is in flight here: a run is not cut by removing its floor.
   */
  async moveAllTo(there: FactoryEngine): Promise<number> {
    if (this.runningCount() > 0) throw new FactoryError('A run is in flight on this floor: wait for it, or stop it, before removing the floor');
    const inbound = await there.ensureInbound(), all = [...this.tickets.values()];
    for (const t of all) there.takeIn(this.handOut(t), inbound);
    await there.flush();
    return all.length;
  }

  /** Move one ticket or item of this floor to another floor's Inbound, by hand. A run in progress keeps going but its result is ignored. */
  async sendTo(ticketId: string, there: FactoryEngine): Promise<void> {
    const t = this.get(ticketId);
    if (there === this) throw new FactoryError('It is already on this floor');
    const inbound = await there.ensureInbound();
    there.takeIn(this.handOut(t), inbound);
    await there.flush();
  }

  /** Whether the item of this conversation stands on this floor. */
  holdsItem(source: string, key: string): boolean { return this.itemKeys.has(`${source}\u0000${key}`); }
  /** The machines of the floor, as its layout has them (what the factory tells the other floors of). */
  layout(): FactoryLayout { return this.floor.layout; }
  /** What tells this floor from the others, without building a snapshot. */
  identity(): { id: string; name: string; settings: FactorySettings } { return { id: this.floor.id, name: this.floor.name, settings: this.floor.settings }; }
  isReady(): boolean { return this.ready; }

  // ---------- the tick ----------

  tick(dt: number): void {
    if (this.floor.settings.halted) return;
    for (const m of this.machines) {
      const k = m.spec.kind;
      if (k === 'belt') this.updateBelt(m, dt);
      else if (k === 'bridge') this.updateBridge(m, dt);
      else if (k === 'arm') this.updateArm(m, dt);
      else if (k === 'station') this.updateStation(m);
      else if (k === 'zone') this.updateZone(m);
      else if (k === 'intake') this.updateIntake(m);
    }
    this.updateTeleporters();
    this.pumpGithub();
    if (this.lots.size) this.sweepLots();
    if (this.releaseRuns.size) this.updateReleaseRuns();
  }

  /** Write what moved since the last time. One write at a time: a slow database never gets two in flight. */
  async flush(): Promise<void> {
    while (this.flushing) await this.flushing;
    this.flushing = this.flushNow().finally(() => { this.flushing = null; });
    return this.flushing;
  }

  private async flushNow(): Promise<void> {
    const ids = [...this.dirty]; this.dirty.clear();
    const nowIso = new Date(this.now()).toISOString();
    for (const id of ids) {
      const t = this.tickets.get(id);
      if (!t) continue;
      if (t.item) {
        t.item = { ...t.item, machineId: t.machineId, state: t.s, updatedAt: nowIso };
        const row = t.item;
        try { await this.deps.store.saveItem(row); }
        catch (err) { if (this.tickets.has(id)) this.dirty.add(id); this.deps.logger.warn('Factory: could not save an item', { itemId: id, error: String(err) }); }
        if (!this.tickets.has(id)) this.deps.factory?.holder(id)?.touch(id);
        continue;
      }
      try { await this.deps.store.saveTicket({ ticketId: t.ticketId, floorId: this.floor.id, machineId: t.machineId, state: t.s, createdAt: t.createdAt, updatedAt: nowIso }); }
      catch (err) { if (this.tickets.has(id)) this.dirty.add(id); this.deps.logger.warn('Factory: could not save a ticket position', { ticketId: id, error: String(err) }); }
      /* it left for another floor while this was being written: that floor writes it again, so that its own row is the last */
      if (!this.tickets.has(id)) this.deps.factory?.holder(id)?.touch(id);
    }
  }

  /** Re-read type, priority, status and tags; a ticket that was deleted or archived leaves the floor. */
  /** A sweep still running is waited for, never doubled: on a slow database sweeps would otherwise pile up. */
  refreshInfos(): Promise<void> {
    if (!this.sweeping) this.sweeping = this.sweep().finally(() => { this.sweeping = null; });
    return this.sweeping;
  }

  private async sweep(): Promise<void> {
    const all = [...this.tickets.values()].filter((t) => !t.item);
    for (let i = 0; i < all.length; i += REFRESH_CONCURRENCY) await Promise.all(all.slice(i, i + REFRESH_CONCURRENCY).map((t) => this.reread(t)));
  }

  private async reread(t: Ticket): Promise<void> {
    try {
      const info = await this.deps.loadTicket(t.ticketId);
      if (info) t.info = info;
      else if (this.tickets.get(t.ticketId) === t) { this.detach(t); this.tickets.delete(t.ticketId); this.dirty.delete(t.ticketId); await this.deps.store.removeTicket(t.ticketId); }
    } catch (err) { this.deps.logger.warn('Factory: could not refresh a ticket', { ticketId: t.ticketId, error: String(err) }); }
  }

  /** A ticket on the floor was changed elsewhere in Fleex: re-read it now. Nothing happens for a ticket that is not on the floor. */
  async ticketChanged(ticketId: string): Promise<void> {
    const t = this.tickets.get(ticketId);
    if (t) await this.reread(t);
  }

  /** Re-read one ticket now, after it was changed from the Factory page (a favourite toggled), without waiting for the next sweep. */
  async refreshInfo(ticketId: string): Promise<void> {
    const t = this.get(ticketId);
    if (t.item) return;
    const info = await this.deps.loadTicket(ticketId);
    if (info) t.info = info;
  }

  // ---------- what a human does ----------

  private get(ticketId: string): Ticket {
    const t = this.tickets.get(ticketId);
    if (!t) throw new FactoryError('This ticket is not on the factory floor');
    return t;
  }

  /** The tickets on the floor; items are not tickets, and are left out. */
  managedIds(): Set<string> { return new Set([...this.tickets.values()].filter((t) => !t.item).map((t) => t.ticketId)); }
  /** Have a ticket or an item of this floor written again at the next flush. */
  touch(ticketId: string): void { if (this.tickets.has(ticketId)) this.dirty.add(ticketId); }
  isManaged(ticketId: string): boolean { return this.tickets.has(ticketId); }

  /** The Inbound zone, created on the first free spot when the floor has none (it was removed, or the floor predates it). */
  async ensureInbound(): Promise<string> {
    const existing = this.machines.find((m) => m.spec.kind === 'zone' && m.spec.inbound);
    if (existing) return existing.spec.id;
    /* to the left of what is built, where nothing can be in the way */
    let x = 1, y = 1;
    for (const m of this.machines) { x = Math.min(x, m.spec.x - 6); y = Math.min(y, m.spec.y); }
    const zone = inboundZone(x, y);
    await this.setLayout({ ...this.floor.layout, machines: [...this.floor.layout.machines, zone] });
    return zone.id;
  }

  /**
   * Hand a ticket over to the Factory. With no target it lands in the Inbound zone, where it waits
   * to be dragged onto the floor; otherwise on the machine or the tile that was asked for. A desk takes a ticket only
   * this way: the one that was just created at it.
   */
  async transfer(ticketId: string, target: { machineId?: string; x?: number; y?: number } = {}): Promise<void> {
    if (this.tickets.has(ticketId)) throw new FactoryError('This ticket is already on the factory floor');
    if (this.deps.factory?.holder(ticketId)) throw new FactoryError('This ticket is already on another floor of the factory');
    const info = await this.deps.loadTicket(ticketId);
    if (!info) throw new FactoryError('Ticket not found, or archived');
    if (!target.machineId && (target.x == null || target.y == null)) target = { machineId: await this.ensureInbound() };
    const nowIso = new Date(this.now()).toISOString();
    const t: Ticket = {
      ticketId, machineId: null, createdAt: nowIso, info,
      s: { x: 0, y: 0, phase: 'loose', p: 0, fx: 1, fy: 0, outcome: '', released: false, since: nowIso, runId: null, note: '' },
    };
    const desk = target.machineId ? this.byId.get(target.machineId) : undefined;
    if (desk && bornAt(desk.spec.kind)) { this.tickets.set(ticketId, t); this.accept(desk, t); await this.flush(); return; }
    this.tickets.set(ticketId, t);
    this.place(t, target);
    await this.flush();
  }

  private place(t: Ticket, target: { machineId?: string; x?: number; y?: number }): void {
    const m = target.machineId ? this.byId.get(target.machineId) ?? null : target.x != null && target.y != null ? this.at(Math.floor(target.x), Math.floor(target.y)) : null;
    if (target.machineId && !m) throw new FactoryError('Unknown machine');
    if (m && !this.canTake(m)) throw new FactoryError(m.spec.kind === 'belt' ? 'This belt tile is taken' : m.spec.kind === 'station' ? `${m.spec.name || 'This station'} is full` : m.spec.kind === 'bridge' ? 'A ticket cannot be dropped on a bridge: put it on the belt before it' : m.spec.kind === 'teleporter' ? (m.spec.role === 'arrival' ? 'Nothing can be dropped on an arrival: tickets come to it from its departures' : 'This teleporter already holds a ticket') : m.spec.kind === 'desk' ? 'A desk only holds the tickets created at it' : m.spec.kind === 'scheduler' ? 'A Scheduler only holds the tickets its runs created' : m.spec.kind === 'webhook' ? 'A webhook only holds the tickets created by its calls' : m.spec.kind === 'github' ? 'A GitHub Intake only holds the tickets it created from issues' : 'A ticket cannot be dropped on this machine');
    this.detach(t);
    if (m) { this.accept(m, t); return; }
    t.s.phase = 'loose'; t.s.x = Math.floor(target.x ?? 0); t.s.y = Math.floor(target.y ?? 0);
    t.s.since = new Date(this.now()).toISOString(); t.s.runId = null; t.s.note = ''; t.s.released = false; delete t.s.releasedTo;
    this.dirty.add(t.ticketId);
  }

  /** Move a ticket by hand. A run in progress keeps going but its result is ignored. */
  async move(ticketId: string, target: { machineId?: string; x?: number; y?: number }): Promise<void> { this.place(this.get(ticketId), target); await this.flush(); }

  /** Take a ticket back out of the Factory: plain Fleex owns it again, in the status it has now. */
  async giveBack(ticketId: string): Promise<void> {
    const t = this.get(ticketId);
    /* an item has nowhere to go back to: giving it back is archiving it */
    if (t.item) { await this.archiveItem(ticketId); return; }
    this.detach(t); this.tickets.delete(ticketId); this.dirty.delete(ticketId);
    await this.deps.store.removeTicket(ticketId);
  }

  private looseState(): FactoryTicketState {
    const nowIso = new Date(this.now()).toISOString();
    return { x: 0, y: 0, phase: 'loose', p: 0, fx: 1, fy: 0, outcome: '', released: false, since: nowIso, runId: null, note: '' };
  }

  /** Take an item off the floor and archive it (soft delete): by hand as junk, or at an exit. */
  private archive(t: Ticket, reason: 'junk' | 'exit'): void {
    const row = t.item!, nowIso = new Date(this.now()).toISOString(), at = t.machineId;
    this.detach(t); this.tickets.delete(t.ticketId); this.dirty.delete(t.ticketId); this.itemKeys.delete(`${row.source}\u0000${row.sourceKey}`);
    /* archived at an exit, it keeps which one: the exit lists what left by it (`listExitItems`) */
    const archived: FactoryItemRow = { ...row, machineId: reason === 'exit' ? at : null, state: null, archivedAt: nowIso, archivedReason: reason, updatedAt: nowIso };
    void this.deps.store.saveItem(archived).catch((err) => this.deps.logger.warn('Factory: could not archive an item', { itemId: row.id, error: String(err) }));
  }

  /** Archive an item by hand: it is junk, or done with. A new message in its conversation brings it back. */
  /**
   * Change what the Factory keeps of an item, by hand: its title, who it is from, its link, its text, its tags (which
   * arms read), its source's fields. Its key and source do not change: they are what the source knows it by. A new
   * entry from the source later replaces what it sends again (title, text, fields), not the tags given here.
   */
  async editItem(itemId: string, patch: { title?: unknown; author?: unknown; url?: unknown; excerpt?: unknown; tags?: unknown; fields?: unknown }): Promise<void> {
    const t = this.get(itemId);
    if (!t.item) throw new FactoryError('Only an item is edited here: a ticket is edited in Fleex');
    const row = { ...t.item };
    if (typeof patch.title === 'string') row.title = patch.title.trim().slice(0, 300) || row.title;
    if (typeof patch.author === 'string') row.author = patch.author.trim().slice(0, 200);
    if (patch.url === null || typeof patch.url === 'string') row.url = typeof patch.url === 'string' && /^https?:\/\//.test(patch.url.trim()) ? patch.url.trim().slice(0, 2000) : null;
    if (typeof patch.excerpt === 'string') row.excerpt = patch.excerpt.trim().slice(0, 2000);
    if (Array.isArray(patch.tags)) row.tags = [...new Set(patch.tags.map(String).map((x) => x.trim()).filter((x) => x && !x.startsWith('source:')))].slice(0, 20);
    if (patch.fields !== undefined) row.fields = cleanFields(patch.fields);
    t.item = row; t.info = itemInfo(row); this.dirty.add(itemId);
    await this.flush();
  }

  /**
   * Bring an archived item back to the floor: to the intake it came in by (the first of its source served, if that one
   * is gone), with everything it had (what stations said of it is in its own table). An item dropped by a rule comes
   * back past the rules: a person asked for it. It waits there as any item does, for its conversation to be quiet.
   */
  async bringBack(itemId: string): Promise<void> {
    if (this.tickets.has(itemId)) throw new FactoryError('This item is already on the floor');
    const stored = await this.deps.store.getItem(itemId);
    if (!stored || !stored.archivedAt) throw new FactoryError('No archived item with this id');
    if (this.itemKeys.has(`${stored.source}\u0000${stored.sourceKey}`)) throw new FactoryError('Its conversation is already on the floor, as another item');
    const intakes = this.intakesOf(stored.source);
    if (!intakes.length) throw new FactoryError(`No ${stored.source} intake on the floor: put one there first (Build › Place › Intake)`);
    const intake = intakes.find((m) => m.spec.id === stored.intakeId) ?? intakes[0]!, nowIso = new Date(this.now()).toISOString();
    const row: FactoryItemRow = { ...stored, intakeId: intake.spec.id, machineId: null, state: null, archivedAt: null, archivedReason: null, updatedAt: nowIso };
    const t: Ticket = { ticketId: row.id, machineId: null, s: this.looseState(), createdAt: row.createdAt, info: itemInfo(row), item: row };
    this.tickets.set(t.ticketId, t); this.itemKeys.set(`${row.source}\u0000${row.sourceKey}`, row.id);
    this.accept(intake, t);
    await this.flush();
  }

  /** A new message for an item of this floor, seen by an intake of another floor (the item has travelled since it came in). */
  noteMessage(source: string, key: string, newer: (last: string) => boolean, update: (item: FactoryItemRow) => FactoryItemRow): { itemId: string; fresh: boolean } | null {
    const id = this.itemKeys.get(`${source}\u0000${key}`), known = id ? this.tickets.get(id) : undefined;
    if (!known?.item) return null;
    if (!newer(known.item.lastActivityAt)) return { itemId: known.ticketId, fresh: false };
    known.item = update(known.item); known.info = itemInfo(known.item);
    this.dirty.add(known.ticketId);
    return { itemId: known.ticketId, fresh: true };
  }

  /** An item as the Factory keeps it, on the floor or archived; null when there is none. */
  async findItem(itemId: string): Promise<FactoryItemRow | null> {
    return this.tickets.get(itemId)?.item ?? (await this.deps.store.getItem(itemId));
  }

  async archiveItem(itemId: string): Promise<void> {
    const t = this.get(itemId);
    if (!t.item) throw new FactoryError('Only an item can be archived from the floor: a ticket is given back');
    this.archive(t, 'junk');
    await this.flush();
  }

  /**
   * The whole of a message that came, kept apart from the item's row (which is written each time it moves): its text,
   * and its HTML part when it came with one. Nothing kept for an entry that brings no body.
   */
  private async keepBody(itemId: string, input: ItemInput): Promise<void> {
    const b = input.body;
    if (!b || (!b.text && !b.html)) return;
    await this.deps.store.saveItemBody(itemId, { text: String(b.text ?? '').slice(0, BODY_TEXT_MAX), html: b.html ? String(b.html).slice(0, BODY_HTML_MAX) : null })
      .catch((err) => this.deps.logger.warn('Factory: could not keep an item\'s body', { itemId, error: String(err) }));
  }

  /** Ask the item's source for it again; what it says of its latest message is kept. Null when it cannot be asked. */
  private async read(item: FactoryItemRow): Promise<ItemReading | null> {
    if (!this.deps.readItem) return null;
    const reading = await this.deps.readItem(item).catch((err) => { this.deps.logger.warn('Factory: could not read an item again from its source', { itemId: item.id, error: String(err) }); return null; });
    if (reading) await this.keepBody(item.id, { body: reading.body } as ItemInput);
    return reading;
  }

  /**
   * The whole of an item's latest message: as kept when it came; else asked again from its source (an item kept before
   * messages were kept whole), and kept then; else its first lines (`kept: false`), read as text when they are HTML.
   */
  async itemBody(itemId: string): Promise<(ItemBody & { kept: boolean }) | null> {
    const kept = await this.deps.store.getItemBody(itemId);
    if (kept) return { ...kept, kept: true };
    const item = await this.findItem(itemId);
    if (!item) return null;
    const reading = await this.read(item);
    if (reading) return { ...reading.body, kept: true };
    return looksLikeHtml(item.excerpt) ? { text: htmlToText(item.excerpt), html: item.excerpt, kept: false } : { text: item.excerpt, html: null, kept: false };
  }

  /** The intakes of a source, in the order they are served (`priority`, 1 first). */
  private intakesOf(source: string): Machine[] {
    return this.machines.filter((m) => m.spec.kind === 'intake' && m.spec.source === source)
      .sort((a, b) => ((a.spec as IntakeSpec).priority ?? 1e9) - ((b.spec as IntakeSpec).priority ?? 1e9));
  }

  /**
   * A source says something moved: a new item, or a new message under a key already known. Without `intakeId` (an
   * item made by hand, a source that pushes), a new item goes to the first intake of its source, in the order they are
   * served, whose rules let it in, and is dropped when none does: it never reaches the floor, and the first of them
   * counts it. With `intakeId`, that intake saw it (a pulled source, whose own search is the filter): it is the one it
   * goes to.
   *
   * One conversation is one item, whichever intakes see it. A new message updates it where it is; in an intake, it waits
   * to be quiet again. A message no later than the last one known (`at`) is nothing new. An item still on the dock of
   * an intake is taken over by an intake served before it that sees it too: the quiet delay is when that is settled.
   * Once an arm took it out, it stays on its lane. An archived item comes back with a new message, to the intake it
   * came in by (or the one that saw it, when that one is served first).
   */
  async ingest(input: ItemInput, opts: { intakeId?: string } = {}): Promise<{ itemId: string | null; status: 'new' | 'updated' | 'back' | 'dropped' | 'moved' | 'seen' }> {
    if (!input || !ITEM_SOURCES.includes(input.source)) throw new FactoryError(`unknown item source "${String(input?.source)}"`);
    const key = String(input.key ?? '').trim().slice(0, 500);
    if (!key) throw new FactoryError('an item needs its key in its source');
    const intakes = this.intakesOf(input.source);
    if (!intakes.length) throw new FactoryError(`No ${input.source} intake on the floor: put one there first (Build › Place › Intake)`);
    const seer = opts.intakeId ? intakes.find((m) => m.spec.id === opts.intakeId) ?? null : null;
    if (opts.intakeId && !seer) throw new FactoryError(`No ${input.source} intake ${opts.intakeId} on the floor`);
    const rank = (m: Machine | null | undefined) => (m ? intakes.indexOf(m) : Infinity);
    const now = this.now(), nowIso = new Date(now).toISOString();
    const said = typeof input.at === 'string' ? Date.parse(input.at) : NaN;
    const at = Number.isFinite(said) ? new Date(Math.min(said, now)).toISOString() : nowIso;
    /* only a source that says when its message came can see it twice: without `at`, every entry is a new message */
    const newer = (last: string) => !Number.isFinite(said) || at > last;
    const url = typeof input.url === 'string' && /^https?:\/\//.test(input.url) ? input.url.slice(0, 2000) : null;
    const fields = {
      title: String(input.title ?? '').trim().slice(0, 300) || '(no subject)',
      author: String(input.author ?? '').trim().slice(0, 200),
      excerpt: String(input.excerpt ?? '').trim().slice(0, 2000),
      tags: (Array.isArray(input.tags) ? input.tags : []).map(String).map((t) => t.trim()).filter(Boolean).slice(0, 20),
      fields: cleanFields(input.fields),
    };
    const count = (was: number) => Math.max(1, Math.floor(Number(input.messages) || was + 1));

    const onFloor = this.itemKeys.get(`${input.source}\u0000${key}`), known = onFloor ? this.tickets.get(onFloor) : undefined;
    if (known?.item) {
      const where = known.machineId ? this.byId.get(known.machineId) : undefined, docked = where?.spec.kind === 'intake';
      const fresh = newer(known.item.lastActivityAt), better = !!seer && docked && rank(seer) < rank(where);
      if (!fresh && !better) return { itemId: known.ticketId, status: 'seen' };
      if (fresh) {
        known.item = { ...known.item, ...fields, url: url ?? known.item.url, messages: count(known.item.messages), lastActivityAt: at };
        known.info = itemInfo(known.item);
      }
      if (better) { this.detach(known); known.item = { ...known.item, intakeId: seer!.spec.id }; this.accept(seer!, known); }
      /* still in an intake: the conversation moves, so it waits for it to be quiet again (`updateIntake` lets it out) */
      else if (docked) known.s.released = false;
      this.dirty.add(known.ticketId);
      await this.flush();
      if (fresh) await this.keepBody(known.ticketId, input);
      return { itemId: known.ticketId, status: better ? 'moved' : 'updated' };
    }

    /* its item went to another floor (a teleporter, a hand): a new message is told to it where it stands */
    const far = this.deps.factory?.itemHolder(input.source, key) ?? null;
    if (far && far !== this) {
      const status = far.noteMessage(input.source, key, newer, (item) => ({ ...item, ...fields, url: url ?? item.url, messages: count(item.messages), lastActivityAt: at }));
      if (!status) return { itemId: null, status: 'seen' };
      await far.flush();
      if (status.fresh) await this.keepBody(status.itemId, input);
      return { itemId: status.itemId, status: status.fresh ? 'updated' : 'seen' };
    }

    const stored = await this.deps.store.getItemByKey(input.source, key);
    /* archived, and nothing came since: it stays where it is (a pulled source sees the same message again) */
    if (stored && !newer(stored.lastActivityAt)) return { itemId: null, status: 'seen' };
    const row: FactoryItemRow = {
      id: stored?.id ?? randomUUID(), floorId: this.floor.id, source: input.source, sourceKey: key, ...fields, url: url ?? stored?.url ?? null,
      messages: stored ? count(stored.messages) : Math.max(1, Math.floor(Number(input.messages) || 1)), lastActivityAt: at,
      intakeId: intakes[0]!.spec.id, machineId: null, state: null, archivedAt: null, archivedReason: null, createdAt: stored?.createdAt ?? nowIso, updatedAt: nowIso,
    };
    /* what was archived by hand or at an exit comes back; what was dropped, and anything new, goes through the rules */
    const back = !!stored && stored.archivedReason !== 'dropped';
    const was = back ? intakes.find((m) => m.spec.id === stored!.intakeId) : undefined;
    const intake = back ? ([was, seer].filter(Boolean) as Machine[]).sort((a, b) => rank(a) - rank(b))[0] ?? intakes[0]!
      : seer ?? intakes.find((m) => lets((m.spec as IntakeSpec).rules, row).in);
    if (!intake) {
      const first = intakes[0]!;
      await this.deps.store.saveItem({ ...row, archivedAt: nowIso, archivedReason: 'dropped' });
      this.dropped.set(first.spec.id, (this.dropped.get(first.spec.id) ?? 0) + 1);
      return { itemId: null, status: 'dropped' };
    }
    row.intakeId = intake.spec.id;
    const t: Ticket = { ticketId: row.id, machineId: null, s: this.looseState(), createdAt: row.createdAt, info: itemInfo(row), item: row };
    this.tickets.set(t.ticketId, t); this.itemKeys.set(`${row.source}\u0000${key}`, row.id);
    this.accept(intake, t);
    await this.flush();
    await this.keepBody(row.id, input);
    return { itemId: row.id, status: back ? 'back' : 'new' };
  }

  /** The intakes on the floor whose source is pulled, and where each stands. */
  pulledIntakes(): { spec: IntakeSpec; pull: IntakePullRow | null }[] {
    if (!this.ready) return [];
    return this.machines.filter((m) => m.spec.kind === 'intake' && !!PULLED_SOURCES[m.spec.source]).map((m) => ({ spec: m.spec as IntakeSpec, pull: this.pulls.get(m.spec.id) ?? null }));
  }

  /** A pulled intake was asked: what it covered up to, and what went wrong if anything did (`lastPulledAt` stays as it was then). */
  async recordPull(intakeId: string, lastPulledAt: string | null, error: string | null): Promise<void> {
    const row: IntakePullRow = { intakeId, floorId: this.floor.id, lastPulledAt, error: error ? error.slice(0, 500) : null, updatedAt: new Date(this.now()).toISOString() };
    this.pulls.set(intakeId, row);
    await this.deps.store.saveIntakePull(row);
  }

  /** Let a ticket out of its zone; with `arm` (an arm's id, or its letter as the floor shows it), by that arm only. */
  async release(ticketId: string, arm?: string): Promise<void> {
    const t = this.get(ticketId);
    if (t.s.phase !== 'zone') throw new FactoryError('Only a ticket waiting in a zone can be released');
    if (arm) {
      const z = t.machineId ? this.byId.get(t.machineId) : null;
      /* only a zone has lettered arms: what a desk, an intake… holds leaves by whichever arm wants it */
      const id = z?.spec.kind === 'zone' ? resolveArm(z.spec, z.takers.map((a) => a.spec as ArmSpec), arm) : null;
      if (!id) throw new FactoryError(`No arm "${arm}" takes out of this zone`);
      t.s.releasedTo = id;
    } else delete t.s.releasedTo;
    const z = t.machineId ? this.byId.get(t.machineId) : null;
    /* a zone that runs its agent on each ticket lets it out once that run is done; the arm picked waits on the ticket till then */
    if (z) this.letOut(z, t); else t.s.released = true;
    this.dirty.add(ticketId);
    await this.flush();
  }

  /** A human decides at a gate: the ticket leaves by the arm that takes this outcome. The decision, and the reason given for it, go in the ticket's thread. */
  async resolveGate(ticketId: string, outcome: string, reason = ''): Promise<void> {
    const t = this.get(ticketId), m = t.machineId ? this.byId.get(t.machineId) : null;
    if (!m || m.spec.kind !== 'station' || t.s.phase !== 'review') throw new FactoryError('This ticket is not waiting at a gate');
    if (!m.spec.outcomes.includes(outcome)) throw new FactoryError(`"${outcome}" is not an outcome of ${m.spec.name || 'this gate'}`);
    const nowIso = new Date(this.now()).toISOString();
    if (t.s.runId) this.saveRun({
      id: t.s.runId, ticketId, floorId: this.floor.id, machineId: m.spec.id, machineName: m.spec.name || 'Gate', executor: 'human_gate',
      status: 'completed', outcome, executionId: null, error: null, startedAt: t.s.since, finishedAt: nowIso,
      ...(t.item ? { reply: reason.trim() ? `${m.spec.name || 'Gate'}: ${reason.trim().slice(0, 4000)}` : null, deliverableId: null } : {}),
    });
    t.s.phase = 'out'; t.s.outcome = outcome; t.s.since = nowIso; this.dirty.add(ticketId);
    if (this.deps.recordDecision && !t.item) void this.deps.recordDecision(ticketId, m.spec.name || 'Gate', outcome, reason.trim().slice(0, 4000))
      .catch((err) => this.deps.logger.warn('Factory: could not write a decision in the thread', { ticketId, error: String(err) }));
    await this.flush();
  }

  /** The station a ticket is in, when that station runs something (an agent, a skill, a panel). */
  private runningStation(t: Ticket): (Machine & { spec: StationSpec }) | null {
    const m = t.machineId ? this.byId.get(t.machineId) : null;
    return m && m.spec.kind === 'station' && RUNS.includes(m.spec.exec) ? (m as Machine & { spec: StationSpec }) : null;
  }

  /**
   * A human takes a ticket off its station's hands: it stays in the station, set aside, and frees its place. A run in
   * progress is stopped. Nothing happens to it until it is put back.
   */
  async setAside(ticketId: string, why = ''): Promise<void> {
    const t = this.get(ticketId), m = this.runningStation(t);
    if (!m || !['wait', 'running', 'out'].includes(t.s.phase)) throw new FactoryError('Only a ticket a station is working on can be set aside');
    const nowIso = new Date(this.now()).toISOString(), run = t.s.phase === 'running' && t.s.runId ? this.openRuns.get(t.s.runId) : null;
    if (run) {
      run.status = 'interrupted'; run.finishedAt = nowIso; this.saveRun(run);
      if (run.executionId && this.deps.cancelExecution) void this.deps.cancelExecution(run.executionId)
        .catch((err) => this.deps.logger.warn('Factory: could not stop a run', { ticketId, error: String(err) }));
    }
    t.s.note = [t.s.phase === 'running' ? `You stopped ${m.spec.name || 'the station'}'s run` : '', why].filter(Boolean).join(': ');
    t.s.phase = 'aside'; t.s.outcome = ''; t.s.runId = null; t.s.since = nowIso; this.dirty.add(ticketId);
    await this.flush();
  }

  /**
   * Put back a ticket that was set aside (a question, a failed run, or one a human took): `again` gives it back to the
   * station, which runs on it again with what is now in the thread; `as` sends it out by the arm of that outcome, as if
   * the station had concluded it. Sending it to another machine is a move, as for any ticket.
   */
  async putBack(ticketId: string, how: 'again' | 'as', outcome = ''): Promise<void> {
    const t = this.get(ticketId), m = this.runningStation(t);
    if (!m || !SET_ASIDE.includes(t.s.phase)) throw new FactoryError('This ticket is not set aside in a station');
    if (how === 'as') {
      if (!m.spec.outcomes.includes(outcome)) throw new FactoryError(`"${outcome}" is not an outcome of ${m.spec.name || 'this station'}`);
      t.s.phase = 'out'; t.s.outcome = outcome; t.s.since = new Date(this.now()).toISOString();
    } else { t.s.phase = 'wait'; t.s.outcome = ''; }
    t.s.note = ''; t.s.runId = null; this.dirty.add(ticketId);
    await this.flush();
  }

  /**
   * Someone launched an agent, a skill or a panel on this ticket by hand. A station working on it lets go: its own run
   * is stopped and the ticket waits, set aside, for that person to put it back or send it out. Anywhere else on the
   * floor nothing changes. True when the ticket was set aside.
   */
  async launchedByHand(ticketId: string): Promise<boolean> {
    const t = this.tickets.get(ticketId);
    if (!t || !this.runningStation(t) || !['wait', 'running', 'out'].includes(t.s.phase)) return false;
    await this.setAside(ticketId, 'you launched something on this ticket by hand');
    return true;
  }

  /**
   * Someone wrote in the thread of a ticket whose station had asked a question: that is the answer, and the station
   * runs on it again. True when the ticket was put back.
   */
  async answered(ticketId: string): Promise<boolean> {
    const t = this.tickets.get(ticketId);
    if (!t || t.s.phase !== 'question' || !this.runningStation(t)) return false;
    await this.putBack(ticketId, 'again');
    return true;
  }

  /** Run the station again: after a failure, or once a question has been answered in the ticket thread. */
  retry(ticketId: string): Promise<void> { return this.putBack(ticketId, 'again'); }

  /** Switch a station on or off. Off, it takes tickets in but starts nothing on them; what already runs finishes. */
  async setPower(machineId: string, on: boolean): Promise<void> {
    const m = this.byId.get(machineId);
    const switched = !!m && ((m.spec.kind === 'station' && RUNS.includes(m.spec.exec)) || m.spec.kind === 'webhook' || m.spec.kind === 'github');
    if (!m || !switched) throw new FactoryError('Only a station that runs something, a webhook or a GitHub Intake has a switch');
    const spec = m.spec as StationSpec | WebhookSpec | GithubIntakeSpec;
    if (on) delete spec.off; else spec.off = true;
    for (const t of this.inside(m)) if (t.s.phase === 'wait' && t.s.note) { t.s.note = ''; this.dirty.add(t.ticketId); }
    this.floor = { ...this.floor, layout: { ...this.floor.layout }, updatedAt: new Date(this.now()).toISOString() };
    await this.deps.store.saveFloor(this.floor);
    await this.flush();
  }

  get halted(): boolean { return this.floor.settings.halted === true; }

  /**
   * The emergency stop. On: belts, arms, zones and teleporters stop where they are, no station starts anything, and
   * every run in progress is cut at once; its ticket stays in its place, to be run again. Off: the floor carries on
   * from where it stood, and those tickets start over. People can still move tickets by hand and decide at gates
   * while it is on: what they decide waits with the rest. It is kept across restarts.
   */
  async setHalted(on: boolean): Promise<void> {
    const nowIso = new Date(this.now()).toISOString();
    if (on) for (const t of this.tickets.values()) {
      if (t.s.phase !== 'running') continue;
      const run = t.s.runId ? this.openRuns.get(t.s.runId) : null;
      if (run) {
        run.status = 'interrupted'; run.finishedAt = nowIso; run.error = 'Cut by the emergency stop'; this.saveRun(run);
        if (run.executionId && this.deps.cancelExecution) void this.deps.cancelExecution(run.executionId)
          .catch((err) => this.deps.logger.warn('Factory: could not stop a run', { ticketId: t.ticketId, error: String(err) }));
      }
      /* back in line in its station: the result of the run that was cut is ignored (its run id no longer matches) */
      t.s.phase = 'wait'; t.s.runId = null; t.s.note = 'Cut by the emergency stop: it runs again when the floor restarts'; this.dirty.add(t.ticketId);
    }
    const settings = { ...this.floor.settings };
    if (on) settings.halted = true; else delete settings.halted;
    this.floor = { ...this.floor, settings, updatedAt: nowIso };
    this.deps.logger.info(on ? 'Factory: emergency stop' : 'Factory: restarted after an emergency stop');
    await this.deps.store.saveFloor(this.floor);
    await this.flush();
  }

  /** What the page is told of a ticket: with what GitHub said, and whether an arm or a toll is waiting on it right now. */
  private shown(t: Ticket): FactoryTicketInfo | null {
    const info = this.view(t);
    if (!info?.github) return info;
    return { ...info, github: { ...info.github, waiting: t.ghWaitAt !== undefined && this.now() - t.ghWaitAt < GITHUB_WANTED_MS } };
  }

  /** The page has shown the notice. */
  ackNotice(): void { this.notice = null; }

  /** The paces the engine moves by, for the page to carry motions on with (see `FloorPace`). */
  pace(): FloorPace {
    return { beltSpeed: BELT_SPEED, fastBelt: FAST_BELT, armSwing: this.armSwing, fastArm: FAST_ARM, tollSwing: TOLL_SWING, stationRestMs: this.restMs, teleportRestMs: this.portMs };
  }

  private lastRunField(t: Ticket): { lastRun?: FactoryLastRun } {
    const r = t.lastRun;
    return r && r.machineId === t.machineId && (t.s.phase === 'out' || t.s.phase === 'failed') ? { lastRun: { ok: r.ok, ms: r.ms, costUsd: r.costUsd } } : {};
  }
  private dispatchField(t: Ticket): { dispatchRule?: number } {
    const d = t.dispatched;
    return d && d.machineId === t.machineId && t.s.phase === 'out' ? { dispatchRule: d.rule } : {};
  }
  private agentRunField(t: Ticket): { agentRun?: FactoryAgentRun } { const r = this.agentRunOf(t); return r ? { agentRun: r } : {}; }
  private releaseRunField(t: Ticket): { releaseRun?: FactoryReleaseRun } {
    const r = this.releaseRuns.get(t.ticketId);
    return r && r.status !== 'done' ? { releaseRun: { status: r.status, attempts: r.attempts, error: r.error } } : {};
  }

  snapshot(): FactorySnapshot {
    return {
      notice: this.notice,
      github: this.ghError,
      floor: { id: this.floor.id, name: this.floor.name, layout: this.floor.layout, settings: this.floor.settings },
      tickets: [...this.tickets.values()].map((t) => ({ ticketId: t.ticketId, machineId: t.machineId, info: this.shown(t), handedAt: t.createdAt, ...t.s, ...(t.item ? { item: itemOf(t.item) } : {}), ...(t.s.phase === 'running' && t.runStartedAt ? { runStartedAt: t.runStartedAt } : {}), ...this.agentRunField(t), ...this.releaseRunField(t), ...this.lastRunField(t), ...this.dispatchField(t) })),
      intakes: Object.fromEntries(this.machines.filter((m) => m.spec.kind === 'intake').map((m) => {
        const pull = PULLED_SOURCES[(m.spec as IntakeSpec).source] ? this.pulls.get(m.spec.id) : undefined;
        return [m.spec.id, { dropped: this.dropped.get(m.spec.id) ?? 0, ...(PULLED_SOURCES[(m.spec as IntakeSpec).source] ? { pulledAt: pull?.lastPulledAt ?? null, pullError: pull?.error ?? null } : {}) }];
      })),
      /* each webhook: whether it has a key, and what it received and refused over 24 hours (`webhooks.ts`) */
      ...(this.deps.githubView ? { githubIntakes: Object.fromEntries(this.machines.filter((m) => m.spec.kind === 'github').map((m) => [m.spec.id, this.deps.githubView!(m.spec.id)])) } : {}),
      ...(this.deps.webhookState ? { webhooks: Object.fromEntries(this.machines.filter((m) => m.spec.kind === 'webhook').map((m) => [m.spec.id, this.deps.webhookState!(m.spec.id)])) } : {}),
      /* arms, and the arms of tolls, which go by their belt's id */
      arms: this.machines.filter((m) => m.spec.kind === 'arm' || (m.spec.kind === 'belt' && !!m.spec.toll)).map((m) => ({ id: m.spec.id, p: m.armP, state: m.armState, carrying: (m.spec.kind === 'arm' ? m.item : m.item2)?.ticketId ?? null })),
      armSwing: this.armSwing, beltSpeed: BELT_SPEED, fastBelt: FAST_BELT, pace: this.pace(),
      ...(this.schedulerViews ? { schedulers: this.schedulerViews() } : {}),
      lots: this.lotViews(),
      zones: this.zoneViews(),
      runsLastHour: this.allRunsLastHour(), running: this.allRunning(), serverTime: new Date(this.now()).toISOString(),
    };
  }
}
