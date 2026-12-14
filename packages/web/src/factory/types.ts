/**
 * The Factory's wire types. They mirror `packages/server/src/factory/types.ts`
 * and stay here, not in `@fleex/shared`, so the experiment can be removed by
 * deleting two folders.
 */
import type { SetOp } from './setOps';
import type { ScriptSpec } from './script';
import type { JevSpec, JevVerdict } from './jev';
export type { SetOp } from './setOps';
import type { ItemSource } from './items';
import type { TicketStatus } from '@fleex/shared';

export type Dir = 0 | 1 | 2 | 3;
export const DX = [1, 0, -1, 0] as const;
export const DY = [0, 1, 0, -1] as const;

export type StationExec = 'agent' | 'skill' | 'panel' | 'script' | 'jev' | 'human_gate' | 'native' | 'dispatch' | 'split';
/** What an arm can look at on a ticket, and how it compares it. Mirrors the server's `types.ts`. */
export type ArmField = 'type' | 'priority' | 'complexity' | 'board' | 'favorite' | 'tag' | 'tagkey' | 'outcome'
  /* the links of the ticket: repositories, pull requests (read on GitHub), GitHub issues, Slack messages */
  | 'repo' | 'pr' | 'prcount' | 'issue' | 'slack'
  /* time: how long the ticket has waited where it stands (`2h`), and the clock on the wall (days, from, to, time zone) */
  | 'waited' | 'clock';
export type ArmOp = 'is' | 'is_not' | 'gte' | 'lte' | 'gt' | 'lt' | 'between'
  | 'any_of' | 'all_of' | 'exactly' | 'none_of' | 'count_is' | 'count_gte' | 'count_lte'
  | 'some' | 'every' | 'no';
export interface ArmCondition { field: ArmField; op: ArmOp; values: string[] }
/** A line of a dispatch station's table: when all of `when` holds, the ticket goes to the lane `to` (an outcome). */
export interface DispatchRule { when: ArmCondition[]; to: string }

interface MachineBase { id: string; x: number; y: number; w: number; h: number; name?: string }
export interface BeltSpec extends MachineBase {
  kind: 'belt'; dir: Dir;
  /** A fast belt: it carries a ticket across its tile in half the time. */
  fast?: boolean;
  /** A Set gantry over the tile: what it does to every ticket that goes under it (see `setOps.ts`). Present, even empty, the belt carries a gantry. */ set?: SetOp[];
  /** A toll: once the gantry has done its work, a ticket any of these conditions holds for is taken off the belt by the toll's own arm, to the tile on the side `out`. */
  toll?: { when: ArmCondition[]; out: Dir; mode?: TollMode };
}
/** `reject` (default, written as nothing): rejects when any condition holds. `pass`: lets through when all hold, rejects otherwise. */
export type TollMode = 'reject' | 'pass';
export interface ArmSpec extends MachineBase {
  kind: 'arm'; dir: Dir;
  /** Takes a ticket when all of these hold; with none, what its neighbours' conditions leave. */
  when?: ArmCondition[];
  /** The colour it was given by hand (one of `PALETTE`). Without one it has its own: grey, or amber when it has conditions. */
  color?: string;
  /** A fast arm: it swings twice as fast. Told apart from its colour: a blue pivot, and a blue trail as it swings. */
  fast?: boolean;
  /** The single condition of floors saved before `when`: still read, rewritten at the next save. */
  filter?: { field: string; values: string[] } | null;
}
export interface StationSpec extends MachineBase {
  kind: 'station'; exec: StationExec; ref?: string; mode?: 'talk' | 'plan' | 'edit'; prompt?: string;
  /** Agent and skill stations: the model to run on instead of the persona's own (a skill's persona). */
  model?: string;
  outcomes: string[]; cap: number; sets?: TicketStatus;
  /** Agent, skill and panel stations: switched off, it takes tickets in but starts nothing on them. */
  off?: boolean;
  /** A script station: the shell commands it runs for a ticket (see `script.ts`). */
  script?: ScriptSpec;
  /** A dispatch station: its table, tried in order (the first rule that holds names the lane), and where what no rule takes goes. */
  rules?: DispatchRule[];
  fallback?: string;
  /** A Jev station: what Jev reads, the questions it is asked, and the table that turns its answers into a lane (see `jev.ts`). */
  jev?: JevSpec;
  /** A splitter: how many tickets it may make of one, and whether it gathers them in an epic. */
  split?: SplitSettings;
}
/** `max` tickets from one (2 to 20, 8 unless said); `epic`: its agent decides, always, or never; `resplit`: a ticket born of a split may be split again. */
export interface SplitSettings { max?: number; epic?: 'auto' | 'always' | 'never'; resplit?: boolean }
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
/** A moment of a zone's day: at a time (on some weekdays, every day unless said), every N hours from midnight, or a cron. */
export type ZoneSlot = { kind: 'at'; time: string; days?: Weekday[] } | { kind: 'every'; hours: number } | { kind: 'cron'; cron: string };
/**
 * When a zone forms a lot: `size` tickets waiting, or each of `slots` (read in the zone's `timezone`), whichever comes
 * first. Mirrors the server's `types.ts`.
 */
