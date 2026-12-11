/**
 * What the floor shows at this frame, and where, without any paint: the scene a skin paints.
 *
 * Built once a frame from what the page holds (`ViewState`) and from what was shown at the frame before: tickets ease
 * towards where the server says they are, ride the belts at their pace, are carried by the cups of arms that keep
 * turning between two snapshots, slide to the quay of the arm that will take them, leave by an exit and jump between
 * teleporters. That memory is here, so that whatever paints the scene keeps none: a skin is paint only.
 *
 * What it does not decide: sizes in pixels, colours, fonts, and what is left out because the view is too far. Those
 * are the painter's (see `renderer.ts`), since they change with the camera and the skin and not with the floor.
 */
import { armCaption, isConditional, shortCondition } from './armRules';
import { zoneArmLetters } from './armLetters';
import { armDue, armShown, easeSwing } from './armMotion';
import { armSwingOf, beltSpeedOf, LEGACY_PACE, tollSwingOf } from './pace';
import { bridgeFlow } from './bridges';
import { follow, type Track, type TrackPos } from './ticketMotion';
import { armFor } from './stationConsole';
import { jevSummary } from './jev';
import { kindOf, lampOf, machineParts, sortInto, type Lamp, type MachineParts, type Rect, type RunKind, type Sorted } from './machineArt';
import { dispatch, entryOf, QUAY_ROOM, quayRect, quaySpot, reachOf, type Dispatch, type EdgePoint } from './quays';
import { arrivalOf, departuresOf, isArrival, isDeparture, isPort, leadsAway, portBad, portColor, portLine, portName, portState, type PortState } from './teleport';
import { opText, plateLines } from './setOps';
import { scriptPlate, scriptSummary } from './script';
import { PULLED_SOURCES } from './itemSources';
import { isLocalOrigin } from './webhook';
import { money, span } from './format';
import { DX, DY, exitStatus, humanCall, type AreaSpec, type ArmSpec, type BeltSpec, type DeskSpec, type FactoryLayout, type IntakeSpec, type SchedulerSpec, type SchedulerState, type WebhookSpec, type GithubIntakeSpec, type GithubIntakeView, type FactoryTicket, type HumanCall, type MachineSpec, type StationSpec, type TeleporterSpec, type ZoneHoursView, type ZoneLotView, type ZoneSpec } from './types';
import { zoneBand, zoneClock, zoneLook, type ZoneLook } from './zoneLook';
import type { DragState, ViewState } from './renderer';
import { liveEntry, mergeShelf, shelfGrid, shelfView, SHELF_S, type ShelfEntry, type ShelfView } from './exitShelf';

/** What is left of a ticket's way after a second: when it is moved (it must not jump), and when it slides to its quay (it must be seen going). */
const SNAP = 0.0005, SLIDE = 0.03;
/** How long a ticket let go by hand waits where it was let go for the server to move it. */
const PARK_MS = 5000;
/** Where a ticket stands: once that changes, the server has moved it. */
const whereOf = (t: FactoryTicket): string => `${t.machineId}|${t.phase}`;
/** Seconds a ticket takes to fade once it is past an exit's frame. */
const FADE_S = 0.75;
/** A ticket seen leaving is in the stats computed this long after it: its run is written just after the snapshot. */
const COUNTED_MS = 3000;
/** How long what left by an exit of another floor is kept while that floor is not shown: its own stats come when it is. */
const ELSEWHERE_MS = 600_000;
/** How long a ticket put down on an exit by hand is waited for: past it, the move failed and the ticket stayed. */
const HANDED_MS = 15_000;
/** Seconds a ticket is drawn jumping from a departure to its arrival. The engine moves it at once; this is for the eye. */
export const JUMP_S = 0.6;
/** Seconds a « +N » stands over an exit that a ticket left by; exits closer together than `GROUP_S` add to the same one. */
export const GAIN_S = 1.2, GROUP_S = 0.4;
/**
 * What a run that has just ended says over its station: « ✓ 4m · $0.42 » (how long it took, what it cost, the cost
 * left out when it is not known), « ✖ failed » for one that failed.
 */
export function finishText(ok: boolean, ms: number | null, costUsd: number | null | undefined): string {
  if (!ok) return '✖ failed';
  return `✓ ${span(ms)}${costUsd == null || !Number.isFinite(costUsd) ? '' : ` · ${money(costUsd)}`}`;
}

/** Seconds an exit's count swells for when it grows. */
export const PULSE_S = 0.3;
/** Seconds a zone's count takes to run from what it showed to its new stock. It swells for `PULSE_S` meanwhile. */
export const TALLY_S = 0.4;

/** How far above the bottom of its dock a webhook's tickets stand: over RECEIVED and REFUSED, not on them. */
export const WEBHOOK_HELD_UP = 1.08;

/**
 * When the oldest run in progress among these tickets started (ms since the epoch), or null when none runs. A run starts
 * at `runStartedAt`; a server older than that field only says when the ticket came in (`since`), a wait included.
 */
export function runFrom(tickets: readonly FactoryTicket[]): number | null {
  let from: number | null = null;
  for (const t of tickets) {
    if (t.phase !== 'running') continue;
    const at = Date.parse(t.runStartedAt ?? t.since);
    if (!Number.isNaN(at) && (from === null || at < from)) from = at;
  }
  return from;
}

export const isBox = (m: MachineSpec | null | undefined): boolean => !!m && (m.kind === 'station' || m.kind === 'zone' || m.kind === 'exit' || m.kind === 'desk' || m.kind === 'intake' || m.kind === 'scheduler' || m.kind === 'webhook' || m.kind === 'github');

/** How a ticket is marked where it stands: at work, waiting for someone, failed, on its way out, held. */
export type Mark = 'run' | 'human' | 'fail' | 'out' | 'wait' | '';
/** A ticket where it is drawn at this frame (eased), at its size, with what is said of it. */
export interface Placed {
  t: FactoryTicket; x: number; y: number; s: number; mark: Mark;
  dragging: boolean; picked: boolean; selected: boolean; found: boolean;
  /** Let go by hand, it waits where it was let go for the server to move it (`Scene.park`). */
  parked?: boolean;
  /** Left out by a filter: drawn faded, without its marks. */
  dim: boolean;
  call: HumanCall | null;
}
/** The quay of an arm on the edge of a box, and the tickets in line there, the last first (the one that leaves next is drawn on top). */
export interface Quay { a: ArmSpec; q: Rect; line: Placed[]; more: number; moreAt: { x: number; y: number } | null }

export interface BeltView {
  m: BeltSpec;
  /** The direction its feeder travels in when it is a bend, else -1. */
  bend: number;
  /** The sides of a straight belt that have a rail: those where nothing comes in or goes on. */
  rails: number[];
  /** It leads nowhere and no arm takes from it. */
  dead: boolean;
  /** Something comes in from behind: its chevrons may start before the tile. */
  fed: boolean;
  riders: Placed[];
  gantry: GantryView | null;
  toll: TollView | null;
}
export interface GantryView {
  across: boolean; under: boolean; failed: boolean; asked: boolean;
  /** Its plate: what it sets, then what it rejects; `set` lines are the first ones. */
  lines: string[]; set: number; side: PlateSide;
  /** A toll in "pass if" mode: what follows the set lines is what lets a ticket through, written green. */
  pass?: boolean;
}
export interface TollView { ex: number; ey: number; hx: number; hy: number; carried: Placed | null }
export type PlateSide = 'above' | 'below' | 'right' | 'left';
export interface BridgeView { m: MachineSpec; flow: ReturnType<typeof bridgeFlow>; riders: (Placed & { fx: number })[] }

export interface LabelView { kind: 'label'; m: Extract<MachineSpec, { kind: 'label' }> }
export interface ZoneView {
  kind: 'zone'; m: ZoneSpec; held: Placed[]; more: number; stock: number; quays: Quay[];
  /** The Inbound: every ticket in it, shown or not, to see one land there. */
  ids?: string[];
  /** Its stock changed between two snapshots: the count runs from `from` to `stock`, `k` of the way (0 to 1, `TALLY_S`), and swells while `pulse` (0 to 1, `PULSE_S`) is not null. Absent once settled. */
  tally?: { from: number; k: number; pulse: number | null };
  /** A zone that lets out by lots: what its gauge says (how full the next lot is, or where its open lot stands). */
  lot?: { text: string; k: number; tone: 'idle' | 'run' | 'bad' };
  /** Any zone but the Inbound: what it shows at its size (`zoneLook.ts`), and where its `+N` stands when its stock overflows. */
  look?: ZoneLook;
  moreAt?: { x: number; y: number };
  /** Whether it is open now, and when that changes (the snapshot's `zones`; a zone with opening hours). */
  hoursView?: ZoneHoursView;
  /** Where its lot stands (the snapshot's `lots`; a batch zone). */
  lotView?: ZoneLotView;
  /** The day (Monday 0) and hour (minutes as a fraction) now, in its time zone: the cursor of its week. A zone with opening hours. */
  nowCell?: { day: number; hour: number };
  /** Its agent runs now: on its lot, or on a ticket it let out. */
  agentRuns?: boolean;
  /** It has an agent, and lacks something to run it (the snapshot's `gap`, of its lot or of its hours view): it picks nothing. */
  agentGap?: boolean;
}
export interface StationView {
  kind: 'station'; m: StationSpec; run: RunKind | null; gate: boolean; parts: MachineParts; sorted: Sorted; lamp: Lamp;
  /** What it runs, in words (under its name). */
  what: string;
  deciding: Placed[]; decidingMore: number;
  places: { c: Rect; t: Placed | null; size: number; cx: number; cy: number }[];
  extra: number;
  stuck: Placed[]; stuckCount: number; stuckMore: number;
  aside: Placed[]; asideCount: number; asideMore: number;
  quays: Quay[];
  model: string | null;
  /** When the oldest of its runs in progress started (ms since the epoch), null when none runs: its run clock counts from it. A gate never runs. */
  runFrom: number | null;
  /** The same, among the runs no place shows (the `extra`): the head's clock counts from it, each place has its own. */
  extraFrom: number | null;
  /** What a script station runs, one line a command: only while it is selected or pointed at. */
  plate: string[] | null;
  /** A Jev station's lanes, in order: whether an arm takes each, and how many tickets left by it over the last 7 days. */
  lanes: { name: string; armed: boolean; count: number }[] | null;
  /** A dispatch station: what its drum is drawn from (see `dispatchDrum.ts`), the arm that takes each of its lanes giving that lane its colour. */
  dispatch: { tickets: FactoryTicket[]; stuck: FactoryTicket[]; arms: Record<string, ArmSpec | null> } | null;
}
export interface StatusView {
  kind: 'status'; m: StationSpec; big: boolean; busy: boolean; full: boolean;
  slots: { x: number; y: number; size: number; t: Placed | null }[]; more: number; moreAt: { x: number; y: number };
  out: Placed[]; outBox: Rect | null; quays: Quay[];
}
/**
 * How many tickets left by it over the last `days` days (and since the page last asked); null when that is not known.
 * What has just left by it: a « +N » rising over it for each burst (`k` from 0 to 1 of its life; `neutral` for an exit
 * that cancels), and how far its count's swell has gone (0 to 1), null while it does not swell. `shelf`: the tokens of
 * what left by it, over its mark, and how many more than it has room for (`exitShelf.ts`); empty, its mark alone.
 */
