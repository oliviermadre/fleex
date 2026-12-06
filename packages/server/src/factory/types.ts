import type { TicketStatus } from '@fleex/shared';
import type { SetOp } from './set-ops.js';
import type { ScriptSpec } from './script-runner.js';
import type { DispatchRule } from './dispatch.js';
import type { JevSpec, JevVerdict } from './jev.js';
export type { DispatchRule } from './dispatch.js';
export type { ScriptSpec, ScriptLine } from './script-runner.js';
export type { SetOp } from './set-ops.js';

/** 0 east, 1 south, 2 west, 3 north. */
export type Dir = 0 | 1 | 2 | 3;
export const DX = [1, 0, -1, 0] as const;
export const DY = [0, 1, 0, -1] as const;

export type StationExec = 'agent' | 'skill' | 'panel' | 'script' | 'jev' | 'human_gate' | 'native' | 'dispatch' | 'split';
/** What an arm can look at on a ticket, and how it compares it. */
export type ArmField = 'type' | 'priority' | 'complexity' | 'board' | 'favorite' | 'tag' | 'tagkey' | 'outcome'
  /* the links of the ticket: its repositories, its pull requests (read on GitHub), its GitHub issues, its Slack messages */
  | 'repo' | 'pr' | 'prcount' | 'issue' | 'slack'
  /* time: how long the ticket has waited where it stands, and the clock on the wall (days of the week, hours, a time zone) */
  | 'waited' | 'clock';
export type ArmOp = 'is' | 'is_not' | 'gte' | 'lte' | 'gt' | 'lt' | 'between'
  /* repositories, as a set: `values` are `org/name` refs, or `*` for any repository */
  | 'any_of' | 'all_of' | 'exactly' | 'none_of' | 'count_is' | 'count_gte' | 'count_lte'
  /* pull requests: at least one, every one (and at least one), none, matches every state token of `values` */
  | 'some' | 'every' | 'no';
/**
 * One thing an arm asks of a ticket. `values` are type names, priorities, complexity points, board ids, tags or
 * station outcomes; `none` stands for no type, no priority or not estimated. `between` takes two, the ordered
 * operators one, `is` and `is_not` any number (any of them). A favourite condition carries no value that matters.
 * `tagkey` compares the value of a `key:value` tag: its values are the key, then what to compare to (see `tags.ts`).
 * `waited` (`gte` only) takes one duration, a whole number and a unit (`90s`, `45m`, `2h`, `3d`): it holds once the
 * ticket has stood that long where it is (in its zone, or done in its station). `clock` (`is`, `is_not`) takes the days
 * (`mon,tue,…`, or `*`), the hour it opens, the hour it shuts (`HH:MM`; shutting before it opens runs past midnight)
 * and an IANA time zone: it holds while the clock on the wall is inside that window.
 */
export interface ArmCondition { field: ArmField; op: ArmOp; values: string[] }

interface MachineBase { id: string; x: number; y: number; w: number; h: number; name?: string }
/** One tile, one ticket: pushes it to the tile it points at when that tile can take it. */
export interface BeltSpec extends MachineBase {
  kind: 'belt'; dir: Dir;
  /** A fast belt: it carries a ticket across its tile in half the time. */
  fast?: boolean;
  /**
   * A Set gantry over the tile: what it does to every ticket that goes under it (see `set-ops.ts`). The ticket stops
   * in the middle of the tile until what was changed is written on it, then goes on. Present, even empty, the belt
   * carries a gantry.
   */
  set?: SetOp[];
  /**
   * A toll: the gantry with something to reject. Once the gantry has done its work on a ticket, the ticket is tested
   * against these conditions; if any of them holds, the toll's own arm takes it off the belt and puts it on the tile
   * next to it, on the side `out` (across the belt). Otherwise it goes on. So "add 1 to passes, reject when passes
   * is above 3" lets a ticket round a loop three times.
   */
  toll?: { when: ArmCondition[]; out: Dir; mode?: TollMode };
}
/**
 * How a toll reads its conditions. `reject` (the default, and what a toll without `mode` is): it rejects the ticket
 * when any of them holds. `pass`: it lets the ticket through when all of them hold, and rejects it otherwise.
 */