export interface ZoneBatch {
  size?: number;
  slots?: ZoneSlot[];
}
/** Where a batch zone stands: its open lot (its members are fixed when it forms), its next slot, and its last lot. */
export interface ZoneLotView {
  lot: { id: string; status: 'open' | 'running' | 'failed' | 'done'; trigger: 'size' | 'schedule' | 'manual' | 'release'; ticketIds: string[]; attempts: number; createdAt: string; startedAt: string | null; error: string | null; executionId: string | null } | null;
  /** The next slot that falls in open hours. */
  nextAt: string | null;
  /** The latest slot that fell in closed hours, when it is newer than the latest one in open hours. */
  skippedAt: string | null;
  /** The latest lot let out since the server started. */
  last: { at: string; tickets: number } | null;
  gap: string | null;
}
/** A run of a zone, as its history shows it: a lot, or one ticket let out (`trigger: 'release'`), and what its agent answered. */
export type ZoneRun = NonNullable<ZoneLotView['lot']> & {
  machineName: string; finishedAt: string | null; reply: string | null;
  /** Its tickets' numbers and titles, read by the server: they have usually left the floor since. */
  tickets?: { id: string; displayId: number; title: string }[];
};
/** Whether a zone with opening hours is open now, and when that changes (null when it never does). */
export interface ZoneHoursView {
  open: boolean; nextChange: string | null;
  /** What the zone lacks to let out by itself, any zone but a batch one (whose lot view says it): it is then listed even without hours. */
  gap?: string;
}
export interface ZoneSpec extends MachineBase {
  kind: 'zone'; status?: TicketStatus | ''; release: 'manual' | 'auto' | 'batch'; inbound?: boolean;
  /** What forms its lots (`release: 'batch'`). */
  batch?: ZoneBatch;
  /** The time zone its opening hours and slots are read in. */
  timezone?: string;
  /** When it lets tickets out by itself: seven days (Monday first) of 24 hours, `1` for an open hour. None: always open. */
  hours?: string[];
  /** What a persona does on what leaves, whatever the release: once per lot, or on each ticket. Kept half written. */
  onRelease?: { persona: string; model?: string; prompt: string };
  /** Its tickets wait for someone: they are listed under Needs you while they are in it. */
  needsYou?: boolean;
}
/** Sets the ticket to its `status` (done when unset, read through `exitStatus`) and hands it back to plain Fleex. */
export interface ExitSpec extends MachineBase { kind: 'exit'; status?: 'done' | 'cancelled' }
export interface LabelSpec extends MachineBase { kind: 'label'; text: string; color?: string }
/** Where two belts cross: a ticket that enters keeps going straight. */
export interface BridgeSpec extends MachineBase { kind: 'bridge' }
/**
 * A jump across the floor, on one tile. A departure takes one ticket and sends it to the arrival it is set to (`to`,
 * that arrival's id); an arrival holds one ticket, takes nothing from the floor, and an arm takes the ticket out.
 */
export interface TeleporterSpec extends MachineBase { kind: 'teleporter'; role: 'departure' | 'arrival'; to?: string; /** The floor its arrival stands on, when it is not this one. */ toFloor?: string; /** One of `PALETTE`; without one, see `portColor`. */ color?: string }
/**
 * Where a ticket is born on the floor: the creation form opens on it, and the ticket it creates is handed over right
 * there. Nothing on the floor puts a ticket into a desk; an arm takes what it holds out at once. `defaults` prefill the form.
 */
export interface DeskSpec extends MachineBase { kind: 'desk'; defaults?: DeskDefaults }
export interface DeskDefaults { boardId?: string; type?: string; priority?: string }
/** When a Scheduler runs: every day at a time, or a cron of five fields; both in its time zone. */
export type SchedulerSchedule = { mode: 'daily'; time: string } | { mode: 'cron'; cron: string };
/**
 * A dock that has a clock and an agent: at each slot of its schedule, or on Run now, its persona runs on its prompt and
 * answers with one ticket at most, which the Factory creates and makes born on this dock (`source:scheduler` and
 * `scheduler:<slug>` tags). The slug is set from the first name saved and kept through a rename. Placed off.
 */