export interface ExitView { kind: 'exit'; m: MachineSpec; count: number | null; days: number; gains: { n: number; k: number; neutral: boolean }[]; pulse: number | null; shelf: ShelfView }
export interface PortView {
  kind: 'port'; m: TeleporterSpec; dep: boolean; state: PortState; bad: boolean; waiting: boolean; color: string;
  /** 0 to 1: the light of a ticket that leaves or arrives. */
  burst: number;
  held: Placed | null;
  /** The ticket that has just left, shrinking where it stood. */
  gone: { type: string; k: number } | null;
  name: string; line: string; asked: boolean; plate: 'below' | 'above' | 'right';
}
/**
 * A dock of 3 by 2: a desk, where a ticket is born, or an intake, where items of a source come in. What no arm has
 * taken yet stands in it (`held`, two at most, then `more`); what is
 * let out waits at the quays of its arms. An intake counts what waits (`waiting`) and what its rules dropped over 24 h;
 * a pulled one (Gmail) has no rules, and says instead when its last pull failed.
 */
export interface DockView { kind: 'dock'; m: DeskSpec | IntakeSpec | SchedulerSpec | WebhookSpec | GithubIntakeSpec; /** A Scheduler: where it stands (next slot, runs, pause); null for a desk or an intake, or before the server says. */ sched?: SchedulerState | null; held: Placed[]; more: number; quays: Quay[]; noArm: boolean; waiting: number; dropped: number; /** A pulled intake (Gmail): whether its last pull failed; null for one that is not pulled. */ pullFailed: boolean | null;
  /** A webhook: its 24-hour counters, and what keeps calls out (no key, paused) or callers away (an address only this machine reaches). */
  hook?: { received: number; refused: number; noKey: boolean; paused: boolean; local: boolean };
  /** A GitHub Intake: where it stands, as the server says (null before it does). Its words are chosen at each frame (`githubDock`): "Last pull" ages. */
  gh?: { view: GithubIntakeView | null };
  /** A desk: every ticket on it, the one at its arm's quay included, to see one being born (`deskDock.ts`). */
  tickets?: FactoryTicket[];
}
/**
 * A run that has just ended in a station, seen live: its words (`finishText`), `k` of its life gone (0 to 1, `GAIN_S`),
 * and a seed the painter draws its sparks or its smoke from, the same at every frame.
 */
export interface FinishView { m: StationSpec; ok: boolean; text: string; k: number; seed: number }
export type BoxView = LabelView | ZoneView | StationView | StatusView | ExitView | PortView | DockView;

export interface ArmView {
  m: ArmSpec; bx: number; by: number; dx: number; dy: number; hx: number; hy: number;
  filtered: boolean; carried: Placed | null; tag: string | null; asked: boolean;
  /** What stands where it drops and where it takes, when a tag must keep clear of it. */
  solidSrc: boolean; solidDst: boolean;
}
export type LeavingView = { type: string; travel: true; x: number; y: number } | { type: string; travel: false; k: number; x: number; y: number; m: MachineSpec; edge: EdgePoint; a0: number; a1: number };
export interface LinkView { x1: number; y1: number; x2: number; y2: number; qx: number; qy: number; trim: number; color: string; hot: boolean; packet: number | null }
/** In build mode, where an arm takes from and drops on. */
export interface ArmWay { x: number; y: number; dir: number; turn: boolean; idle: boolean; shut: boolean; takes: string; drops: string }

export interface Scene {
  layout: FactoryLayout;
  /** The areas of the floor, in the order they were laid: decor under everything. */
  areas: AreaSpec[];
  /** The floor's own clock, in seconds: it stands still while the floor is stopped. */
  clock: number;
  /**
   * Something on the floor moves at this frame, or did a moment ago (`LINGER_S`): a ticket rides a belt, slides to its
   * place, leaves or jumps, an arm swings. While nothing does, the view keeps the picture and paints only the
   * chevrons anew (`FactoryView`); and a floor that is stopped is drawn a couple of times a second (`frameRate.ts`).
   */
  moving: boolean;
  /**
   * The belts' clock, in seconds, for their chevrons: the floor's own (belts turn whether or not they carry anything,
   * and stand still on a floor that is stopped). Apart from `clock` for the skins: what runs with it is what is
   * painted at every frame when the rest of the picture is kept (`Piece.turns`).
   */
  turn: number;
  /** The stations that light the floor round them: one that needs someone, one that is off. Not in build mode, nor under a lens. */
  lit: [StationSpec, Lamp][];
  belts: BeltView[];
  bridges: BridgeView[];
  boxes: BoxView[];
  loose: Placed[];
  arms: ArmView[];
  leaving: LeavingView[];
  /** The runs that have just ended, one a station at most: a skin may paint them over the station (`FleexSkin.finishes`). */
  finishes: FinishView[];
  links: LinkView[];
  noEntry: { x: number; y: number }[];
  /** What the selection is fed by and emptied by. */
  feeders: MachineSpec[]; emptiers: ArmSpec[];
  ways: ArmWay[];
  /** Where a dragged ticket would land. */
  dropBox: { x: number; y: number; w: number; h: number } | null;
  /** The tickets that carry their name, and the box they stand in. */
  /** `via`: the letter of the arm it was released by, picked by hand, written by its name. */
  named: { t: FactoryTicket; x: number; y: number; box: MachineSpec | null; via?: string }[];
}

/** A ticket drawn on a belt or a bridge, and where on it. */
interface Riding { t: FactoryTicket; pos: TrackPos }
interface Jump { id: string; type: string; from: TeleporterSpec; to: TeleporterSpec; age: number }
/** A ticket seen leaving, on its exit's shelf: shown once it has faded in the frame (`age` past `wait`), until the log read after it holds it. `still`: it takes its place at once (less motion asked). */
interface ShelfLive { exit: string; e: ShelfEntry; at: number; age: number; wait: number; still: boolean }
const NO_SHELF: ShelfView = { tokens: [], more: 0 };
const stillMotion = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
interface Leaving { type: string; from: { x: number; y: number }; edge: EdgePoint; exit: MachineSpec; age: number; travel: number }
/** A « +N » over an exit: how many left by it in a burst, since when (`age`), and how long ago the last of them (`since`). */
interface Gain { exit: string; n: number; neutral: boolean; age: number; since: number }
/** A run that has just ended in a station, and since when (`age`). */
interface Finish { station: string; ok: boolean; text: string; age: number; seed: number }
/** A ticket as last seen: where, in which phase, in which run, and since when that run went (ms since the epoch). */
interface Seen { m: string | null; phase: FactoryTicket['phase']; runId: string | null; from: number | null }

/** How long the floor still counts as moving after the last thing that moved: belts do not stop and start between two reports. */
export const LINGER_S = 1.5;
/** The least a ticket (in tiles) or an arm (in parts of its swing) moves in a frame to count as moving. */
const STIR = 0.002;

export class FloorScene {
  clock = 0;
  turn = 0;
  /** Something moved in the frame being built, and the seconds the floor still counts as moving. */
  private stirred = false;
  private linger = 0;
  private gridFor: FactoryLayout | null = null;
  private grid = new Map<string, MachineSpec>();
  private byId = new Map<string, MachineSpec>();
  /** Where each ticket is drawn; eased towards where the server says it is. */
  readonly shown = new Map<string, { x: number; y: number }>();
  private armShown = new Map<string, number>();
  private drawnOn = new Map<string, TrackPos>();
  private quayFor = new Map<string, string>();
  private lastOn = new Map<string, { m: string | null; fx: number; fy: number; type: string; info: FactoryTicket['info'] }>();
  private handAt = new Map<string, { x: number; y: number }>();
  private leavingList: Leaving[] = [];
  private gainList: Gain[] = [];
  /** The runs that have just ended, one a station; and each ticket as seen at the frame before, to see one end. */
  private finishList: Finish[] = [];
  private seenAs = new Map<string, Seen>();
  /** Seconds since each exit's count last grew, while it swells. */
  private pulses = new Map<string, number>();
  /** Each zone's stock as last seen, and the run of its count from what it showed: seen first, a zone's count does not run. */
  private tallies = new Map<string, { to: number; from: number; age: number }>();
  private jumps: Jump[] = [];
  private inside = new Map<string, FactoryTicket[]>();
  /**
   * What was seen leaving by an exit, at the server's time of the snapshot it left in: counted on top of the stats
   * until a stats computed after it comes, which already holds it. Not a difference of counts: over a sliding period
   * the stats also drop what grew older than it, which must show.
   */
  private passed: { exit: string; at: number }[] = [];
  private countsAt: string | undefined;
  /** What was seen leaving, on the shelves; the shelves it was last matched with; each exit's tokens while nothing changes. */
  private shelfLive: ShelfLive[] = [];
  private shelvesSeen: ViewState['shelves'] = undefined;
  private shelfVer = 0;
  private shelfKept = new Map<string, { of: readonly ShelfEntry[] | undefined; ver: number; places: number; view: ShelfView }>();
  /** Tickets put down on an exit by hand, and when: they leave from where they stood, not from a belt into it. */
  private handed = new Map<string, { exit: string; t: number }>();
  /* for the frame being built */
  private st!: ViewState;
  private dt = 0;