export type TollMode = 'reject' | 'pass';
/** Takes from the tile behind it, drops on the tile in front; with conditions, only a ticket that meets them all. */
export interface ArmSpec extends MachineBase {
  kind: 'arm'; dir: Dir;
  when?: ArmCondition[];
  /** The colour it was given by hand, as `#rrggbb`. Without one the page gives it its own: grey, or amber when it has conditions. */
  color?: string;
  /** How floors saved before `when` wrote a single condition. Still read; rewritten as `when` at the next save. */
  filter?: { field: string; values: string[] } | null;
  /** A fast arm: it swings twice as fast, there and back, as a fast belt carries twice as fast. */
  fast?: boolean;
}
export interface StationSpec extends MachineBase {
  kind: 'station';
  exec: StationExec;
  /** Persona name, skill command name or panel name. Unused by gates and native stations. */
  ref?: string;
  mode?: 'talk' | 'plan' | 'edit';
  /** Agent and skill stations: the model to run on instead of the persona's own (a skill's persona). Empty: the persona's. */
  model?: string;
  prompt?: string;
  /** The first one is the way forward. Each one leaves through the arm whose `outcome` filter holds it. */
  outcomes: string[];
  /**
   * How many tickets it works on at once: full, it takes nothing more and whatever feeds it backs up on the belts.
   * A ticket set aside in it (a question, a failed run, one a human stopped) no longer takes one of these places.
   */
  cap: number;
  /** Agent, skill and panel stations: switched off, it still takes tickets in but starts nothing on them. */
  off?: boolean;
  /** Native stations: the status to set. */
  sets?: TicketStatus;
  /** A script station: the shell commands it runs for a ticket (see `script-runner.ts`). */
  script?: ScriptSpec;
  /**
   * A dispatch station (see `dispatch.ts`): its table, tried in order, the first rule that holds naming the lane; and
   * the lane of what no rule takes. Its `outcomes` follow from them.
   */
  rules?: DispatchRule[];
  fallback?: string;
  /**
   * Who answers the questions of this station's agent (piste 1, Andon): the chief that covers it (the default, when the
   * chief mode is on and one covers it), or always the human (`human`), whatever the chiefs cover.
   */
  andon?: 'chief' | 'human';
  /** A gate: how far its decisions are handed to the chief that covers it (piste 2). Without it, manual. */
  delegate?: GateDelegation;
  /**
   * An agent station on trial (piste 6, Kaizen): a share of its runs goes to this variant (another prompt, another
   * model), named "<station> · B" in its runs, so the two can be compared before one is kept.
   */
  variant?: StationVariant;
  /** A Jev station (see `jev.ts`): what it asks Jev, and the table that turns the answers into a lane. Its `outcomes` follow from it. */
  jev?: JevSpec;
  /** A splitter (see `split.ts`): how many tickets it may create from one, and whether it makes an epic of them. */
  split?: SplitSettings;
}
/** The five rungs of the delegation ladder of a gate. */
export type DelegationLevel = 'manual' | 'shadow' | 'sampled' | 'delegated' | 'rule';
export const DELEGATION_LEVELS: readonly DelegationLevel[] = ['manual', 'shadow', 'sampled', 'delegated', 'rule'];
export interface GateDelegation {
  level: DelegationLevel;
  /** Sampled: the share of tickets the chief decides (0..1); the others stay the human's, and teach it. */
  sample?: number;
  /** Rule: what the chief learnt, applied with no agent; a ticket no rule takes waits for the human. */
  rules?: DispatchRule[];
}
export interface StationVariant { prompt?: string; model?: string; share: number; label?: string; since?: string }
/** What a zone does when it is a workbench (piste 4, Atelier): the chief convenes these personas on what enters it. */
export interface BenchSpec { personas: string[]; rounds?: number; budgetUsd?: number; split?: boolean }
/**
 * What a splitter is allowed: `max` tickets from one (2 to 20, 8 unless said); `epic` says whether the tickets it
 * creates are gathered in an epic (`auto`: its agent decides; `always`; `never`); `resplit` lets a ticket that was itself
 * born of a split be split again (off unless said: such a ticket goes straight through, by `pass`).
 */
export interface SplitSettings { max?: number; epic?: 'auto' | 'always' | 'never'; resplit?: boolean }
/** Where tickets wait. Sets a status on entry; an arm only takes what has been released. */
export interface ZoneSpec extends MachineBase {
  kind: 'zone'; status?: TicketStatus | ''; release: 'manual' | 'auto' | 'batch'; limit?: number;
  /** A zone that lets its tickets out together, as a lot (`release: 'batch'`, see `lots.ts`). */
  batch?: ZoneBatch;
  /** Where a ticket lands when it is handed over without saying where. One per floor. */
  inbound?: boolean;
  /** Its tickets wait for someone (a zone of work done by hand): the page lists them under Needs you while they are in it. */
  needsYou?: boolean;
  /** A workbench (Atelier): the chief convenes personas on each ticket that enters, then lets it go. */
  bench?: BenchSpec;
}
/** Sets the ticket to its `status` (done by default) and hands it back to plain Fleex. Items are archived either way. */
/**
 * When a zone forms a lot, and what is done on it before it leaves. A lot forms when `size` tickets wait, or at each
 * slot of `schedule` (read in `timezone`) for what was already waiting then; with both, whichever comes first. With
 * `run`, a persona runs once on the whole lot (the tickets are given to it by the Factory, never read by it), what it
 * answers is written in the thread of each, and only then do they leave.
 */