export interface SchedulerSpec extends MachineBase {
  kind: 'scheduler'; slug?: string;
  /** Its tickets' tags besides `source:scheduler`. Absent: `scheduler:<slug>`; an empty list is a choice. */
  tags?: string[];
  persona?: string; model?: string; prompt?: string; repos?: string[];
  schedule?: SchedulerSchedule; timezone?: string; defaults?: DeskDefaults; on?: boolean;
}
export type SchedulerTrigger = 'scheduled' | 'run_now' | 'catch_up';
export type SchedulerOutcome = 'running' | 'ticket' | 'nothing' | 'failed' | 'skipped' | 'missed';
/** One line of a Scheduler's history (mirrors `SchedulerRunRow` on the server). */
export interface SchedulerRun {
  id: string; machineId: string; trigger: SchedulerTrigger; outcome: SchedulerOutcome; dueAt: string | null; startedAt: string; finishedAt: string | null;
  ticketId: string | null; reason: string | null; executionId?: string | null; deliverableId?: string | null;
  /** What the run's agent execution cost, in the history (null when unknown; absent in the snapshot). */
  costUsd?: number | null;
}
/** Where a Scheduler stands, as the snapshot gives it (mirrors `SchedulerView` in the server's `factory/scheduler.ts`). */
export interface SchedulerState {
  nextRunAt: string | null;
  /** Its slots in the next 24 hours, `nextRunAt` first: the dock lays them on its day. Absent from an older server. */
  upcoming?: string[];
  gap: string | null; paused: { at: string; reason: string | null } | null; failures: number;
  /** Runs in flight; `executionId` once the agent has started (its live log), null before. */
  running: { runId: string; trigger: SchedulerTrigger; startedAt: string; executionId?: string | null }[];
  last: Omit<SchedulerRun, 'machineId'> | null; today: number;
}
/**
 * Where tickets come in from another tool over HTTP: a Desk fed by `POST /hooks/factory/<identifier>`. Each call that
 * carries its key creates a ticket born here; an arm takes it out. Its key, log and counters are never in the layout.
 */
export interface WebhookSpec extends MachineBase {
  kind: 'webhook';
  /** The end of its address: `[a-z0-9]` words joined by dashes, 64 at most, unique among the webhooks of the floor. */
  identifier: string;
  /** The board is required before a key; type and priority are what a call that sends none gets. */
  defaults?: DeskDefaults;
  /** Paused: calls get 503, nothing is created. */
  off?: boolean;
  /** It came with an imported floor: its popup says it has no key until one is made. `from`: its identifier in the file, taken here. */
  imported?: { from?: string };
}
/** Where a webhook stands: whether it has a key, and the calls of the last 24 hours. */
export interface WebhookState { hasKey: boolean; received24h: number; refused24h: number }
/** One line of a webhook's log (`repeat` refusals of one code and reason within a minute). */
export interface WebhookCall { id: string; machineId: string; at: string; status: number; reason: string | null; ticketId: string | null; ticketDisplayId: number | null; repeat: number; minute: string }
export interface WebhookCalls { calls: WebhookCall[]; received24h: number; refused24h: number; key: { prefix: string; createdAt: string; lastUsedAt: string | null } | null }
/** A GitHub Project, as a pasted URL named it. `title` is its display name ("SaaS"). */
export interface GithubProject { ownerType: 'org' | 'user'; owner: string; number: number; title: string }
/**
 * Where tickets come in from a GitHub Project: a dock of 3 by 3 that pulls the Project's issues matching its filter,
 * every `everySec`, and creates one ticket per issue entering the filter (#864). A pasted project or view URL only
 * prefills `project` and `filter`; it is never kept. Its log, counters and import live on the server, never here.
 */