  // ---------- the floor as a grid ----------
  index(layout: FactoryLayout): void {
    if (this.gridFor === layout) return;
    this.gridFor = layout; this.grid = new Map(); this.byId = new Map();
    for (const m of layout.machines) {
      this.byId.set(m.id, m);
      /* a label and an area take no tile: machines stand on them */
      if (m.kind === 'label' || m.kind === 'area') continue;
      for (let j = m.y; j < m.y + m.h; j++) for (let i = m.x; i < m.x + m.w; i++) this.grid.set(`${i},${j}`, m);
    }
  }
  at(x: number, y: number): MachineSpec | null { return this.grid.get(`${x},${y}`) ?? null; }
  machine(id: string | null): MachineSpec | null { return id ? this.byId.get(id) ?? null : null; }
  /** Does this neighbour push tickets onto the tile at (x, y)? A bridge does, unless that tile is a belt pointing back at it. */
  private feeds(n: MachineSpec | null, x: number, y: number): boolean {
    if (!n) return false;
    if (n.kind === 'belt') return n.x + DX[n.dir] === x && n.y + DY[n.dir] === y;
    if (n.kind !== 'bridge') return false;
    const me = this.at(x, y);
    return !(me && me.kind === 'belt' && me.x + DX[me.dir] === n.x && me.y + DY[me.dir] === n.y);
  }
  /** A belt fed from one side only, and not from behind, is a bend: the direction its feeder travels in, or -1. */
  private bendOf(b: BeltSpec): number {
    let f = -1, n = 0;
    for (let s = 0; s < 4; s++) if (s !== b.dir && this.feeds(this.at(b.x + DX[s as 0], b.y + DY[s as 0]), b.x, b.y)) { n++; f = (s + 2) % 4; }
    return n === 1 && f !== b.dir ? f : -1;
  }
  takersOf(m: MachineSpec): ArmSpec[] {
    const out: ArmSpec[] = [];
    for (let x = m.x - 1; x <= m.x + m.w; x++) for (let y = m.y - 1; y <= m.y + m.h; y++) {
      const n = this.at(x, y);
      /* by id, never by object: the machine asked about may come from another copy of the same layout */
      if (n && n.kind === 'arm' && this.at(n.x - DX[n.dir], n.y - DY[n.dir])?.id === m.id && !out.some((q) => q.id === n.id)) out.push(n);
    }
    return out;
  }
  /** The first machine a belt leads to, following the belts as they point. */
  leadsTo(m: MachineSpec | null, dir = 0): MachineSpec | null {
    let guard = 0;
    while (m && (m.kind === 'belt' || m.kind === 'bridge') && guard++ < 5000) {
      if (m.kind === 'belt') dir = m.dir;
      m = this.at(m.x + DX[dir as 0], m.y + DY[dir as 0]);
    }
    return m && m.kind !== 'belt' && m.kind !== 'bridge' ? m : null;
  }
  /** The belts and bridges as a track a ticket is drawn along: which tile follows which, and how fast each carries. */
  private track(st: ViewState): Track {
    const pace = st.pace ?? LEGACY_PACE, base = pace.beltSpeed, times = pace.fastBelt;
    return {
      next: (at) => {
        const m = this.byId.get(at.id);
        if (!m) return null;
        const dx = m.kind === 'belt' ? DX[m.dir] : at.fx, dy = m.kind === 'belt' ? DY[m.dir] : at.fy, n = this.at(m.x + dx, m.y + dy);
        return n && (n.kind === 'belt' || n.kind === 'bridge') ? { id: n.id, fx: dx, fy: dy } : null;
      },
      pace: (at) => {
        const m = this.byId.get(at.id);
        if (m?.kind === 'belt') return base * (m.fast ? times : 1);
        if (m?.kind === 'bridge') { const f = bridgeFlow((px, py) => this.at(px, py), m); return base * ((at.fx !== 0 ? f.overFast : f.underFast) ? times : 1); }
        return base;
      },
    };
  }

  // ---------- tickets ----------
  /** A ticket drawn at (x, y): eased from where it was drawn, so a poll does not make it jump. */
  private place(t: FactoryTicket, x: number, y: number, s: number, mark: Mark, rate = SNAP): Placed {
    /* let go by hand: it waits where it was let go until the server has put it somewhere else, then goes there from it */
    const park = this.parked.get(t.ticketId);
    let parked = false;
    if (park) { if (whereOf(t) === park.from && Date.now() - park.at < PARK_MS) { x = park.x; y = park.y; parked = true; } else this.parked.delete(t.ticketId); }
    const st = this.st, cur = this.shown.get(t.ticketId), k = cur ? 1 - Math.pow(rate, this.dt) : 1;
    const px = cur ? cur.x + (x - cur.x) * k : x, py = cur ? cur.y + (y - cur.y) * k : y;
    this.shown.set(t.ticketId, { x: px, y: py });
    if (cur && Math.abs(px - cur.x) + Math.abs(py - cur.y) > STIR) this.stirred = true;
    const dragging = st.drag?.ticketId === t.ticketId, picked = !!st.pickTickets?.has(t.ticketId), selected = st.selTicket === t.ticketId || !!st.selTickets?.has(t.ticketId);
    /* an agent launched by hand runs on it: it turns as a station's run does, wherever it is */
    return { t, x: px, y: py, s, mark: t.agentRun ? 'run' : mark, dragging, parked, picked, selected, found: !!st.found?.has(t.ticketId), dim: !!st.dim?.has(t.ticketId) && !selected && !picked && !dragging, call: dragging ? null : humanCall(t) };
  }
  /** Which arm takes each ticket that is ready to leave a box; a ticket keeps the quay it was sent to. */
  private leavers(m: MachineSpec, takers: ArmSpec[], tickets: FactoryTicket[]): Dispatch {
    const st = this.st, D = dispatch(m, takers, tickets, { keep: this.quayFor, busy: (id) => { const a = st.arms.get(id); return !!a && a.state !== 'rest'; } });
    for (const [ticketId, armId] of D.quay) this.quayFor.set(ticketId, armId);
    return D;
  }
  private quays(takers: ArmSpec[], D: Dispatch): Quay[] {
    return takers.map((a) => {
      const line = D.byArm.get(a.id) ?? [], drawn: Placed[] = [];
      for (let i = line.length - 1; i >= 0; i--) {
        const at = quaySpot(a, i);
        if (i < QUAY_ROOM) drawn.push(this.place(line[i]!, at.x, at.y, i ? 0.34 : 0.4, '', SLIDE)); else this.shown.set(line[i]!.ticketId, at);
      }
      const last = line.length > QUAY_ROOM ? quaySpot(a, QUAY_ROOM - 1) : null;
      return { a, q: quayRect(a), line: drawn, more: line.length - QUAY_ROOM, moreAt: last && { x: last.x, y: last.y + 0.3 } };
    });
  }