export interface ZoneBatch {
  size?: number;
  schedule?: SchedulerSchedule;
  timezone?: string;
  run?: { persona: string; model?: string; prompt: string };
}
export interface ExitSpec extends MachineBase { kind: 'exit'; status?: 'done' | 'cancelled' }
export interface LabelSpec extends MachineBase { kind: 'label'; text: string; color?: string }
/**
 * Where two belts cross: one tile, two lanes. A ticket that enters keeps going straight, so a line
 * running east-west and a line running north-south pass over each other without mixing.
 */
export interface BridgeSpec extends MachineBase { kind: 'bridge' }
/**
 * A jump across the floor, on one tile. A departure takes one ticket (from an arm, a belt or a hand) and sends it to
 * the arrival it is set to (`to`, that arrival's id) as soon as that arrival is free. An arrival holds one ticket:
 * nothing on the floor can put one in it, it only receives from its departures, and an arm takes the ticket out.
 * Several departures can lead to one arrival: their tickets wait where they are, the one that came first goes first.
 */
export interface TeleporterSpec extends MachineBase {
  kind: 'teleporter'; role: 'departure' | 'arrival';
  to?: string;
  /** The floor its arrival stands on, when it is not this one: a departure may lead to another floor of the factory. */
  toFloor?: string;
  /** The colour it was given by hand, as `#rrggbb`: paint, nothing more. */
  color?: string;
}
/**
 * Where a ticket is born on the floor: the ticket creation form opens on it, and the ticket it creates is handed over
 * to the Factory right there. Nothing on the floor can put a ticket into a desk; an arm takes what it holds out, at
 * once. `defaults` prefill the form (board, type, priority): a "Bug desk" wired to a line of fixes routes by being used.
 */
export interface DeskSpec extends MachineBase {
  kind: 'desk';
  defaults?: { boardId?: string; type?: string; priority?: string };
}
/** When a Scheduler runs: every day at a time, or a cron of five fields; both read in the Scheduler's time zone. */
export type SchedulerSchedule = { mode: 'daily'; time: string } | { mode: 'cron'; cron: string };
/**
 * A dock that has a clock and an agent (`scheduler.ts`): at each slot of its schedule, or on Run now, it runs its persona
 * with its prompt and no ticket. The agent answers with one ticket at most; the Factory creates it on `defaults.boardId`,
 * tags it `source:scheduler` and `scheduler:<slug>`, and it is born on this dock, released at once, as at a desk. Nothing
 * on the floor can put a ticket into it. Its run state (next slot, failures, pause, history) is kept apart from the layout.
 */
export interface SchedulerSpec extends MachineBase {
  kind: 'scheduler';
  /** Set once, from the first name saved, and never computed again: the tag the arms route on survives a rename. */
  slug?: string;
  persona?: string;
  model?: string;
  prompt?: string;
  repos?: string[];
  schedule?: SchedulerSchedule;
  timezone?: string;
  defaults?: { boardId?: string; type?: string; priority?: string };
  /** The switch: off, no slot runs (Run now still does). Off when placed. */
  on?: boolean;
}
/**
 * Where tickets come in from another tool over HTTP (`webhooks.ts`): a Desk fed by `POST /hooks/factory/<identifier>`.
 * Each call that carries the machine's key creates a real ticket, born here, and the first arm that wants it takes it
 * out. Nothing on the floor can put a ticket into it. Its key, its log of calls and its counters are kept outside the
 * layout (`factory_webhook_*`): they never travel with a floor.
 */
export interface WebhookSpec extends MachineBase {
  kind: 'webhook';
  /** The slug of its address: `[a-z0-9]` words joined by dashes, 64 characters at most, unique among the webhooks of the floor. */
  identifier: string;
  /** The board is required before a key can be generated; type and priority are what a caller that sends none gets. */
  defaults?: { boardId?: string; type?: string; priority?: string };
  /** Paused: every call gets 503 and nothing is created. The same switch as a station's (`/power`). */
  off?: boolean;
  /**
   * It came with an imported floor: it has no key, and its popup says so until one is made. `from` is the identifier it
   * had in the file, when that one was taken here and it got another.
   */
  imported?: { from?: string };
}
/**
 * Where tickets come in from a GitHub Project (`github-intake.ts`): a dock that, at its interval, reads the issues of
 * `project` that satisfy `filter` and creates a ticket for each one that entered the filter since its last pull and has
 * none yet. A ticket is born here, released at once, as at a webhook. Nothing on the floor can put a ticket into it.
 * Its run state (what matched at the last pull, its log, its counters, an import in progress) is kept outside the
 * layout (`factory_github_*`): it never travels with a floor, so an imported one starts "Not set up".
 */