export interface GithubIntakeSpec extends MachineBase {
  kind: 'github';
  /** Set once by the server from the first name saved (`github:<slug>` tag); sent back only as it came. */
  slug?: string;
  project?: GithubProject;
  /** Free text, as typed; empty is every issue of the Project. */
  filter?: string;
  defaults?: DeskDefaults;
  /** One of 60, 300, 900, 1800, 3600; 300 when unset. */
  everySec?: number;
  /** Paused: nothing is pulled at the interval (Pull now and Import existing still work). */
  off?: boolean;
}
/** Where a GitHub Intake stands (the snapshot's `githubIntakes`, mirrors `GithubIntakeView` on the server). */
export interface GithubIntakeView {
  /** Save and start was done. False: "Not set up", nothing is pulled. */
  started: boolean;
  lastPullAt: string | null;
  lastPullOk: boolean | null;
  lastError: string | null;
  rateLimitedUntil: string | null;
  nextPullAt: string | null;
  pulling: boolean;
  created24h: number;
  skipped24h: number;
  import: { total: number; done: number; failed: number; waiting: boolean } | null;
}
export type GithubLogKind = 'created' | 'skipped' | 'files' | 'norepo' | 'empty' | 'failed' | 'error' | 'import' | 'filter';
/** One line of a GitHub Intake's log. */
export interface GithubLogRow {
  id: string; at: string; kind: GithubLogKind;
  /** What the line says after its label: a reason, a count, file names and reasons. */
  text: string | null;
  ticketId: string | null; ticketDisplayId: number | null;
  /** `ODYS-TRAVEL/odys-saas#2187` */
  issueKey: string | null; issueTitle: string | null;
  /** Consecutive "Pull · nothing new". */
  repeat: number;
}
/** How floors saved before `ItemRule` wrote a rule: read as a drop rule on "contains". */
export interface DropRule { field: 'author' | 'title' | 'text'; contains: string }
/**
 * A rule of an intake, on a field every item has or on one of its source's (`itemSources.ts`): a drop rule drops what
 * it matches; keep rules (`keep`) let in only what one of them matches. `is` and `is not` take values separated by commas.
 */
export interface ItemRule { field: string; op: 'contains' | 'is' | 'is_not'; value: string; keep?: boolean }
export type ItemFields = Record<string, string | string[] | boolean>;
/**
 * Where items of one source come in: a dock of 3 by 2. An item waits in it while its conversation moves, and leaves
 * once it has been quiet for `quietSec`; what a rule recognises is dropped there and counted.
 */
export interface IntakeSpec extends MachineBase {
  kind: 'intake'; source: ItemSource; quietSec?: number; rules?: ItemRule[]; /** Floors saved before `rules`. */ drop?: DropRule[];
  /** Which intake of its source is served first when several see the same item (1 first, dense per source). */
  priority?: number;
  /** A pulled source (Gmail): its own search, run every `everySec`. */
  query?: string; everySec?: number;
}
/** Where an intake stands: what it dropped over 24 hours; for a pulled one, its last pull and what went wrong with it. */
export interface IntakeState { dropped: number; pulledAt?: string | null; pullError?: string | null }
/** Where an Area's name is written: in one of its corners, or over or under it. */
export type AreaLabel = 'tl' | 'tr' | 'bl' | 'br' | 'above' | 'below';
/**
 * A part of the floor named as a place ("Build line"): a rectangle of tiles, a name, a colour. Decor: the engine
 * ignores it, it takes no tile (machines stand on it), nothing links it to them, and out of build mode it answers no
 * click. Seen from three quarters it is a platform that raises what stands wholly on it.
 */
export interface AreaSpec extends MachineBase { kind: 'area'; name: string; color: string; label?: AreaLabel }
export type MachineSpec = BeltSpec | ArmSpec | StationSpec | ZoneSpec | ExitSpec | LabelSpec | BridgeSpec | TeleporterSpec | AreaSpec | DeskSpec | IntakeSpec | SchedulerSpec | WebhookSpec | GithubIntakeSpec;
export type MachineKind = MachineSpec['kind'];

/** `version` says what the document means; the engine sets it, and starts a floor over when it cannot carry an older one across. */
export interface FactoryLayout { version?: number; w: number; h: number; machines: MachineSpec[] }
export interface FactorySettings {
  maxRunsPerHour: number; maxConcurrentRuns: number; /** The emergency stop is on: nothing moves, nothing runs. */ halted?: boolean;
  /** The saved selections (Shift+1…9, Shift+0), slot by slot: kept with the floor so a reload does not lose them. */
  groups?: Selection[];
  /** The floor's colour (`#rrggbb`) and its place among the others, 1 for the ground floor. */
  color?: string;
  position?: number;
}

/** A floor of the factory as the rail, the stack and the Floor menu list it, from the ground up. */
export interface FactoryFloorInfo { id: string; name: string; color: string; position: number; home: boolean }
export interface FactoryFloorSummary extends FactoryFloorInfo { machines: number; tickets: number; items: number; running: number; needs: number }