  /** The scene at this frame. `dt` is the time since the last one; `halted` stops the floor's clock and what rides the belts. */
  build(st: ViewState, dt: number): Scene {
    const L = st.layout, moving = st.halted ? 0 : dt;
    this.st = st; this.dt = dt;
    this.index(L); this.clock += moving; this.stirred = false;
    const inside = new Map<string, FactoryTicket[]>();
    for (const t of st.tickets) if (t.machineId) { const a = inside.get(t.machineId); if (a) a.push(t); else inside.set(t.machineId, [t]); }
    for (const a of inside.values()) a.sort((p, q) => p.since.localeCompare(q.since));
    this.inside = inside;
    const noEntry: { x: number; y: number }[] = [];

    const lit: [StationSpec, Lamp][] = [];
    if (!st.edit && !st.lens) for (const m of L.machines) if (m.kind === 'station' && m.exec !== 'native') { const s = lampOf(m, inside.get(m.id) ?? []); if (s !== 'on') lit.push([m, s]); }

    const live = new Set(st.tickets.map((t) => t.ticketId));
    if (st.exitsAt !== this.countsAt) {
      this.countsAt = st.exitsAt;
      const until = st.exitsAt ? Date.parse(st.exitsAt) : NaN;
      /* the stats are those of the floor shown: they say nothing of what left by an exit of another floor */
      if (!Number.isNaN(until)) this.passed = this.passed.filter((p) => p.at + (this.byId.has(p.exit) ? COUNTED_MS : ELSEWHERE_MS) >= until);
    }
    if (st.shelves !== this.shelvesSeen) {
      /* a new read of the log: what it holds, or what it was read after, is no longer kept on top of it */
      this.shelvesSeen = st.shelves;
      const until = st.exitsAt ? Date.parse(st.exitsAt) : NaN;
      this.shelfLive = this.shelfLive.filter((l) => !st.shelves?.[l.exit]?.some((e) => e.id === l.e.id) && (Number.isNaN(until) || l.at + COUNTED_MS >= until));
      this.shelfVer++;
    }
    this.gains(dt);
    this.finishes(st.tickets, live, dt);
    for (const id of this.shown.keys()) if (!live.has(id)) { this.left(id, st); this.shown.delete(id); }
    for (const id of this.lastOn.keys()) if (!live.has(id)) { this.lastOn.delete(id); this.quayFor.delete(id); }
    this.jumps = this.jumps.filter((j) => { j.age += dt; return j.age < JUMP_S && live.has(j.id); });
    for (const t of st.tickets) {
      const was = this.lastOn.get(t.ticketId);
      if (was && was.m !== t.machineId) this.jumped(t, was.m);
      this.lastOn.set(t.ticketId, { m: t.machineId, fx: t.fx, fy: t.fy, type: t.info?.type ?? '', info: t.info });
    }

    const beltSpecs = L.machines.filter((m): m is BeltSpec => m.kind === 'belt');
    /*
     * Tickets on belts and bridges are drawn moving along them at the belts' pace, towards where the server last had
     * them: told as it is, twice a second, a ticket would stand, jump and stand again. So a ticket may be drawn on the
     * tile before the one the server has it on.
     */
    const track = this.track(st), onTrack = new Map<string, Riding[]>(), riding = new Set<string>(), tollCarry = new Map<string, FactoryTicket>();
    for (const t of st.tickets) {
      const m = t.machineId ? this.byId.get(t.machineId) : null;
      if (!m || (m.kind !== 'belt' && m.kind !== 'bridge')) continue;
      /* what a toll rejected is in its arm, no longer on its belt */
      if (t.phase === 'arm') { tollCarry.set(m.id, t); continue; }
      const told: TrackPos = { id: m.id, p: t.p, fx: t.fx, fy: t.fy };
      const drawn = this.drawnOn.get(t.ticketId);
      let pos = follow(track, drawn, told, moving);
      const tile = this.byId.get(pos.id);
      if (!tile || (tile.kind !== 'belt' && tile.kind !== 'bridge')) pos = told;
      if (drawn && (drawn.id !== pos.id || Math.abs(drawn.p - pos.p) > STIR)) this.stirred = true;
      this.drawnOn.set(t.ticketId, pos); riding.add(t.ticketId);
      const list = onTrack.get(pos.id); if (list) list.push({ t, pos }); else onTrack.set(pos.id, [{ t, pos }]);
    }
    for (const id of this.drawnOn.keys()) if (!riding.has(id)) this.drawnOn.delete(id);

    const bridges: BridgeView[] = [];
    for (const m of L.machines) if (m.kind === 'bridge') {
      const { x, y } = m;
      bridges.push({ m, flow: bridgeFlow((px, py) => this.at(px, py), m), riders: (onTrack.get(m.id) ?? []).map(({ t, pos }) => ({ ...this.place(t, x + 0.5 + pos.fx * (pos.p - 0.5), y + 0.5 + pos.fy * (pos.p - 0.5), 0.46, ''), fx: pos.fx })) });
    }
    const boxes: BoxView[] = [];
    for (const m of L.machines) {
      if (m.kind === 'label') boxes.push({ kind: 'label', m });
      else if (m.kind === 'zone') boxes.push(this.zone(m, inside.get(m.id) ?? []));
      else if (m.kind === 'station') boxes.push(m.exec === 'native' ? this.statusStation(m, inside.get(m.id) ?? []) : this.station(m, inside.get(m.id) ?? []));
      else if (m.kind === 'exit') {
        const count = st.exits ? (st.exits[m.id] ?? 0) + this.passed.filter((p) => p.exit === m.id).length : null, pulse = this.pulses.get(m.id);
        boxes.push({ kind: 'exit', m, count, days: st.exitDays ?? 7, gains: this.gainList.filter((g) => g.exit === m.id).map((g) => ({ n: g.n, k: g.age / GAIN_S, neutral: g.neutral })), pulse: count !== null && pulse !== undefined ? pulse / PULSE_S : null, shelf: this.shelf(m, st) });
      }
      else if (m.kind === 'teleporter') boxes.push(this.port(m, inside.get(m.id)?.[0] ?? null, noEntry));
      else if (m.kind === 'desk' || m.kind === 'intake' || m.kind === 'scheduler' || m.kind === 'webhook' || m.kind === 'github') boxes.push(this.dock(m, inside.get(m.id) ?? []));
    }
    const belts: BeltView[] = beltSpecs.map((b) => this.belt(b, onTrack.get(b.id) ?? []));
    const loose: Placed[] = [];
    for (const t of st.tickets) if (!t.machineId || !this.byId.has(t.machineId)) loose.push(this.place(t, t.x + 0.5, t.y + 0.5, 0.5, ''));
    const arms: ArmView[] = [];
    for (const m of L.machines) if (m.kind === 'arm') arms.push(this.arm(m, inside.get(m.id)?.[0] ?? null));
    for (const b of belts) if (b.m.toll) b.toll = this.tollArm(b.m, tollCarry.get(b.m.id) ?? null);
    const leaving = this.departures(dt);
    const links = this.links(st);
    if (leaving.length || this.shelfLive.some((l) => l.age < l.wait + SHELF_S) || this.jumps.length || this.gainList.length || this.finishList.length || this.pulses.size || [...this.tallies.values()].some((t) => t.age < TALLY_S)) this.stirred = true;
    /* what moved keeps the floor moving a moment: a ticket between two reports, an arm about to come back */
    this.linger = this.stirred ? LINGER_S : Math.max(0, this.linger - dt);
    const busy = this.linger > 0;
    this.turn += moving;

    /* the selection: what feeds it and what empties it; in build mode, where an arm takes and drops */
    const sel = this.machine(st.selMachine), feeders: MachineSpec[] = [], emptiers: ArmSpec[] = [];
    if (sel && isBox(sel)) {
      for (let x = sel.x - 1; x <= sel.x + sel.w; x++) for (let y = sel.y - 1; y <= sel.y + sel.h; y++) {
        const n = this.at(x, y);
        if (!n || n.id === sel.id) continue;
        if ((n.kind === 'belt' || n.kind === 'arm') && this.at(n.x + DX[n.dir], n.y + DY[n.dir])?.id === sel.id) feeders.push(n);
      }
      emptiers.push(...this.takersOf(sel));
    }
    const ways: ArmWay[] = [];
    if (st.edit && sel?.kind === 'arm' && !st.selMany.length) ways.push(this.armWay(sel.x, sel.y, sel.dir, true));
    const g = st.ghost;
    if (g && !g.erase) for (const c of g.cells) if (c.arm && c.dir != null) ways.push(this.armWay(c.x, c.y, c.dir, g.cells.length === 1));

    return this.last = {
      layout: L, areas: L.machines.filter((m): m is AreaSpec => m.kind === 'area'), clock: this.clock, moving: busy, turn: this.turn, lit, belts, bridges, boxes, loose, arms, leaving, links,
      finishes: this.finishList.flatMap((f) => { const m = this.byId.get(f.station); return m?.kind === 'station' ? [{ m, ok: f.ok, text: f.text, k: f.age / GAIN_S, seed: f.seed }] : []; }), noEntry,
      feeders, emptiers, ways, dropBox: this.dropBox(st.drag), named: this.named(st),
    };
  }

  /** The scene last built. */
  private last: Scene | null = null;
  /**
   * The scene a frame later, for a view whose state has not changed since it was built: on a floor where nothing
   * moves it is the same scene, its clocks moved on, and working it all out again at every frame is most of what such
   * a frame would cost. Null when something moved: it must then be built.
   */
  again(dt: number): Scene | null {
    const S = this.last;
    if (!S || S.moving) return null;
    const moving = this.st.halted ? 0 : dt;
    this.dt = dt; this.clock += moving; this.turn += moving;
    S.clock = this.clock; S.turn = this.turn;
    return S;
  }