export interface GithubIntakeSpec extends MachineBase {
  kind: 'github';
  /** Set once, from the first name saved, and never computed again: `github:<slug>` survives a rename. */
  slug?: string;
  /** The Project, read from a pasted URL; `title` is its name, read again at each save. No view is ever kept (D2). */
  project?: GithubProjectRef & { title: string };
  /** As typed; empty is every issue of the Project (D12). */
  filter?: string;
  defaults?: { boardId?: string; type?: string; priority?: string };
  /** One of `GITHUB_EVERY`, 300 by default. */
  everySec?: number;
  /** Paused: nothing is pulled at the interval (Pull now and Import existing still work). */
  off?: boolean;
}
export interface GithubProjectRef { ownerType: 'org' | 'user'; owner: string; number: number }
export const GITHUB_EVERY: readonly number[] = [60, 300, 900, 1800, 3600];
/** Where a GitHub Intake stands, as the page draws it (`GithubIntakeService.view`). */
export interface GithubIntakeView {
  started: boolean;
  lastPullAt: string | null; lastPullOk: boolean | null; lastError: string | null;
  rateLimitedUntil: string | null; nextPullAt: string | null; pulling: boolean;
  created24h: number; skipped24h: number;
  import: { total: number; done: number; failed: number; waiting: boolean } | null;
}
/** Where a webhook stands, as the page draws it: whether it has a key, and the calls of the last 24 hours. */
export interface WebhookState { hasKey: boolean; received24h: number; refused24h: number }
/** Where items come from. `manual` is an item made by hand (a test, or a source not connected yet). */
export type ItemSource = 'slack' | 'gmail' | 'github' | 'manual';
export const ITEM_SOURCES: readonly ItemSource[] = ['slack', 'gmail', 'github', 'manual'];
/** How floors saved before `ItemRule` wrote a rule: still read, rewritten as a rule at the next save. */
export interface DropRule { field: 'author' | 'title' | 'text'; contains: string }
/**
 * A rule of an intake, on a field every item has (author, title, text) or on one of its source's own (`item-sources.ts`).
 * A drop rule drops what it matches; keep rules (`keep`) let in only what one of them matches. What is dropped never
 * reaches the floor. `contains` and `is` ignore case; `is` and `is not` take several values, separated by commas.
 */
export interface ItemRule { field: string; op: 'contains' | 'is' | 'is_not'; value: string; keep?: boolean }
/** What a source says of an item beyond what every item has: a channel, a label, a repository (see `item-sources.ts`). */
export type ItemFields = Record<string, string | string[] | boolean>;
/**
 * Where items of one source come in (picked on `docs/factory/intake.html`, I1): a dock of 3 by 2. An item waits in it
 * while its conversation moves, and is let out once it has been quiet for `quietSec`; an arm then takes it. What the
 * rules recognise (a newsletter, a bot) is dropped there, counted, and never reaches the floor. Nothing on the floor
 * can put anything into it.
 */
export interface IntakeSpec extends MachineBase {
  kind: 'intake'; source: ItemSource;
  /** Seconds a conversation must have been quiet before its item leaves. 0: at once. */
  quietSec?: number;
  /**
   * Which intake of its source is served first when several want the same item (1 first). Kept dense, 1 to n per
   * source, by the save. An item that waits on the dock of an intake served later is taken over by one served first
   * that sees it too: once an arm took it out, it stays on its lane.
   */
  priority?: number;
  /** A source that is pulled (Gmail): its own search, run every `everySec`, for what came since the last pull. */
  query?: string;
  everySec?: number;
  rules?: ItemRule[];
  /** Floors saved before `rules`: read, and rewritten as drop rules. */
  drop?: DropRule[];
}
/** Where an Area's name is written: in one of its corners, or over or under it. */
export type AreaLabel = 'tl' | 'tr' | 'bl' | 'br' | 'above' | 'below';
export const AREA_LABELS: readonly AreaLabel[] = ['tl', 'tr', 'bl', 'br', 'above', 'below'];
/**
 * A part of the floor named as a place ("Build line"): a rectangle of tiles, a name, a colour. Decor: the engine
 * ignores it, it takes no tile (machines stand on it), and nothing links it to them. Two areas never cross: one lies
 * wholly inside the other, or they do not meet.
 */
export interface AreaSpec extends MachineBase { kind: 'area'; name: string; color: string; label?: AreaLabel }
/**
 * A chief (`chief.ts`): a dock of 3 by 3 that runs no ticket itself. It covers part of the factory (a floor, areas,
 * stations), and there it answers the agents' questions, decides at the gates it is delegated, convenes workbenches,
 * proposes improvements and takes deposits, each as its mandate allows. Its duty says how much it does:
 * `on` acts, `prepare` only drafts for the human to send (and watches the gates in shadow), `off` is out of office.
 * Nothing on the floor can put a ticket into it, and it never moves one: it acts where the ticket is.
 */