export type TicketPhase = 'loose' | 'belt' | 'arm' | 'wait' | 'running' | 'review' | 'question' | 'failed' | 'aside' | 'out' | 'zone' | 'port';
/** The three ways a ticket is set aside in its station: the agent asked, the run failed, or a human took it. It waits there to be put back. */
export const SET_ASIDE: readonly TicketPhase[] = ['question', 'failed', 'aside'];
/** The stations that run something: they have a switch, and tickets can be set aside in them. */
export const RUNS: readonly StationExec[] = ['agent', 'skill', 'panel', 'script', 'jev', 'split'];
export interface FactoryTicketInfo {
  id: string; displayId: number; title: string; type: string; priority: string; status: TicketStatus; tags: string[];
  boardId: string; complexity: string | null; favorite: boolean;
  /** Absent on a snapshot from a server older than this field. */
  blocked?: boolean;
  /** When it is due (ISO); absent on a snapshot from a server older than this field. */
  dueDate?: string | null;
  /** Its repositories (`org/name`), and its other links: pull requests (`org/name#n`), how many GitHub issues and Slack messages. */
  repos?: string[];
  links?: { prs: string[]; issues: number; slack: number };
  /** What GitHub said of its pull requests: only while an arm or a toll that looks at them is in front of it. */
  github?: GithubSnapshot;
}
export interface PrSnapshot {
  ref: string; repo: string; number: number;
  state: 'OPEN' | 'MERGED' | 'CLOSED'; isDraft: boolean; ciStatus: 'none' | 'running' | 'failed' | 'passed';
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  mergeStateStatus?: 'BEHIND' | 'BLOCKED' | 'CLEAN' | 'DIRTY' | 'DRAFT' | 'HAS_HOOKS' | 'UNKNOWN' | 'UNSTABLE';
  unknownSince?: string;
}
export interface GithubSnapshot {
  status: 'pending' | 'ok' | 'error'; readAt: string | null; error?: string; prs: PrSnapshot[]; detail?: boolean;
  /** An arm or a toll is waiting on it right now: the ticket carries "GitHub…". */
  waiting?: boolean;
}
export interface FactoryTicket {
  ticketId: string; machineId: string | null; info: FactoryTicketInfo | null;
  x: number; y: number; phase: TicketPhase; p: number; fx: number; fy: number;
  outcome: string; released: boolean; since: string; runId: string | null; note: string;
  /** Zones: released by this arm (its id), picked by hand: it alone takes the ticket out. */
  releasedTo?: string;
  /** When it was handed over to the Factory (ISO). */
  handedAt: string;
  /** While it runs: when its run started (ISO); `since` counts a wait for a free place too. Absent from a server older than it. */
  runStartedAt?: string;
  /** Set on an item, which is not a ticket: where it came from. Its `info.type` is `src:<source>`. */
  item?: FactoryItemInfo;
  /**
   * An agent someone launched by hand (an @mention, a skill, a panel, a workflow) runs on it: it waits for no one
   * meanwhile, wherever it stands. Mirrors `FactoryAgentRun` in the server's `factory/engine.ts`.
   */
  agentRun?: { executionId: string; startedAt: string };
  /** Let out by a zone that runs its agent on each ticket, and not gone yet: where that run stands. Mirrors `FactoryReleaseRun`. */
  releaseRun?: { status: 'open' | 'running' | 'failed'; attempts: number; error: string | null };
  /**
   * How its last run in this station ended, from the snapshot or the patch where it ended and while it stays there:
   * how long it took, and what it cost (null when not known: a script, a read that failed). Absent from a server older
   * than it. Mirrors `FactoryLastRun` in the server's `factory/engine.ts`.
   */
  lastRun?: { ok: boolean; ms: number; costUsd: number | null };
  /** Sent on by a dispatch station and still on it: the rule that held, from 0 (-1: none, the fallback). Absent from a server older than it. */
  dispatchRule?: number;
}
export interface FactoryItemInfo { source: ItemSource; author: string; excerpt: string; url: string | null; messages: number; lastActivityAt: string; /** What its source says of it beyond that. Absent on a server older than this field. */ fields?: ItemFields }
/** The paces the engine moves by (mirrors `FloorPace` in the server's `factory/engine.ts`): read them through `pace.ts`. */
export interface FloorPace {
  /** Tiles a belt carries a ticket per second, and how many times faster a fast belt does. */
  beltSpeed: number;
  fastBelt: number;
  /** Seconds an arm takes to swing one way, and how many times faster a fast arm swings. */
  armSwing: number;
  fastArm: number;
  /** A toll's arm swings in this share of an arm's time. */
  tollSwing: number;
  /** How long a ticket rests in a station once done, and in a teleporter, before it may be taken on. */
  stationRestMs: number;
  teleportRestMs: number;
}
export interface FactorySnapshot {
  floor: { id: string; name: string; layout: FactoryLayout; settings: FactorySettings };
  tickets: FactoryTicket[];
  arms: { id: string; p: number; state?: 'rest' | 'carry' | 'back'; carrying: string | null }[];
  /** Seconds an arm takes to swing one way. */
  armSwing?: number;
  /** Tiles a belt carries a ticket per second, and how many times faster a fast belt does. */
  beltSpeed?: number;
  fastBelt?: number;
  /** Every pace of the floor. Absent from a server older than it: `paceOf` fills it in. */
  pace?: FloorPace;
  runsLastHour: number;
  running: number;
  serverTime: string;
  /** Something to tell once (the floor was started over for a new layout version). */
  notice?: string | null;
  /** GitHub could not be asked the last time (and when): conditions on pull requests do not hold until it answers. */
  github?: { error: string; at: string } | null;
  /** What each intake dropped over the last 24 hours, by its id. */
  intakes?: Record<string, IntakeState>;
  /** Where each Scheduler stands, by its id. */
  schedulers?: Record<string, SchedulerState>;
  /** Each batch zone, by its id: its open lot and its next slot. */
  lots?: Record<string, ZoneLotView>;
  /** Each zone that has opening hours, by its id: whether it is open now, and when that changes; and any zone but a batch one that lacks something to let out by itself (`gap`). */
  zones?: Record<string, ZoneHoursView>;
  /** Each webhook, by its id: whether it has a key, and its 24-hour counters. */
  webhooks?: Record<string, WebhookState>;
  /** Each GitHub Intake, by its id: whether it was started, its last pull, its 24-hour counters, an import in progress. */
  githubIntakes?: Record<string, GithubIntakeView>;
  /** The server's live feed, and the last of its patches this snapshot already holds (see `FactoryPatch`). */
  epoch?: string;
  seq?: number;
}
/**
 * What changed on the floor, pushed on the `factory` WS channel (`factory:patch`) to the pages watching it. Mirrors
 * `FactoryPatch` in the server's `factory/factory-feed.ts`. Tickets come whole; `seq` follows on from the one before
 * under the same `epoch`, or a patch was missed and the floor is read again.
 */