  // ---------- what moves along the belts ----------
  private belt(b: BeltSpec, riding: Riding[]): BeltView {
    const { x, y } = b, dx = DX[b.dir], dy = DY[b.dir], f = this.bendOf(b), rails: number[] = [];
    if (f < 0) for (let s = 0; s < 4; s++) {
      const n = this.at(x + DX[s as 0], y + DY[s as 0]);
      if (s === b.dir ? !!n && (n.kind === 'belt' || n.kind === 'bridge' || isBox(n) || isDeparture(n)) : this.feeds(n, x, y)) continue;
      rails.push(s);
    }
    const n = this.at(x + dx, y + dy);
    const dead = !(n && (n.kind === 'belt' || n.kind === 'bridge' || isBox(n) || isDeparture(n))) && !this.takersOf(b).length;
    const fed = f >= 0 || (() => { const k = this.at(b.x - dx, b.y - dy); return !!k && (k.kind === 'bridge' || this.feeds(k, b.x, b.y)); })();
    const riders = riding.map(({ t, pos }) => {
      const cx = b.x + 0.5, cy = b.y + 0.5;
      let px: number, py: number;
      if (f >= 0 && pos.fx === DX[f as 0] && pos.fy === DY[f as 0]) {
        const ca = Math.cos(pos.p * Math.PI / 2), sa = Math.sin(pos.p * Math.PI / 2);
        px = cx - DX[f as 0] * 0.5 + DX[b.dir] * 0.5 + 0.5 * (DX[f as 0] * sa - DX[b.dir] * ca); py = cy - DY[f as 0] * 0.5 + DY[b.dir] * 0.5 + 0.5 * (DY[f as 0] * sa - DY[b.dir] * ca);
      } else if (pos.p < 0.5) { px = cx - pos.fx * (0.5 - pos.p); py = cy - pos.fy * (0.5 - pos.p); }
      else { px = cx + DX[b.dir] * (pos.p - 0.5); py = cy + DY[b.dir] * (pos.p - 0.5); }
      return this.place(t, px, py, 0.46, '');
    });
    return { m: b, bend: f, rails, dead, fed, riders, gantry: b.set !== undefined ? this.gantry(b, riding) : null, toll: null };
  }
  /** The side of a tile a plate can stand on without covering what is next to it: the sides across the belt first. */
  private freeSide(x: number, y: number, across: boolean): PlateSide {
    const order: PlateSide[] = across ? ['above', 'below', 'right', 'left'] : ['right', 'left', 'above', 'below'];
    const free = (s: PlateSide) => !this.at(x + (s === 'right' ? 1 : s === 'left' ? -1 : 0), y + (s === 'below' ? 1 : s === 'above' ? -1 : 0));
    return order.find(free) ?? order[0]!;
  }
  /** A Set gantry, and what its plate says: one operation a line, then what a toll rejects. */
  private gantry(b: BeltSpec, riding: Riding[]): GantryView {
    const st = this.st, across = b.dir % 2 === 0;
    const under = riding.some((r) => Math.abs(r.pos.p - 0.5) < 0.18), failed = riding.some((r) => !!r.t.note);
    const asked = st.selMachine === b.id || st.hoverMachine === b.id;
    const pass = b.toll?.mode === 'pass', when = (b.toll?.when ?? []).map((c) => shortCondition(c, st.boardName));
    /* reject if: a line a condition, any is enough; pass if: one line, all of them, joined by "+" */
    const ops = b.set ?? [], rejects = pass ? (when.length ? [`✓ ${when.join(' + ')}`] : []) : when.map((c) => `reject: ${c}`);
    const set = ops.length ? plateLines(ops.map((o) => opText(o, st.boardName)), asked ? 12 : 4) : b.toll ? [] : ['nothing set yet'];
    const lines = [...set, ...(b.toll ? (rejects.length ? plateLines(rejects, asked ? 8 : 3) : [pass ? 'lets everything through' : 'rejects nothing yet']) : [])];
    /* the plate keeps clear of the side the toll's arm works on */
    let side = this.freeSide(b.x, b.y, across);
    if (b.toll && side === (['right', 'below', 'left', 'above'] as const)[b.toll.out]) side = (['left', 'above', 'right', 'below'] as const)[b.toll.out];
    return { across, under, failed, asked, lines, set: set.length, side, ...(pass ? { pass } : {}) };
  }
  /** The arm of a toll: it takes what the toll rejects from the middle of the belt to the middle of the next tile. */
  private tollArm(b: BeltSpec, carried: FactoryTicket | null): TollView {
    const st = this.st, out = b.toll!.out, ox = DX[out], oy = DY[out], ex = b.x + 0.5 + ox * 0.5, ey = b.y + 0.5 + oy * 0.5;
    const swing = tollSwingOf(st.pace ?? LEGACY_PACE), p = this.swung(b.id, swing);
    const way = oy === DX[b.dir] && -ox === DY[b.dir] ? 1 : -1, th = Math.atan2(-oy, -ox) + way * Math.PI * easeSwing(p), hx = ex + Math.cos(th) * 0.5, hy = ey + Math.sin(th) * 0.5;
    return { ex, ey, hx, hy, carried: this.hold(b.id, hx, hy, carried, 0.4) };
  }
  /** What a cup carries moves with it: only what was between the two when it was lifted is closed in on. */
  private hold(id: string, hx: number, hy: number, carried: FactoryTicket | null, s: number): Placed | null {
    const hand = this.handAt.get(id);
    this.handAt.set(id, { x: hx, y: hy });
    if (!carried) return null;
    const cur = this.shown.get(carried.ticketId);
    if (cur && hand) this.shown.set(carried.ticketId, { x: cur.x + hx - hand.x, y: cur.y + hy - hand.y });
    return this.place(carried, hx, hy, s, '');
  }

  // ---------- arms ----------
  /** How far an arm is drawn into its swing at this frame (see `armMotion.ts`); the floor moves while it turns or has yet to. */
  private swung(id: string, swing: number): number {
    const st = this.st, was = this.armShown.get(id), due = armDue(st.arms.get(id), st.armAge ?? 0, swing), p = armShown(was, due, this.dt, swing);
    this.armShown.set(id, p);
    if ((was !== undefined && Math.abs(p - was) > STIR) || Math.abs(due - p) > STIR) this.stirred = true;
    return p;
  }
  private arm(a: ArmSpec, carried: FactoryTicket | null): ArmView {
    const st = this.st, bx = a.x + 0.5, by = a.y + 0.5, dx = DX[a.dir], dy = DY[a.dir];
    /* the half turn is drawn here, not sampled from the server: see `armMotion.ts` */
    /* a fast arm swings twice as fast, as the engine has it */
    const swing = armSwingOf(st.pace ?? LEGACY_PACE, a.fast), p = this.swung(a.id, swing);
    const e = easeSwing(p), src = this.at(a.x - dx, a.y - dy), dst = this.at(a.x + dx, a.y + dy), R = reachOf(src, dst);
    /* the cup goes where the ticket is: over the middle of a belt's tile, over its quay on the edge of a box */
    const th = Math.atan2(dy, dx) + Math.PI * (1 - e), reach = R.from + (R.to - R.from) * e, hx = bx + Math.cos(th) * reach, hy = by + Math.sin(th) * reach;
    const solid = (m: MachineSpec | null) => isBox(m) || isPort(m);
    return {
      m: a, bx, by, dx, dy, hx, hy, filtered: isConditional(a), carried: this.hold(a.id, hx, hy, carried, 0.42),
      tag: armCaption(a, src ? this.takersOf(src) : [], src?.kind === 'zone' ? zoneArmLetters(src, this.takersOf(src)).get(a.id) : undefined, st.boardName), asked: st.selMachine === a.id || st.hoverMachine === a.id,
      solidSrc: solid(src), solidDst: solid(dst),
    };
  }

  // ---------- boxes ----------
  private station(m: StationSpec, tickets: FactoryTicket[]): StationView {
    const st = this.st, gate = m.exec === 'human_gate', takers = this.takersOf(m), D = this.leavers(m, takers, tickets);
    const P = machineParts(m, D.stuck.length > 0), S = sortInto(m, tickets), run = kindOf(m);
    /* a question an arm takes is on its way out: it stands at that arm's quay, not in the bay */
    const asideT = S.aside.filter((t) => !D.quay.has(t.ticketId));
    const v: StationView = {
      kind: 'station', m, run, gate, parts: P, sorted: S, lamp: lampOf(m, tickets), runFrom: gate ? null : runFrom(tickets), extraFrom: null,
      what: gate ? 'you decide' : m.exec === 'script' ? scriptSummary(m.script) : m.exec === 'jev' ? jevSummary(m.jev) : m.ref || 'nothing chosen',
      deciding: [], decidingMore: 0, places: [], extra: 0, stuck: [], stuckCount: D.stuck.length, stuckMore: 0, aside: [], asideCount: asideT.length, asideMore: 0,
      quays: [], model: null, plate: null,
      lanes: null, dispatch: null,
    };
    if (gate) {
      const pitch = 0.8, cols = Math.max(1, Math.floor((P.work.w - 0.2) / pitch)), rows = Math.max(1, Math.floor((P.work.h - 0.36) / pitch)), n = cols * rows;
      S.deciding.forEach((t, i) => {
        if (i < n) v.deciding.push(this.place(t, P.work.x + 0.1 + pitch / 2 + (i % cols) * pitch, P.work.y + 0.34 + pitch / 2 + Math.floor(i / cols) * pitch, 0.44, 'human'));
        else this.shown.set(t.ticketId, { x: P.work.x + P.work.w - 0.3, y: P.work.y + P.work.h - 0.3 });
      });
      v.decidingMore = S.deciding.length - n;
    } else {
      P.places.forEach((c, i) => {
        const t = S.places[i], size = Math.min(c.w, c.h - 0.2) * 0.52, cx = c.x + c.w / 2, cy = c.y + c.h / 2 + 0.08;
        v.places.push({ c, size, cx, cy, t: t ? this.place(t, cx, cy, size, t.phase === 'running' ? 'run' : 'wait') : null });
      });
      S.extra.forEach((t) => this.shown.set(t.ticketId, { x: P.work.x + P.work.w - 0.3, y: P.work.y + 0.3 }));
      v.extra = S.extra.length; v.extraFrom = runFrom(S.extra);
    }
    if (P.out) {
      const o = P.out, os = Math.min(0.42, o.w * 0.56), room = Math.max(1, Math.floor((o.h - 0.36) / (os + 0.12)));
      D.stuck.forEach((t, i) => { if (i < room) v.stuck.push(this.place(t, o.x + o.w / 2, o.y + 0.36 + os / 2 + i * (os + 0.12), os, 'fail')); else this.shown.set(t.ticketId, { x: o.x + o.w / 2, y: o.y + o.h - 0.2 }); });
      v.stuckMore = D.stuck.length - room;
    }
    if (P.aside) {
      const a = P.aside, band = 0.42;
      /* the tickets stand to the right of the bay's name, apart enough for their signs not to cover one another */
      const as = Math.min(0.44, a.h * 0.56), step = as + 0.4, x0 = a.x + band + 1.2, fit = Math.max(1, Math.floor((a.x + a.w - 0.1 - x0) / step));
      asideT.forEach((t, i) => { if (i < fit) v.aside.push(this.place(t, x0 + as / 2 + i * step, a.y + a.h / 2, as, t.phase === 'failed' ? 'fail' : 'human')); else this.shown.set(t.ticketId, { x: a.x + a.w - 0.3, y: a.y + a.h / 2 }); });
      v.asideMore = asideT.length - fit;
    }
    v.quays = this.quays(takers, D);
    if (m.exec === 'dispatch') v.dispatch = { tickets, stuck: D.stuck, arms: Object.fromEntries(m.outcomes.map((o) => [o, armFor(takers, o)])) };
    if (m.exec === 'jev') {
      const counts = st.lanesOf?.(m.id) ?? {};
      v.lanes = m.outcomes.map((o) => ({ name: o, armed: armFor(takers, o) !== null, count: counts[o] ?? 0 }));
      const week = v.lanes.reduce((s, l) => s + l.count, 0);
      v.what = `${jevSummary(m.jev)} · ${week} in 7 days`;
    }
    v.model = m.exec === 'jev' ? m.jev?.model ?? null : st.modelOf?.(m) ?? null;
    if (m.exec === 'script' && (st.selMachine === m.id || st.hoverMachine === m.id)) v.plate = plateLines(scriptPlate(m.script), 9);
    return v;
  }