export interface ChiefSpec extends MachineBase {
  kind: 'chief';
  persona?: string;
  model?: string;
  /** What it is told beyond its persona: how this team wants things decided. */
  prompt?: string;
  duty?: ChiefDuty;
  cover?: ChiefCover;
  mandate?: ChiefMandate;
  /** What it may spend a day, in dollars; past it, it only prepares. 0 or none: no cap. */
  budgetUsdPerDay?: number;
  /** Where what is deposited with it lands (a desk or a zone of this floor); the Inbound without one. */
  desk?: string;
}
export type ChiefDuty = 'on' | 'prepare' | 'off';
export const CHIEF_DUTIES: readonly ChiefDuty[] = ['on', 'prepare', 'off'];
/** Where a chief intervenes: its whole floor, areas (by id), stations (by id), less the machines and areas excepted. */
export interface ChiefCover { floor?: boolean; areas?: string[]; stations?: string[]; except?: string[] }
export interface ChiefMandate { andon?: boolean; gates?: boolean; atelier?: boolean; kaizen?: boolean; deposit?: boolean }
export const CHIEF_MANDATES: readonly (keyof ChiefMandate)[] = ['andon', 'gates', 'atelier', 'kaizen', 'deposit'];
export type MachineSpec = ChiefSpec | BeltSpec | ArmSpec | StationSpec | ZoneSpec | ExitSpec | LabelSpec | BridgeSpec | TeleporterSpec | AreaSpec | DeskSpec | IntakeSpec | SchedulerSpec | WebhookSpec | GithubIntakeSpec;

/**
 * `w` and `h` are the extent of what is built, kept for reference: the floor itself has no edge. `version` says what
 * the document means (see `layout-versions.ts`); a layout without one predates versions.
 */
export interface FactoryLayout { version?: number; w: number; h: number; machines: MachineSpec[] }
export interface FactorySettings {
  /** Station runs the Factory may start per rolling hour. A runaway floor stops here. */
  maxRunsPerHour: number;
  /** Station runs the Factory may have in flight at once (on top of the global agent limit). */
  maxConcurrentRuns: number;
  /** The emergency stop is on: nothing moves and nothing runs until it is lifted. Kept across restarts. */
  halted?: boolean;
  /**
   * The saved selections of the floor (Shift+1…9, Shift+0), slot by slot: kept with the floor so that a reload or a
   * restart does not lose them. Ids of machines or tickets that have since gone are left in, and ignored on use.
   */
  groups?: FactoryGroup[];
  /** The floor's colour, as `#rrggbb`: what the page paints its name plate, its rail entry and its walls with. */
  color?: string;
  /** Where the floor stands among the others, from the bottom: 1 is the ground floor. Kept dense by the factory. */
  position?: number;
  /** When the floor was removed: it is kept, with its runs, and no longer runs. */
  archivedAt?: string;
  /**
   * The chief mode, factory-wide (`chief.ts`): on, the chiefs act where they cover; off (the default), no chief does
   * anything and the factory behaves exactly as it did before chiefs existed. Nothing of the lanes changes either way.
   */
  chief?: boolean;
  /**
   * The chiefs' features, each switched on its own (`chief.ts`). A feature acts only when the chief mode is on and it is
   * on here; none is on until it is switched on. Off is no field at all.
   */
  chiefFeatures?: ChiefFeatures;
}
/**
 * What the chiefs can do, one switch each: answer the agents' questions (`andon`), take decisions at the gates they are
 * delegated (`gates`), take deposits and give receipts (`receipt`), convene workbenches (`atelier`), paint who decides
 * where (`who`), tell what happened while the human was away (`handover`), propose improvements and try variants
 * (`kaizen`), and let several chiefs share the factory (`multi`: off, the first chief placed is the only one that acts).
 */