export interface FactoryPatch {
  /** The floor it is about: a factory has several, each with its own feed. Absent from a server that knows one floor. */
  floorId?: string;
  epoch: string;
  seq: number;
  tickets: FactoryTicket[];
  removed: string[];
  floor?: FactorySnapshot['floor'];
  arms: FactorySnapshot['arms'];
  armSwing?: number;
  beltSpeed?: number;
  fastBelt?: number;
  pace?: FloorPace;
  runsLastHour: number;
  running: number;
  notice?: string | null;
  github?: { error: string; at: string } | null;
  /** What each intake dropped over the last 24 hours, by its id: every intake's, when one count changed. */
  intakes?: Record<string, IntakeState>;
  schedulers?: Record<string, SchedulerState>;
  /** Each batch zone, by its id: its open lot and its next slot. */
  lots?: Record<string, ZoneLotView>;
  /** Each zone that has opening hours, by its id: whether it is open now, and when that changes; and any zone but a batch one that lacks something to let out by itself (`gap`). */
  zones?: Record<string, ZoneHoursView>;
  webhooks?: Record<string, WebhookState>;
  /** Each GitHub Intake, by its id: whether it was started, its last pull, its 24-hour counters, an import in progress. */
  githubIntakes?: Record<string, GithubIntakeView>;
  serverTime: string;
}
/** A station visit, or a ticket reaching an exit (`startedAt` is then when it was handed over). */
export type RunExecutor = StationExec | 'exit';
export interface FactoryRun {
  id: string; ticketId: string; machineId: string; machineName: string; executor: RunExecutor;
  status: 'running' | 'completed' | 'failed' | 'needs_review' | 'question' | 'interrupted';
  outcome: string | null; executionId: string | null; error: string | null; startedAt: string; finishedAt: string | null;
  /** A visit to an item: what the station answered (an item has no thread), and the deliverable it produced. */
  reply?: string | null; deliverableId?: string | null;
  /** On a visit to an item, in a station's latest runs: which item, by its title and source. */
  item?: { title: string; source: ItemSource } | null;
  /** A visit to a Jev station: what Jev answered, and the lane the station's table chose. */
  verdict?: JevVerdict | null;
}
/** What one machine did over the period. Mirrors `MachineStats` in the server's `factory/stats.ts`. */
export interface MachineStats {
  machineId: string; name: string; executor: RunExecutor; onFloor: boolean;
  runs: number; completed: number; failed: number; questions: number;
  avgRunMs: number | null; avgHumanMs: number | null; humanWaits: number; humanMs: number;
  costUsd: number; outcomes: Record<string, number>;
  /** Read over the whole factory (`all`): the floor it stands on. */
  floorId?: string; floor?: string;
}
export interface FactoryStats {
  since: string; until: string; days: number; machines: MachineStats[];
  totals: { runs: number; failed: number; questions: number; costUsd: number; shipped: number; avgLeadMs: number | null; humanMs: number };
  /** How many tickets left by each exit, by machine id. */
  exits?: Record<string, number>;
  /** The same totals over the period of the same length just before: what each total's trend compares with. Absent from an older server. */
  previous?: FactoryStats['totals'];
  /** How `series` cuts the period. Absent from an older server. */
  bucket?: StatsBucket;
  /** The totals bucket by bucket (UTC-aligned, oldest first): what the production graph draws. Absent from an older server. */
  series?: SeriesPoint[];
}
/** How a period is cut for its series: by the hour, the UTC day, or the ISO week (Monday 00:00 UTC). */
export type StatsBucket = 'hour' | 'day' | 'week';
/** One bucket of a series: what started (or shipped) in it. `t` is its start, ISO UTC. */
export interface SeriesPoint { t: string; shipped: number; runs: number; failed: number; costUsd: number; humanMs: number; avgLeadMs: number | null }
/** Which total the production graph draws: the tile chosen. */
export type StatsMetric = 'shipped' | 'lead' | 'cost' | 'runs' | 'failed' | 'human';
/** What the floor is tinted by: nothing, money spent, run time, time waiting for a human, or what stands there now. */
export type Lens = 'none' | 'cost' | 'time' | 'human' | 'load';
/** When a run row belongs on a ticket's timeline: a shipment is dated by its arrival at the exit, not by the hand-over it starts from. */
export const runAt = (r: FactoryRun): string => (r.executor === 'exit' ? r.finishedAt ?? r.startedAt : r.startedAt);
export const byRunAt = (a: FactoryRun, b: FactoryRun): number => runAt(a).localeCompare(runAt(b));
export type Target = { machineId?: string; x?: number; y?: number };