  private statusStation(m: StationSpec, tickets: FactoryTicket[]): StatusView {
    const { x, y, w, h } = m, big = w >= 3;
    const takers = this.takersOf(m), D = this.leavers(m, takers, tickets);
    const waiting = tickets.filter((t) => t.phase !== 'out'), out = D.stuck;
    const cols = big ? 4 : 3, rows = big ? 2 : 1, size = big ? 0.5 : 0.4, gap = big ? 0.1 : 0.09, n = cols * rows;
    const x0 = x + (w - cols * size - (cols - 1) * gap) / 2, y0 = y + (big ? 0.92 : 0.8);
    const slots: StatusView['slots'] = [];
    for (let i = 0; i < n; i++) {
      const cx = x0 + (i % cols) * (size + gap), cy = y0 + Math.floor(i / cols) * (size + gap), t = waiting[i];
      slots.push({ x: cx, y: cy, size, t: t ? this.place(t, cx + size / 2, cy + size / 2, size * 0.86, t.phase === 'running' ? 'run' : t.phase === 'failed' ? 'fail' : t.phase === 'wait' ? 'wait' : 'human') : null });
    }
    for (let i = n; i < waiting.length; i++) this.shown.set(waiting[i]!.ticketId, { x: x + w / 2, y: y + h / 2 });
    const ty = y + h - (big ? 0.86 : 0.64), th = big ? 0.56 : 0.44, ts = big ? 0.38 : 0.3, max = Math.floor((w - 0.7) / (ts + 0.08));
    /* what no arm takes stays here, in red; the rest is at the quay of its arm */
    const outPlaced: Placed[] = [];
    out.forEach((t, i) => { if (i < max) outPlaced.push(this.place(t, x + 0.4 + ts / 2 + i * (ts + 0.08), ty + th / 2, ts, 'fail')); else this.shown.set(t.ticketId, { x: x + w - 0.5, y: ty + th / 2 }); });
    return {
      kind: 'status', m, big, busy: tickets.length > 0, full: tickets.length >= m.cap, slots, more: waiting.length - n, moreAt: { x: x + w - 0.3, y: y0 - 0.12 },
      out: outPlaced, outBox: out.length ? { x: x + 0.28, y: ty, w: w - 0.56, h: th } : null, quays: this.quays(takers, D),
    };
  }

  private zone(m: ZoneSpec, tickets: FactoryTicket[]): ZoneView {
    const { x, y, w, h } = m;
    const takers = this.takersOf(m), D = this.leavers(m, takers, tickets), held = tickets.filter((t) => !D.quay.has(t.ticketId)), stock = tickets.filter((t) => !t.released).length;
    /*
     * The Inbound keeps its stock from the bottom up, right of its count, under the parachute on its ground (the canvas
     * "Inbound — parachute"); any other zone shows its rules (`ruledZone`).
     */
    if (m.inbound !== true) return this.ruledZone(m, tickets, takers, D, held, stock);
    const pitch = 0.5, cols = Math.max(1, Math.floor((w - 1.75) / pitch)), rows = Math.max(1, Math.floor((h - 1.05) / pitch)), n = cols * rows;
    const ox = x + w - 0.25 - cols * pitch + pitch / 2, by = y + h - 0.3 - pitch / 2, placed: Placed[] = [];
    held.forEach((t, i) => {
      /* released and no arm takes it: it is marked as on its way out, and stays */
      if (i < n) placed.push(this.place(t, ox + (i % cols) * pitch, by - Math.floor(i / cols) * pitch, 0.38, t.released ? 'out' : ''));
      else this.shown.set(t.ticketId, { x: x + w - 0.5, y: y + h - 0.4 });
    });
    return { kind: 'zone', m, held: placed, more: held.length - n, stock, ids: tickets.map((t) => t.ticketId), quays: this.quays(takers, D), ...this.tally(m.id, stock), ...(m.release === 'batch' ? { lot: this.lotGauge(m, stock) } : {}) };
  }

  /**
   * Any zone but the Inbound (the canvas "Piste A"): its stock fills it from the top left, row after row as an exit's
   * shelf, from under its second line down to the top of its bottom band (its count, its week); `+N` in the last place
   * when it overflows.
   */
  private ruledZone(m: ZoneSpec, tickets: FactoryTicket[], takers: ArmSpec[], D: Dispatch, held: FactoryTicket[], stock: number): ZoneView {
    const { x, y, w, h } = m, look = zoneLook(w, h, m), band = zoneBand(w, h, look), pitch = 0.5;
    const cols = Math.max(1, Math.floor((w - 0.45) / pitch)), rows = Math.max(1, Math.floor((band.top - 0.1 - (look.stockTop - pitch / 2)) / pitch)), room = cols * rows;
    const shown = held.length > room ? room - 1 : held.length, ox = x + 0.225 + pitch / 2, oy = y + look.stockTop, placed: Placed[] = [];
    const spot = (i: number) => ({ x: ox + (i % cols) * pitch, y: oy + Math.floor(i / cols) * pitch });
    held.forEach((t, i) => {
      const at = spot(i);
      if (i < shown) placed.push(this.place(t, at.x, at.y, 0.38, t.released ? 'out' : ''));
      else this.shown.set(t.ticketId, spot(shown));
    });
    const hoursView = this.st.zones?.[m.id], lotView = this.st.lots?.[m.id], clock = m.hours?.length ? zoneClock(Date.now(), m.timezone) : null;
    const agentRuns = lotView?.lot?.status === 'running' || tickets.some((t) => t.releaseRun?.status === 'running');
    const agentGap = !!m.onRelease && !!(lotView?.gap ?? hoursView?.gap);
    return {
      kind: 'zone', m, held: placed, more: held.length - shown, stock, quays: this.quays(takers, D), ...this.tally(m.id, stock),
      ...(m.release === 'batch' ? { lot: this.lotGauge(m, stock) } : {}),
      look, ...(held.length > shown ? { moreAt: spot(shown) } : {}), ...(hoursView ? { hoursView } : {}), ...(lotView ? { lotView } : {}),
      ...(clock ? { nowCell: { day: clock.day, hour: clock.hour } } : {}), ...(agentRuns ? { agentRuns } : {}), ...(agentGap ? { agentGap } : {}),
    };
  }

  /** A zone's count, running from what it showed to its new stock when that changed since the last snapshot of this floor. */
  private tally(id: string, stock: number): Pick<ZoneView, 'tally'> {
    let t = this.tallies.get(id);
    if (!t) { t = { to: stock, from: stock, age: TALLY_S }; this.tallies.set(id, t); }
    else if (t.to !== stock) {
      /* from what it shows now, mid-run or not */
      const k = Math.min(1, t.age / TALLY_S), shown = t.from + (t.to - t.from) * (1 - (1 - k) ** 3);
      t.from = Math.round(shown); t.to = stock; t.age = 0;
    }
    if (t.age >= TALLY_S) return {};
    return { tally: { from: t.from, k: t.age / TALLY_S, pulse: t.age < PULSE_S ? t.age / PULSE_S : null } };
  }