export type ChiefFeature = 'andon' | 'gates' | 'receipt' | 'atelier' | 'who' | 'handover' | 'kaizen' | 'multi';
export const CHIEF_FEATURES: readonly ChiefFeature[] = ['andon', 'gates', 'receipt', 'atelier', 'who', 'handover', 'kaizen', 'multi'];
export type ChiefFeatures = Partial<Record<ChiefFeature, boolean>>;
/** The features as a save keeps them: those on, and nothing else. */
export function cleanChiefFeatures(raw: unknown): ChiefFeatures {
  const out: ChiefFeatures = {};
  if (raw && typeof raw === 'object') for (const k of CHIEF_FEATURES) if ((raw as ChiefFeatures)[k] === true) out[k] = true;
  return out;
}
/** A saved selection: one or several machines, or one or several tickets; null for an empty slot. */
export type FactoryGroup = { machine: string } | { machines: string[] } | { ticket: string } | { tickets: string[] } | null;
/** How many saved selections a floor has: one per digit key. */
export const GROUP_SLOTS = 10;
export const DEFAULT_SETTINGS: FactorySettings = { maxRunsPerHour: 20, maxConcurrentRuns: 3 };
export const DEFAULT_FLOOR_ID = 'default';
/** The colours a new floor is given in turn, until someone picks one. */
export const FLOOR_COLORS = ['#60a5fa', '#f59e0b', '#34d399', '#f472b6', '#a78bfa', '#f87171', '#22d3ee', '#a3e635'];
/** A floor as the rail, the stack and the Floor menu list it. */
export interface FactoryFloorInfo { id: string; name: string; color: string; position: number; home: boolean }
/**
 * One floor among the others, for whoever shows them all (the rail, the stack, the list of what needs someone, the
 * CLI): what it is, and what stands on it in a few numbers.
 */
export interface FactoryFloorSummary extends FactoryFloorInfo {
  machines: number; tickets: number; items: number; running: number; needs: number;
}

/**
 * Where a ticket stands:
 * loose (on the floor) · belt · arm · wait (in a station, run not started) · running ·
 * review (a gate waits for a human) · question (the agent asked something) ·
 * failed · aside (a human took it off the station's hands) · out (done, waits for an arm) · zone ·
 * port (in a teleporter: about to be sent, or waiting to be taken out)
 *
 * `question`, `failed` and `aside` are the three ways a ticket is set aside in its station: it stays there, takes
 * none of the station's places, and waits for a human to put it back.
 */
export type TicketPhase = 'loose' | 'belt' | 'arm' | 'wait' | 'running' | 'review' | 'question' | 'failed' | 'aside' | 'out' | 'zone' | 'port';
export const SET_ASIDE: readonly TicketPhase[] = ['question', 'failed', 'aside'];
/** The stations that run something, and so can be switched off and have tickets set aside in them. */
export const RUNS: readonly StationExec[] = ['agent', 'skill', 'panel', 'script', 'jev', 'split'];
export interface FactoryTicketState {
  x: number; y: number;
  phase: TicketPhase;
  /** Progress on a belt tile or in an arm, 0..1. */
  p: number;
  /** Direction of travel when it entered its belt tile. */
  fx: number; fy: number;
  /** What the last station concluded; arms filter on it. */
  outcome: string;
  /** Zones: allowed to leave. */
  released: boolean;
  /** When it entered its current machine (ISO). */
  since: string;
  runId: string | null;
  /** Why it is stuck, in plain words (failed run, limit reached). */
  note: string;
}

export interface FactoryFloorRow { id: string; name: string; layout: FactoryLayout; settings: FactorySettings; createdAt: string; updatedAt: string }
export interface FactoryTicketRow { ticketId: string; floorId: string; machineId: string | null; state: FactoryTicketState; createdAt: string; updatedAt: string }
/** What a run row records: a station visit, or a ticket reaching an exit (`startedAt` is then when it was handed over). */
export type RunExecutor = StationExec | 'exit';
export type FactoryRunStatus = 'running' | 'completed' | 'failed' | 'needs_review' | 'question' | 'interrupted';
export interface FactoryRunRow {
  id: string; ticketId: string; floorId: string; machineId: string; machineName: string; executor: RunExecutor;
  status: FactoryRunStatus; outcome: string | null; executionId: string | null; error: string | null;
  startedAt: string; finishedAt: string | null;
  /**
   * A visit to an item (then `ticketId` is the item's id, and the row goes to `factory_item_runs`): what the station
   * answered, since an item has no thread, and the deliverable it produced.
   */
  reply?: string | null; deliverableId?: string | null;
  /** A visit to a Jev station: what Jev answered and where that sent the ticket. */
  verdict?: JevVerdict | null;
  /** On a visit to an item, as a station's latest runs list it: which item, by its title and source. */
  item?: { title: string; source: ItemSource } | null;
}

/**
 * An item: a conversation that came in from a source, and is not a ticket. It travels the floor as a ticket does, with
 * its own row (`factory_items`): `machineId` and `state` are where it stands, as `factory_tickets` has it for a ticket.
 */