/** Mirrors `QUESTION_OUTCOME` in the engine: the outcome of a run where the agent asked instead of answering. */
export const QUESTION_OUTCOME = 'question';

/** What a human is expected to do on a ticket: answer, decide, or look at a failure. Drives the "?" on the floor. */
export type HumanCall = 'question' | 'decision' | 'failed';
export function humanCall(t: FactoryTicket): HumanCall | null {
  /* an agent launched by hand works on it: what it waited for is being dealt with */
  if (t.agentRun) return null;
  if (t.phase === 'review') return 'decision';
  if (t.phase === 'failed') return 'failed';
  /* its zone's agent failed on it three times: set aside in the zone until someone retries it or lets it out */
  if (t.releaseRun?.status === 'failed') return 'failed';
  /* a question stays unanswered while the ticket travels (an arm filtered on "question"), until a station takes it again */
  if (t.phase === 'question' || t.outcome === QUESTION_OUTCOME) return 'question';
  return null;
}

/** What an exit sets its tickets to: done unless it is set to cancel them. Read it so, never `m.status` itself. */
export function exitStatus(m: ExitSpec): 'done' | 'cancelled' {
  return m.status === 'cancelled' ? 'cancelled' : 'done';
}

/** What is said of a ticket whose zone's agent failed on it, wherever it is said. */
export const RELEASE_RUN_FAILED = "Its zone's agent failed: retry it or let it out";

/** A ticket that waits for a human, and why. */
export function needsHuman(t: FactoryTicket): string | null {
  if (t.agentRun) return null;
  const call = humanCall(t);
  if (call === 'decision') return 'Waiting for your decision';
  if (call === 'question') return 'The agent asked a question';
  if (call === 'failed') return t.releaseRun?.status === 'failed' ? RELEASE_RUN_FAILED : 'The run failed';
  if (t.phase === 'aside') return 'Set aside: waiting to be put back';
  if (t.phase === 'loose') return 'Lying on the floor';
  return null;
}