  /** The gauge of a batch zone: its open lot when it has one, else how far it is from its threshold, or its next slot. */
  private lotGauge(m: ZoneSpec, stock: number): NonNullable<ZoneView['lot']> {
    const view = this.st.lots?.[m.id], lot = view?.lot, size = m.batch?.size;
    if (lot) return { text: lot.status === 'failed' ? `LOT OF ${lot.ticketIds.length} · NEEDS YOU` : lot.status === 'running' ? `LOT OF ${lot.ticketIds.length} · RUNNING` : `LOT OF ${lot.ticketIds.length}`, k: 1, tone: lot.status === 'failed' ? 'bad' : 'run' };
    if (view?.gap) return { text: 'LOT · NOT SET UP', k: 0, tone: 'bad' };
    const at = view?.nextAt ? new Date(view.nextAt) : null;
    const slot = at && !Number.isNaN(at.getTime()) ? at.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).toUpperCase() : '';
    return { text: size ? `LOT ${Math.min(stock, size)}/${size}${slot ? ` · ${slot}` : ''}` : `LOT · ${slot || (m.batch?.slots?.length ? 'ON SCHEDULE' : 'BY HAND')}`, k: size ? Math.min(1, stock / size) : 0, tone: 'idle' };
  }

  private dock(m: DeskSpec | IntakeSpec | SchedulerSpec | WebhookSpec | GithubIntakeSpec, tickets: FactoryTicket[]): DockView {
    const { x, y, h } = m, intake = m.kind === 'intake', takers = this.takersOf(m), D = this.leavers(m, takers, tickets);
    /* two at most, far enough apart that their icons do not touch; the rest is a count */
    const hook = m.kind === 'webhook' || m.kind === 'github', inDock = tickets.filter((t) => !D.quay.has(t.ticketId)), x0 = x + (intake || hook ? 1.55 : 1.15);
    /* a webhook's two counters have the bottom of its dock to themselves: what it holds stands on a row above them */
    const row = y + h - (hook ? WEBHOOK_HELD_UP : 0.52);
    /* not faded while it waits: what stands in the dock waits by definition (what is let out goes to a quay), HELD says so, and a faded icon loses its outline */
    /* a desk piles what waits on the desk drawn in it (`deskDock.ts`): the pile is where its tickets are, under the pointer */
    const desk = m.kind === 'desk', k = Math.min(m.w, h) / 3 / 64, pile = { x: x + 147.5 * k, y: y + 107 * k };
    const held = inDock.slice(0, 2).map((t, i) => (desk ? this.place(t, pile.x, pile.y, 0.3, '') : this.place(t, x0 + i * 0.72, row, intake || hook ? 0.3 : 0.34, '')));
    for (const t of inDock.slice(2)) this.shown.set(t.ticketId, desk ? pile : { x: x0 + 0.72, y: row });
    return {
      kind: 'dock', m, held, more: Math.max(0, inDock.length - 2), quays: this.quays(takers, D), noArm: !takers.length,
      waiting: tickets.filter((t) => !t.released).length, dropped: intake ? this.st.intakes?.[m.id]?.dropped ?? 0 : 0,
      pullFailed: m.kind === 'intake' && PULLED_SOURCES[m.source] ? !!this.st.intakes?.[m.id]?.pullError : null,
      sched: m.kind === 'scheduler' ? this.st.schedulers?.[m.id] ?? null : null,
      ...(m.kind === 'webhook' ? { hook: this.hook(m) } : {}),
      ...(m.kind === 'github' ? { gh: { view: this.st.githubIntakes?.[m.id] ?? null } } : {}),
      ...(m.kind === 'desk' ? { tickets } : {}),
    };
  }

  private hook(m: WebhookSpec): NonNullable<DockView['hook']> {
    const s = this.st.webhooks?.[m.id];
    /* before the server tells (an older one), no badge: a NO KEY that is not true would send someone to make one */
    return { received: s?.received24h ?? 0, refused: s?.refused24h ?? 0, noKey: !!s && !s.hasKey, paused: m.off === true, local: isLocalOrigin() };
  }

  private port(m: TeleporterSpec, held: FactoryTicket | null, noEntry: { x: number; y: number }[]): PortView {
    const st = this.st, { x, y } = m, cx = x + 0.5, cy = y + 0.5, find = (id: string) => this.byId.get(id), dep = m.role === 'departure';
    const far = st.far, away = leadsAway(m), arrival = arrivalOf(m, find, far);
    const arrivalHolds = away ? !!far?.arrivals.get(m.to!)?.holds : !!arrival && !!this.inside.get(arrival.id)?.length;
    const state = portState(m, { arrival, arrivalHolds, holds: held, takers: dep ? [] : this.takersOf(m) });
    /* a ticket on its way out of here, or into here: see `jumped` */
    const out = this.jumps.find((j) => j.from.id === m.id), into = this.jumps.find((j) => j.to.id === m.id), w = (j: Jump) => j.age / JUMP_S;
    const burst = out && w(out) < 0.5 ? w(out) / 0.5 : into && w(into) > 0.5 ? 1 - (w(into) - 0.5) / 0.5 : 0;
    let placed: Placed | null = null;
    if (held) {
      /* one that is still crossing is not here yet; it is kept in place, so it does not come sliding over the floor */
      if (into && into.id === held.ticketId && w(into) < 0.6) this.shown.set(held.ticketId, { x: cx, y: cy });
      else placed = this.place(held, cx, cy, 0.32, '');
    }
    /* an arm that points into an arrival will never drop there: a no-entry sign on the side it comes from */
    if (!dep) for (let s = 0; s < 4; s++) {
      const n = this.at(m.x - DX[s as 0], m.y - DY[s as 0]);
      if (n && n.kind === 'arm' && n.dir === s) noEntry.push({ x: cx - DX[s as 0] * 0.5, y: cy - DY[s as 0] * 0.5 });
    }
    const bad = portBad(state);
    return {
      kind: 'port', m, dep, state, bad, waiting: state === 'waiting', color: portColor(m, find, far), burst, held: placed,
      gone: out && w(out) < 0.4 ? { type: out.type, k: 1 - w(out) / 0.4 } : null,
      name: portName(m), line: portLine(m, state, arrival, dep ? 0 : departuresOf(m, st.layout.machines).length + (far?.leading.get(m.id)?.length ?? 0), far),
      asked: st.selMachine === m.id || st.hoverMachine === m.id,
      plate: !this.at(m.x, m.y + 1) ? 'below' : !this.at(m.x, m.y - 1) ? 'above' : 'right',
    };
  }

  // ---------- what leaves and what jumps ----------
  /** A ticket now in an arrival that was, a frame ago, in a departure that leads to it (or in what fed it): it jumped. */
  private jumped(t: FactoryTicket, before: string | null): void {
    const to = t.machineId ? this.byId.get(t.machineId) : null;
    if (!isArrival(to)) return;
    const was = before ? this.byId.get(before) : null;
    const from = was && (was.kind === 'arm' || was.kind === 'belt') ? this.at(was.x + DX[was.dir], was.y + DY[was.dir]) : was;
    if (!isDeparture(from) || from.to !== to.id) return;
    this.jumps.push({ id: t.ticketId, type: t.info?.type ?? '', from, to, age: 0 });
    this.shown.set(t.ticketId, { x: to.x + 0.5, y: to.y + 0.5 });
  }
  /** A ticket put down on an exit by hand: when it leaves the floor, it left by that exit. */
  handOver(ticketId: string, exitId: string): void { this.handed.set(ticketId, { exit: exitId, t: Date.now() }); }
  /**
   * A ticket let go by hand at (x, y): it stays there, not back at its place, while the server moves it (or for
   * `PARK_MS`, if it never does), so it goes to where it was put from where it was let go.
   */
  park(ticketId: string, x: number, y: number): void {
    const t = this.st?.tickets.find((q) => q.ticketId === ticketId);
    if (!t) return;
    this.parked.set(ticketId, { x, y, from: whereOf(t), at: Date.now() });
    this.shown.set(ticketId, { x, y });
  }
  /** The server has answered: moved, it goes there from where it was let go; refused, back to its place. */
  unpark(ticketId: string): void { this.parked.delete(ticketId); }
  private parked = new Map<string, { x: number; y: number; from: string; at: number }>();
  /**
   * A ticket that was on its way into an exit when it left the floor, or that was put down on one by hand: it is seen
   * crossing the frame, and counted. Anything else that goes was taken back.
   */
  private left(ticketId: string, st: ViewState): void {
    const hand = this.handed.get(ticketId);
    this.handed.delete(ticketId);
    const was = this.lastOn.get(ticketId), from = this.shown.get(ticketId), m = was?.m ? this.byId.get(was.m) : null;
    if (!was || !from) return;
    /* put down by hand a moment ago: a move that failed leaves the ticket where it was, and the hand is forgotten */
    const byHand = hand && Date.now() - hand.t < HANDED_MS ? this.byId.get(hand.exit) : null;
    const to = byHand ?? (!m ? null : m.kind === 'arm' || m.kind === 'belt' ? this.at(m.x + DX[m.dir], m.y + DY[m.dir]) : m.kind === 'bridge' ? this.at(m.x + was.fx, m.y + was.fy) : null);
    if (!to || to.kind !== 'exit') return;
    const edge = entryOf(to, from);
    const travel = Math.min(0.5, Math.hypot(edge.x - from.x, edge.y - from.y) / beltSpeedOf(st.pace ?? LEGACY_PACE, false));
    this.leavingList.push({ type: was.type, from: { ...from }, edge, exit: to, age: 0, travel });
    const at = st.now ? Date.parse(st.now) : NaN;
    this.passed.push({ exit: to.id, at: Number.isNaN(at) ? 0 : at });
    /* on top of its exit's shelf once it has faded in the frame */
    this.shelfLive = this.shelfLive.filter((l) => l.e.id !== ticketId);
    this.shelfLive.push({ exit: to.id, e: liveEntry(ticketId, was.type, was.info, st.now ?? new Date().toISOString()), at: Number.isNaN(at) ? 0 : at, age: 0, wait: travel + FADE_S, still: stillMotion() });
    this.shelfVer++;
    /* seen as its count grows: a « +1 » over it, or one more on the « +N » of the burst it is part of */
    const g = this.gainList.find((q) => q.exit === to.id && q.since < GROUP_S);
    if (g) { g.n++; g.since = 0; } else this.gainList.push({ exit: to.id, n: 1, neutral: exitStatus(to) === 'cancelled', age: 0, since: 0 });
    this.pulses.set(to.id, 0);
  }
  /**
   * An exit's shelf: what the server last said left by it, with what was seen leaving since on top, the latest first,
   * in as many places as the exit has room for (`shelfGrid`). While a newcomer settles, the tokens move (`shelfView`);
   * settled, the same view is given frame after frame. Before the log is first read, none: the exit keeps its mark.
   */
  private shelf(m: MachineSpec, st: ViewState): ShelfView {
    if (!st.shelves) return NO_SHELF;
    const server = st.shelves[m.id], g = shelfGrid(m), places = g ? g.cols * g.rows : 0;
    if (!places) return NO_SHELF;
    let fresh: ShelfLive | null = null;
    for (const l of this.shelfLive) if (l.exit === m.id && !l.still && l.age >= l.wait && l.age < l.wait + SHELF_S && (!fresh || l.age < fresh.age)) fresh = l;
    const kept = this.shelfKept.get(m.id);
    if (!fresh && kept && kept.of === server && kept.ver === this.shelfVer && kept.places === places) return kept.view;
    const live = this.shelfLive.filter((l) => l.exit === m.id && l.age >= l.wait).map((l) => l.e), all = mergeShelf(server ?? [], live);
    if (fresh) return shelfView(all, places, fresh.e.id, (fresh.age - fresh.wait) / SHELF_S);
    const view = all.length ? shelfView(all, places, null, 1) : NO_SHELF;
    this.shelfKept.set(m.id, { of: server, ver: this.shelfVer, places, view });
    return view;
  }
  /** The « +N » and the swells age, and go when their time is up or their exit is no longer there. */
  /**
   * A run seen ending: a ticket that ran in a station at the frame before is now done (`out`) or failed there, in the
   * same run. Not one already done when first seen (the floor opened, another floor shown), not one that asks a
   * question or left the floor. How long it took is the server's (`lastRun`), else from when it was seen starting.
   * A station holds one at a time: the last replaces the one before. One whose station is gone is let go.
   */
  private finishes(tickets: readonly FactoryTicket[], live: ReadonlySet<string>, dt: number): void {
    this.finishList = this.finishList.filter((f) => { f.age += dt; return f.age < GAIN_S && this.byId.get(f.station)?.kind === 'station'; });
    for (const t of tickets) {
      const was = this.seenAs.get(t.ticketId);
      const at = t.phase === 'running' ? Date.parse(t.runStartedAt ?? t.since) : NaN;
      this.seenAs.set(t.ticketId, { m: t.machineId, phase: t.phase, runId: t.runId, from: Number.isNaN(at) ? null : at });
      if (!was || was.phase !== 'running' || (t.phase !== 'out' && t.phase !== 'failed') || !t.machineId || was.m !== t.machineId) continue;
      if (was.runId && t.runId && was.runId !== t.runId) continue;
      if (this.byId.get(t.machineId)?.kind !== 'station') continue;
      const ok = t.phase === 'out', ms = t.lastRun?.ms ?? (was.from === null ? null : Date.now() - was.from);
      const f: Finish = { station: t.machineId, ok, text: finishText(ok, ms, ok ? t.lastRun?.costUsd : null), age: 0, seed: Math.random() };
      const i = this.finishList.findIndex((q) => q.station === f.station);
      if (i >= 0) this.finishList[i] = f; else this.finishList.push(f);
    }
    for (const id of this.seenAs.keys()) if (!live.has(id)) this.seenAs.delete(id);
  }
  private gains(dt: number): void {
    /* a ticket seen leaving takes its place on its shelf once it has faded */
    for (const l of this.shelfLive) { const was = l.age >= l.wait; l.age += dt; if (!was && l.age >= l.wait) this.shelfVer++; }
    this.gainList = this.gainList.filter((g) => { g.age += dt; g.since += dt; return g.age < GAIN_S && this.byId.has(g.exit); });
    for (const [id, age] of this.pulses) if (age + dt >= PULSE_S || !this.byId.has(id)) this.pulses.delete(id); else this.pulses.set(id, age + dt);
    /* a zone no longer on the floor shown (another floor is) is forgotten: seen again, its count does not run */
    for (const [id, t] of this.tallies) if (!this.byId.has(id)) this.tallies.delete(id); else t.age += dt;
  }
  /** What leaves by an exit: on to the frame as it was, then an outline that fades towards the middle while the side it came in by lights up. */
  private departures(dt: number): LeavingView[] {
    this.leavingList = this.leavingList.filter((l) => { l.age += dt; return l.age < l.travel + FADE_S && this.byId.has(l.exit.id); });
    return this.leavingList.map((l): LeavingView => {
      const { exit: m, edge, from } = l;
      if (l.age < l.travel) { const k = l.age / l.travel; return { type: l.type, travel: true, x: from.x + (edge.x - from.x) * k, y: from.y + (edge.y - from.y) * k }; }
      const k = (l.age - l.travel) / FADE_S, e = k * k * (3 - 2 * k);
      /* the side lights up where it passed, no further than the side goes */
      const a0 = Math.max(-0.45, edge.ax ? m.x + 0.2 - edge.x : m.y + 0.2 - edge.y), a1 = Math.min(0.45, edge.ax ? m.x + m.w - 0.2 - edge.x : m.y + m.h - 0.2 - edge.y);
      return { type: l.type, travel: false, k, x: edge.x + (m.x + m.w / 2 - edge.x) * e, y: edge.y + (m.y + m.h / 2 - edge.y) * e, m, edge, a0, a1 };
    });
  }
  /** The links between departures and arrivals that show: for the teleporter selected or pointed at, and while a ticket crosses. */
  private links(st: ViewState): LinkView[] {
    const find = (id: string) => this.byId.get(id), arcs = new Map<string, { from: TeleporterSpec; to: TeleporterSpec; packet: number | null }>();
    for (const id of [st.selMachine, st.hoverMachine]) {
      const m = id ? this.byId.get(id) : null;
      if (!isPort(m)) continue;
      /* a departure that leads to another floor has no line to draw on this one */
      const a = leadsAway(m) ? null : arrivalOf(m, find);
      if (a) arcs.set(m.id, { from: m, to: a, packet: null });
      else if (m.role === 'arrival') for (const d of departuresOf(m, st.layout.machines)) arcs.set(d.id, { from: d, to: m, packet: null });
    }
    for (const j of this.jumps) { const w = j.age / JUMP_S; arcs.set(j.from.id, { from: j.from, to: j.to, packet: w > 0.15 && w < 0.85 ? (w - 0.15) / 0.7 : null }); }
    /* arcs that end on the same arrival bend one way then the other, so they do not lie on each other */
    const seen = new Map<string, number>(), out: LinkView[] = [];
    for (const { from, to, packet } of arcs.values()) {
      const n = seen.get(to.id) ?? 0; seen.set(to.id, n + 1);
      const x1 = from.x + 0.5, y1 = from.y + 0.5, x2 = to.x + 0.5, y2 = to.y + 0.5, dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy);
      if (L < 0.01) continue;
      const bend = (n % 2 ? -1 : 1) * 0.2 * (1 + Math.floor(n / 2) * 0.5);
      out.push({ x1, y1, x2, y2, qx: (x1 + x2) / 2 + dy * bend, qy: (y1 + y2) / 2 - dx * bend, trim: Math.min(0.3, 0.6 / L), color: portColor(from, find), hot: packet != null || this.jumps.some((j) => j.from.id === from.id), packet });
    }
    return out;
  }

  // ---------- build mode, and what is carried by hand ----------
  private armWay(x: number, y: number, dir: number, turn: boolean): ArmWay {
    const dx = DX[dir as 0], dy = DY[dir as 0];
    const nameOf = (m: MachineSpec | null): string => (!m ? 'the floor' : m.kind === 'belt' ? 'a belt' : m.kind === 'bridge' ? 'a bridge' : m.kind === 'arm' ? 'an arm' : m.kind === 'label' ? 'the floor' : m.kind === 'teleporter' ? portName(m) : m.name || (m.kind === 'exit' ? 'Exit' : m.kind === 'zone' ? 'Zone' : m.kind === 'desk' ? 'Desk' : m.kind === 'intake' ? 'Intake' : m.kind === 'scheduler' ? 'Scheduler' : m.kind === 'webhook' ? 'Webhook' : m.kind === 'github' ? 'GitHub Intake' : 'Station'));
    const src = this.at(x - dx, y - dy), dst = this.at(x + dx, y + dy);
    /* a teleporter only goes one way: nothing is taken out of a departure, nothing is put into an arrival */
    const idle = isDeparture(src), shut = isArrival(dst);
    return {
      x, y, dir, turn, idle, shut,
      takes: idle ? `TAKES NOTHING · ${nameOf(src)} is a departure` : `TAKES FROM · ${nameOf(src)}`,
      drops: shut ? `NO ENTRY · ${nameOf(dst)} is an arrival` : `DROPS ON · ${nameOf(dst)}`,
    };
  }
  private dropBox(dr: DragState | null): Scene['dropBox'] {
    if (!dr) return null;
    const tx = Math.floor(dr.x), ty = Math.floor(dr.y), m = this.at(tx, ty);
    return m && m.kind !== 'belt' ? { x: m.x, y: m.y, w: m.w, h: m.h } : { x: tx, y: ty, w: 1, h: 1 };
  }
  /** The tickets that carry their name: the ones followed (favourites, the selected one, what a search names), or every one. */
  private named(st: ViewState): Scene['named'] {
    const all = st.allNames === true, out: Scene['named'] = [];
    for (const t of st.tickets) {
      const info = t.info;
      if (!info || st.drag?.ticketId === t.ticketId || st.dim?.has(t.ticketId)) continue;
      if (!all && !info.favorite && st.selTicket !== t.ticketId && !st.named?.has(t.ticketId)) continue;
      const m = this.machine(t.machineId), p = this.shown.get(t.ticketId) ?? { x: t.x + 0.5, y: t.y + 0.5 };
      const via = t.released && t.releasedTo && m?.kind === 'zone' ? zoneArmLetters(m, this.takersOf(m)).get(t.releasedTo) : undefined;
      out.push({ t, x: p.x, y: p.y, box: m && (m.kind === 'station' || m.kind === 'zone' || m.kind === 'desk' || m.kind === 'intake' || m.kind === 'scheduler' || m.kind === 'webhook' || m.kind === 'github') ? m : null, ...(via ? { via } : {}) });
    }
    return out;
  }
}