export interface FactoryItemRow {
  id: string; floorId: string; source: ItemSource;
  /** Its key in its source: workspace + channel + thread, a mail thread id, repository + pull request number. */
  sourceKey: string;
  title: string; author: string; excerpt: string; url: string | null; tags: string[];
  /** What its source says of it beyond that (a channel, labels, a repository). */
  fields: ItemFields;
  /** How many messages the conversation has had, and when the last one came. */
  messages: number; lastActivityAt: string;
  /** The intake it came in by. */
  intakeId: string | null;
  machineId: string | null; state: FactoryTicketState | null;
  archivedAt: string | null; archivedReason: 'junk' | 'exit' | 'dropped' | null;
  createdAt: string; updatedAt: string;
}
/** What the page is told of an item, beside the ticket-like fields every token has. */
export interface FactoryItemInfo { source: ItemSource; author: string; excerpt: string; url: string | null; messages: number; lastActivityAt: string; fields: ItemFields }
/** What a source says about a conversation that moved: a new one, or a new message on one already known. */
export interface ItemInput {
  source: ItemSource; key: string; title: string;
  author?: string; excerpt?: string; url?: string | null; tags?: string[];
  /** How many messages it has now; without it, one more than known. */
  messages?: number;
  /** What its source says of it beyond that: the fields of `item-sources.ts` for that source. */
  fields?: ItemFields;
  /** The whole of the message, beyond `excerpt` (its first lines): its text, and its HTML part for a mail. */
  body?: { text?: string; html?: string | null };
  /**
   * When the message came, as its source says (never later than now). Without it, now. A message no later than the
   * last one known of its conversation is nothing new: a pulled source sees the same message more than once.
   */
  at?: string;
}
/** The whole of an item's latest message: its text, and its HTML part when it came with one (a mail). */
export interface ItemBody { text: string; html: string | null }
/** One message of an item's conversation, as a station is told it. */
export interface ConversationEntry { from: string; at: string; text: string }
/** What an item's source says of it when asked again: its latest message whole, and the whole conversation. */
export interface ItemReading { body: ItemBody; conversation: ConversationEntry[] }
/** Where a pulled intake stands: its last pull, and what went wrong with it if anything did. */
export interface IntakePullRow { intakeId: string; floorId: string; lastPulledAt: string | null; error: string | null; updatedAt: string }

/** What formed a lot: enough tickets waited, a slot of the zone's schedule came, or a human asked. */
export type LotTrigger = 'size' | 'schedule' | 'manual';
/** `open`: formed, its run not started (or to start again); `running`; `failed`: its run failed too often, a human decides; `done`. */
export type LotStatus = 'open' | 'running' | 'failed' | 'done';
/**
 * A lot: the tickets a zone froze together at one instant (`lots.ts`). Its members never change once it is written:
 * what arrives in the zone afterwards belongs to the next lot. One lot at most is open per zone.
 */
export interface FactoryLotRow {
  id: string; floorId: string; machineId: string; machineName: string;
  trigger: LotTrigger; status: LotStatus;
  /** The members, in the order they had waited; and the slot it was formed for, for a scheduled one. */
  ticketIds: string[]; dueAt: string | null;
  attempts: number;
  createdAt: string; startedAt: string | null; finishedAt: string | null;
  executionId: string | null; error: string | null;
  /** What the run answered: written in each member's thread. */
  reply: string | null;
}
/** Where a batch zone stands, as the page is told: its open lot if any, and when its next slot is. */
export interface ZoneLotView {
  lot: Pick<FactoryLotRow, 'id' | 'status' | 'trigger' | 'ticketIds' | 'attempts' | 'createdAt' | 'startedAt' | 'error' | 'executionId'> | null;
  nextAt: string | null;
  /** What it lacks to form lots, in a few words; null when it is set up. */
  gap: string | null;
}

/** What started a Scheduler's run: a slot of its schedule, a click on Run now, or the catch-up of a slot missed while the server was off. */
export type SchedulerTrigger = 'scheduled' | 'run_now' | 'catch_up';
/** How a Scheduler's run ended; `running` while it is in flight. `skipped` and `missed` are slots that did not run. */
export type SchedulerOutcome = 'running' | 'ticket' | 'nothing' | 'failed' | 'skipped' | 'missed';
/** One line of a Scheduler's history: a run, or a slot that was skipped or missed. */
export interface SchedulerRunRow {
  id: string; floorId: string; machineId: string; trigger: SchedulerTrigger; outcome: SchedulerOutcome;
  /** The slot it was for (a catch-up keeps the one it was due at); null for Run now. */
  dueAt: string | null;
  startedAt: string; finishedAt: string | null;
  /** The ticket the Factory created from the answer. */
  ticketId: string | null;
  /** Why it was skipped, missed or failed, why the agent proposed nothing, or what was set to a default. */
  reason: string | null;
  executionId: string | null; deliverableId: string | null;
}
/** Where a Scheduler stands, apart from the layout: its next slot, its failures in a row, its automatic pause. */
export interface SchedulerStateRow {
  machineId: string; floorId: string;
  nextRunAt: string | null;
  consecutiveFailures: number;
  pausedAt: string | null; pausedReason: string | null;
  updatedAt: string;
}