/** A ticket a station is working on (held, running, or done and not yet taken) can be set aside in it; nothing else can. */
export function canSetAside(t: { phase: TicketPhase }, machine: MachineSpec | null | undefined): boolean {
  return !!machine && machine.kind === 'station' && RUNS.includes(machine.exec) && (t.phase === 'wait' || t.phase === 'running' || t.phase === 'out');
}

/** What is selected on the floor: one machine, several (build mode), a ticket, or several tickets (a frame dragged out of build mode). */
export type Selection = { machine: string } | { machines: string[] } | { ticket: string } | { tickets: string[] } | null;

/** The sixteen colours offered first wherever a colour is picked in the factory (floor, area, label, arm, teleporter), each bright enough to read on a dark or a light theme; `FactoryColourPicker` adds the full wheel after them. */
export const PALETTE: readonly { name: string; hex: string }[] = [
  { name: 'Grey', hex: '#a1a1aa' }, { name: 'White', hex: '#f4f4f5' }, { name: 'Red', hex: '#ef4444' }, { name: 'Rose', hex: '#fb7185' },
  { name: 'Orange', hex: '#fb923c' }, { name: 'Amber', hex: '#f59e0b' }, { name: 'Yellow', hex: '#facc15' }, { name: 'Lime', hex: '#a3e635' },
  { name: 'Green', hex: '#22c55e' }, { name: 'Teal', hex: '#2dd4bf' }, { name: 'Cyan', hex: '#22d3ee' }, { name: 'Sky', hex: '#38bdf8' },
  { name: 'Blue', hex: '#60a5fa' }, { name: 'Indigo', hex: '#818cf8' }, { name: 'Purple', hex: '#c084fc' }, { name: 'Pink', hex: '#f472b6' },
];
export const LABEL_COLORS = ['#a1a1aa', '#c084fc', '#60a5fa', '#2dd4bf', '#4ade80', '#facc15', '#fb923c', '#f87171'];

/** A machine that has something to set up or to show in its own popup: everything but what only carries tickets. */
export const hasPopup = (m: { kind: MachineSpec['kind']; set?: unknown }): boolean => (m.kind !== 'belt' || m.set !== undefined) && m.kind !== 'bridge';
/** A belt that carries a Set gantry. */
/** A belt that carries a toll: a gantry with something to reject, and an arm for it. */
export const isToll = (m: MachineSpec | null | undefined): m is BeltSpec & { set: SetOp[]; toll: { when: ArmCondition[]; out: Dir; mode?: TollMode } } => !!m && m.kind === 'belt' && !!m.toll;
export const isGantry = (m: MachineSpec | null | undefined): m is BeltSpec & { set: SetOp[] } => !!m && m.kind === 'belt' && m.set !== undefined;

/** What left the floor by one exit over a period (`GET /api/factory/exits/:id/log`): the tickets it shipped, as they are now, and the items archived there. */
export interface ExitLog {
  /** The exit asked for, or null for every exit of the floor; `exits` names each one that appears. */
  machineId: string | null; days: number; since: string;
  /** Read over the whole factory (`all`): each exit says its floor. */
  exits: { machineId: string; name: string; onFloor: boolean; floorId?: string; floor?: string }[];
  tickets: { machineId: string; ticketId: string; displayId: number | null; title: string; type: string; priority: string; boardId: string | null; status: string | null; archived: boolean; tags: string[]; handedAt: string; shippedAt: string; outcome: 'shipped' | 'cancelled' }[];
  items: { machineId: string; itemId: string; source: ItemSource; title: string; author: string; url: string | null; tags: string[]; handedAt: string; shippedAt: string }[];
}

/** How an archived item left: by hand (Archive, Give back), by an exit, or dropped by a rule of its intake. */
export type ArchivedReason = 'junk' | 'exit' | 'dropped';
/** An archived item, as the list of them gives it (`GET /api/factory/items/archived`). */
export interface ArchivedItem {
  itemId: string; source: ItemSource; title: string; author: string; url: string | null; tags: string[];
  intakeId: string | null; reason: ArchivedReason | null; /** The exit it left by, when that was kept. */ exitId: string | null;
  archivedAt: string; createdAt: string; messages: number; lastActivityAt: string; excerpt: string; fields: ItemFields;
  /** The floor it was archived on. */
  floorId?: string; floor?: string;
}