/** What the engine needs to know about a ticket to route it and to show it. */
export interface FactoryTicketInfo {
  id: string; displayId: number; title: string; type: string; priority: string; status: TicketStatus; tags: string[];
  /** What the page needs to tell tickets apart and to filter them; the engine routes on none of it. */
  boardId: string; complexity: string | null; favorite: boolean; blocked: boolean;
  /** The repositories it links (`org/name`): what a Set gantry adds to and removes from. */
  repos?: string[];
  /** Its other links: pull requests (`org/name#n`, lowercase), and how many GitHub issues and Slack messages. An item has none. */
  links?: { prs: string[]; issues: number; slack: number };
  /**
   * What GitHub said of its pull requests, the last time it was asked: only for a ticket waiting before an arm or a
   * toll that has a condition on them. `pending` until a first answer; `error` when GitHub could not be asked.
   */
  github?: GithubSnapshot;
}
export interface PrSnapshot {
  ref: string; repo: string; number: number;
  state: 'OPEN' | 'MERGED' | 'CLOSED'; isDraft: boolean; ciStatus: 'none' | 'running' | 'failed' | 'passed';
  /** Only when a condition looks at the merge state (it costs a request per pull request). */
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  mergeStateStatus?: 'BEHIND' | 'BLOCKED' | 'CLEAN' | 'DIRTY' | 'DRAFT' | 'HAS_HOOKS' | 'UNKNOWN' | 'UNSTABLE';
  /** Since when GitHub has said it is still computing the merge state (ISO). */
  unknownSince?: string;
}
export interface GithubSnapshot {
  status: 'pending' | 'ok' | 'error';
  /** When it was last read successfully (ISO). */
  readAt: string | null;
  error?: string;
  prs: PrSnapshot[];
  /** Whether the merge state was asked for. */
  detail?: boolean;
  /** Whether an arm or a toll is waiting on it right now: the page shows "GitHub…". */
  waiting?: boolean;
}

/**
 * What left the floor by one exit over a period: the tickets it shipped (from their `exit` runs: handed over at
 * `handedAt`, out at `shippedAt`, with what the ticket is now), and the items archived there. The latest first.
 */
export interface ExitLog {
  /** The exit asked for, or null for every exit of the floor; `exits` names each one that appears (one removed since keeps the name it had). */
  machineId: string | null; days: number; since: string;
  exits: { machineId: string; name: string; onFloor: boolean }[];
  tickets: { machineId: string; ticketId: string; displayId: number | null; title: string; type: string; priority: string; boardId: string | null; status: string | null; archived: boolean; tags: string[]; handedAt: string; shippedAt: string; outcome: 'shipped' | 'cancelled' }[];
  items: { machineId: string; itemId: string; source: ItemSource; title: string; author: string; url: string | null; tags: string[]; handedAt: string; shippedAt: string }[];
}

/**
 * A machine as its runs remember it: one line per floor and machine id that ever ran, with the name of its latest run.
 * A Scheduler's runs keep no name and no executor: `executor` is then `scheduler`, and `machineName` empty.
 */
export interface RunMachineRow { floorId: string; machineId: string; machineName: string; executor: string; runs: number; firstAt: string; lastAt: string }

/** What a chief's case is about (`chief.ts`, table `factory_chief_cases`). */
export type ChiefCaseKind = 'andon' | 'gate' | 'atelier' | 'proposal' | 'deposit';
/**
 * Where a case stands. Andon: `thinking`, `draft` (prepared, the human sends), `answered` (the chief sent it), `sent`
 * (the human sent the draft as it was), `replaced` (the human answered otherwise), `passed` (left to the human),
 * `contested`. Gate: `shadow` (it said what it would decide), `agreed`/`disagreed` (once the human decided), `decided`
 * (it decided), `deferred` (left to the human), `contested`. Atelier: `thinking`, `done`, `failed`. Proposal: `open`,
 * `accepted`, `dismissed`. Deposit: `done`. Any: `failed`.
 */
export type ChiefCaseStatus = 'thinking' | 'draft' | 'answered' | 'sent' | 'replaced' | 'passed' | 'contested'
  | 'shadow' | 'agreed' | 'disagreed' | 'decided' | 'deferred' | 'done' | 'failed' | 'open' | 'accepted' | 'dismissed';
export interface ChiefCaseRow {
  id: string; floorId: string; chiefId: string; chiefName: string; kind: ChiefCaseKind;
  ticketId: string | null; machineId: string | null; status: ChiefCaseStatus;
  payload: Record<string, unknown>;
  costUsd: number | null; executionId: string | null;
  createdAt: string; updatedAt: string;
}
export interface ChiefCaseQuery { floorId?: string; chiefId?: string; kind?: ChiefCaseKind; ticketId?: string; machineId?: string; sinceIso?: string; limit?: number }
