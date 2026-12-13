/**
 * The Fleex skin: the Factory as it has always been drawn. Dark and sober on a dark theme, light on a light one, a hue
 * per kind of station, no decor: the floor's margins are bare floor.
 *
 * It paints the scene (`../scene.ts`) and keeps nothing of the floor from one frame to the next; what it keeps are
 * pictures it painted once to stamp again (the floor's backdrop, glows, shadows) and the words of the frame, written
 * last over everything.
 */
import type { LensLayer } from '../lens';
import { layoutNames, tie, type NamedTicket } from '../nameTags';
import { armColor } from '../armRules';
import { mergeTimedOut } from '../linkRules';
import type { LaneFlow } from '../bridges';
import { fadeIn, floorLook, isLight, legible, luminance, MAJOR, mix, SLAB, slabInk, slabSide, tintedFloor, veil } from '../floorLook';
import { MAP_Z } from '../zoomLevel';
import { refOf, SOURCE_COLORS, SOURCE_LABEL, SOURCE_TYPE_COLORS, sourceType } from '../items';
import { schedulerDial } from '../schedulerDock';
import { dispatchDrum, type Drum, type DrumMemo } from '../dispatchDrum';
import { BORN_MS, deskBirth, deskForm, type DeskMemo } from '../deskDock';
import { BAR, bodyOf, CUT, DESK_COLOR, DISPATCH_COLOR, SCHEDULER_COLOR, KIND_LOOK, kindOf, MACHINE_ICONS, ROUND, SHOULDER, STACK, type Lamp, type Rect, type RunKind } from '../machineArt';
import { portColor } from '../teleport';
import { LOCK_K, lockAnchor } from '../zoneLock';
import { departureText, PX, ruleText, zoneBand, zoneHours, zoneWords, type ZoneLook } from '../zoneLook';
import { WEBHOOK_COLOR } from '../webhook';
import { GITHUB_COLOR, githubDock } from '../githubIntake';
import { modelTag, modelTagLook } from '../stationModel';
import { span } from '../format';
import { tokenSprite, type TokenLook } from '../ticketToken';
import { greyOf, shelfGrid, slotAt, type ShelfGrid, type ShelfView } from '../exitShelf';
import { GAIN_S, WEBHOOK_HELD_UP, runFrom } from '../scene';
import type { ArmView, ArmWay, BeltView, BridgeView, DockView, ExitView, FinishView, LabelView, PortView, Placed, Quay, Scene, StationView, StatusView, ZoneView } from '../scene';
import { DX, DY, exitStatus, humanCall, type AreaLabel, type AreaSpec, type DeskSpec, type FactoryLayout, type FactoryTicket, type MachineSpec, type SchedulerSpec, type StationSpec, type GithubIntakeSpec, type GithubIntakeView, type ZoneSpec } from '../types';
import type { ViewState } from '../renderer';
import type { MiniFrame, Piece, SceneLookup, Skin, Surface } from './skin';
import { builtBox, hallOf, propsIn, wallThings, type DecorOptions } from '../decor';
import { Crowd, workerState, type PeopleOptions, type Person } from '../people';
import { pick, SHIRTS, zees } from './peoplePaint';
import { botWorker } from './botPaint';
import { crewPerson } from './crewPaint';
import { modelProps, modelWalls, modelWallThing, modelYard, propBox, propMoves, wallThingBox } from './modelDecor';
import type { DecorStyle, FlatDecorPaint } from './flatDecor';
import { dropPose, inboundDrops, type InboundMemo } from '../inboundDrop';
import { bounce, BOUNCE_MS, DUST_MS, easeVx, landingDust, LIFT, tilt } from '../liftedTicket';
import { dustLook, warpLook, type ActiveFx } from '../buildFx';
import { EDGE, isTruncated, nameplateWidth, OPEN_MS, openings, openWidth, PAD, plateAbove, unfolding } from './nameplate';

/** A ticket's colour on the floor: the hue Fleex gives its type everywhere else (see `TicketTypeBadge`). A colour with a meaning: another skin may soften it, not replace it. */
export const TYPE_COLORS: Record<string, string> = { build: '#4ade80', fix: '#f87171', review: '#facc15', ops: '#2dd4bf', lead: '#c084fc', think: '#60a5fa', ...SOURCE_TYPE_COLORS };
export const STAR = '#facc15';
/** A ticket with no type, and the ghost of one a filter leaves out. */
export const NO_TYPE = '#8b949e', GHOST = '#71717a';
export const PRIORITY_PIP: Record<string, string> = { urgent: '#ef4444', high: '#fb923c' };
/** The dot of the status a zone sets: its colour, lifted where that one is too dark to read on the floor. */
export const ZONE_PAINT: Record<string, string> = { backlog: '#a1a1aa', todo: '#fb923c', doing: '#60a5fa', reviewing: '#c084fc', done: '#22c55e' };
/* the plates things are written on: near black on a dark floor; on a light one they turn light (`write`) */
const DARK_PLATE = /^rgba\(9,9,11,/, LIGHT_PLATE = 'rgba(255,255,255,0.95)';
/** Hazard yellow, as paint: the same on any theme. */
export const HAZARD = '#eab308';
/** The colour of a Set gantry, and of everything that says what it does. */
export const SET = '#f472b6';
/** A plate of several lines beside a machine: what it is set to do, readable from the floor. */
export interface Board { /** How high it stands (see `lifted`). */ lift?: number; lines: string[]; inks: string[]; wx: number; wy: number; side: 'above' | 'below' | 'right' | 'left'; col: string }
const SANS = 'ui-sans-serif, system-ui, sans-serif';
/** Which GitHub badge a ticket carries: waiting for an answer, GitHub unavailable (or a merge state computed too long), or none. */
export function githubBadge(info: FactoryTicket['info'], now: number): 'wait' | 'error' | null {
  const gh = info?.github;
  if (!gh) return null;
  if (gh.status === 'error' || gh.prs.some((p) => mergeTimedOut(p, now))) return 'error';
  return gh.waiting ? 'wait' : null;
}
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export interface Palette { bg: string; floor: string; grid: string; belt: string; edge: string; chev: string; /** Fast belts and fast lanes of bridges: their chevrons and their rails. */ fast: string; body: string; text: string; text2: string; text3: string; ok: string; warn: string; danger: string; accent: string; /** A light theme: the floor is light, and what is written on it is dark. */ light: boolean; /** The amber of gates and of what waits for someone, as paint: a theme's warning colour is a text colour, brown on a light theme. */ amber: string }

/** An exit's hue, for its frame and for what leaves by it: one that cancels is neutral, one that ships glows as a success. */
/** Whoever looks asked for less motion: what would move stands, and only fades. */
/** Seconds the sparks of a run that succeeded live: out before its words are. */
const SPARK_S = 0.8;
/** Numbers from 0 to 1 drawn from a seed: the same sparks at every frame of one end of a run. */
function seeded(seed: number): () => number {
  let a = Math.floor(seed * 0x7fffffff) | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A token's shape in black, for its shadow: made once for each token drawn. */
const silhouettes = new WeakMap<HTMLCanvasElement, HTMLCanvasElement | null>();
function silhouette(sprite: HTMLCanvasElement): HTMLCanvasElement | null {
  if (silhouettes.has(sprite)) return silhouettes.get(sprite)!;
  const cv = typeof document === 'undefined' ? null : document.createElement('canvas'), c = cv?.getContext('2d');
  if (cv && c) {
    cv.width = sprite.width; cv.height = sprite.height;
    c.drawImage(sprite, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = '#000000'; c.fillRect(0, 0, cv.width, cv.height);
  }
  const out = cv && c ? cv : null;
  silhouettes.set(sprite, out);
  return out;
}
/** How long a ticket let go waits for the server to put it down before it no longer bounces when it is. */
const PUT_DOWN_WAIT_MS = 5000;
/** The size of a ticket in hand whose place was not drawn (in a pile, out of sight). */
const HELD_SIZE = 0.46;
const stillMotion = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The Inbound's parachute (the canvas "Inbound — parachute"): its middle, and the size of one of the canvas's pixels in
 * tiles (its zone of 4 tiles is 160 of them; the parachute grows with the zone up to 6 tiles, and shrinks down to 2).
 * It stands in the middle of the zone, however tall or wide.
 */
interface Chute { cx: number; cy: number; q: number }
function parachuteAt(m: ZoneSpec): Chute {
  const q = clamp(Math.min(m.w, m.h), 2, 6) / 160;
  return { cx: m.x + m.w / 2, cy: m.y + m.h / 2, q };
}
/** Its shapes, in the canvas's pixels about the parachute's middle (made once, on first use: no Path2D off a page). */
const lazyPath = (d: string): (() => Path2D) => { let p: Path2D | null = null; return () => (p ??= new Path2D(d)); };
const canopyPath = lazyPath('M-38 -6.5A38 34 0 0 1 38 -6.5Q28.5 -13.5 19 -6.5Q9.5 -13.5 0 -6.5Q-9.5 -13.5 -19 -6.5Q-28.5 -13.5 -38 -6.5Z');
const linesPath = lazyPath('M-38 -6.5L-6 25.5M-19 -6.5L-4 25.5M19 -6.5L4 25.5M38 -6.5L6 25.5');
/** A landing ticket's own canopy, in the pixels of a ticket of 16 about its middle. */
const chutePath = lazyPath('M-14 -24A14 12 0 0 1 14 -24Q7 -28 0 -24Q-7 -28 -14 -24Z');
const chuteLinesPath = lazyPath('M-14 -24L-5 -8M14 -24L5 -8');
/* the marks in a zone's top right corner (the canvas "Piste A"), in its pixels (40 to the tile) from their top left */
const bellPath = lazyPath('M6 1a4.5 4.5 0 0 1 4.5 4.5v3.5l1.5 2.5h-12l1.5-2.5v-3.5a4.5 4.5 0 0 1 4.5-4.5zM4.3 13a1.8 1.8 0 0 0 3.4 0');
const robotHeadPath = lazyPath('M2.5 3h7a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1 -2.5 2.5h-7a2.5 2.5 0 0 1 -2.5 -2.5v-4a2.5 2.5 0 0 1 2.5 -2.5z');
const robotEyesPath = lazyPath('M5.3 7.5a1.3 1.3 0 1 1 -2.6 0a1.3 1.3 0 1 1 2.6 0zM9.3 7.5a1.3 1.3 0 1 1 -2.6 0a1.3 1.3 0 1 1 2.6 0z');
const lotPath = lazyPath('M1.5 6h9a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1 -1.5 1.5h-9a1.5 1.5 0 0 1 -1.5 -1.5v-5a1.5 1.5 0 0 1 1.5 -1.5zM2 4h8M4 1.5h4');
/** The robot of a zone's agent, in its own amber (the canvas's flap colour). */
const ROBOT = { dark: '#fbbf24', light: '#d97706' };
/** What a zone says in words: the rule of its lot, its hours, its departure. */
interface ZoneSaid { rule: { head: string; slots: string | null } | null; hours: { open: boolean; caption: string } | null; departure: { cap: string; value: string; tone: 'next' | 'left' | 'skipped' } | null }
/** Seconds the robot of an agent at work takes to swing to and fro. */
const AGITATE_S = 0.48;

/** Seconds the light round a station at work takes to sweep once round its edge. */
export const SWEEP_S = 2;
/** The height of an exit's count, in tiles: under a zone's stock (0.9), above its plates. */
export const EXIT_COUNT = 0.5;
/** The width of a character of a monospace face, as a share of its size. */
const MONO_EM = 0.62;
/** How opaque a zone's count is written: a ghost at zero, plain (a little under opaque, tickets stand on it) once something is in the zone. */
export const zoneCountAlpha = (n: number, light: boolean): number => (n > 0 ? 0.85 : light ? 0.22 : 0.14);

export function exitHue(m: MachineSpec, pal: Palette): string {
  return m.kind === 'exit' && exitStatus(m) === 'cancelled' ? pal.text3 : pal.ok;
}

export type LabelOpts = Label[5];
type Label = [text: string, wx: number, wy: number, size: number, color: string, opts: { align?: CanvasTextAlign; weight?: number; mono?: boolean; plate?: string; min?: number; max?: number; fit?: number; /** Room between letters, as a share of the letter's size: a word in capitals reads as a marking. */ spacing?: number; /** Pixels down from where it is anchored: lines of one plate keep their distance at any zoom. */ dy?: number; /** It is written on something dark whatever the theme (a veil over the floor): its ink is left as it is. */ dark?: boolean; /** Times its size once it is held between `min` and `max`: a count that swells. */ scale?: number; /** How opaque it is written. */ alpha?: number; /** A halo of this colour round its letters. */ glow?: string; /** Its plate lit with this colour, `k` of the way. */ flash?: { color: string; k: number }; /** It is the name of this machine: cut short, it is written whole on a plate edged in `edge`, hung above the machine, while it is under the pointer or selected (`nameplate.ts`). */ name?: { m: { id: string; x: number; y: number; w: number }; edge: string } }];
/** A machine's name written whole over everything (`nameplate.ts`), as `write` found it: painted last (`flushLabels`). */
interface Nameplate { id: string; text: string; /** The middle of the machine and the top of what is written on it, in CSS pixels: the plate hangs over them. */ cx: number; top: number; px: number; font: string; spacing: string | null; ink: string; bg: string; edge: string; from: number }

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** Room kept around a box in the picture of its shadow, in tiles. */
const SHADOW_PAD = 1.2;
/** The colour of a frame being dragged, and of what it takes. */
export const PICK = '#60a5fa';
/** The arrow painted under an arm, pointing east, round the middle of its tile: narrow where it takes, wide where it drops. */
export const WAY: readonly (readonly [number, number])[] = [[-0.48, -0.19], [0.14, -0.26], [0.14, -0.42], [0.5, 0], [0.14, 0.42], [0.14, 0.26], [-0.48, 0.19]];
/** Tiles of room kept round the view when what is beyond it is left unpainted. */
const VIEW_ROOM = 4;
/** Tiles of room round a box or a ticket within which what moves by itself on it is painted (`Piece.box`). */
const BOX_ROOM = 0.7;
/** How fast chevrons run along a belt, and along a fast one, in tiles per second; and how far apart the two chevrons of a fast pair are. */
export const CHEVRON_PACE = 0.6, CHEVRON_FAST = 1.2, CHEVRON_PAIR = 0.15;

/** A machine's icon as one path, made once: its strokes were parsed and stroked one by one at every frame. */
const ICON_PATHS = new Map<string, Path2D | null>();
function iconPath(exec: string): Path2D | null {
  let p = ICON_PATHS.get(exec);
  if (p === undefined) { const ds = MACHINE_ICONS[exec as keyof typeof MACHINE_ICONS]; p = ds?.length ? new Path2D(ds.join(' ')) : null; ICON_PATHS.set(exec, p); }
  return p;
}

export class FleexSkin implements Skin {
  readonly id: string = 'fleex';
  /** The zooms the view rests on, for a skin whose pixels must be whole (see `Skin.steps`): none here. */
  readonly steps?: readonly number[];
  /** The floor's clock, as the scene last said. */
  protected clockNow = 0;
  /**
   * The floor's clock, for what moves by itself: a pulse, a blink, an arc that turns, a worker. Reading it says that
   * what is being painted changes with time (`animated`), so it is read only where something is painted from it.
   */
  protected get clock(): number { this.animated = true; return this.clockNow; }
  /** The belts' clock, for their chevrons: it stands still while nothing moves on the floor (`Scene.turn`). */
  protected turn = 0;
  /** Something painted since `ground` moves by itself: the floor is then drawn often enough for it (`Skin.animated`). */
  animated = false;
  private labels: Label[] = [];
  protected boards: Board[] = [];
  /** The machines whose name opens on a plate (`nameplate.ts`), the last painted over the others, and since when each is open. */
  protected unfold: string[] = [];
  private opened = new Map<string, number>();
  private nameplates: Nameplate[] = [];
  /** A nameplate was still opening at the last frame: the view paints the next one anew (`FactoryView.draw`). */
  unfolding = false;
  /** Which names open, at this frame: the machine selected and the one under the pointer. */
  protected track(st: ViewState): void {
    this.unfold = unfolding(st.hoverMachine, st.selMachine);
    this.opened = openings(this.opened, this.unfold, performance.now());
    this.unfolding = false;
    this.carry(st);
  }
  /** The ticket in hand: where it was at the last frame (screen pixels), and the pointer's speed read, eased. */
  private held: { id: string; sx: number; at: number; vx: number } | null = null;
  /** The size of the ticket in hand on the floor, as its place last drew it. */
  private heldSize = 0;
  /** Tickets let go and not settled yet: when; where they were last drawn; when they came down. */
  private putDown = new Map<string, { since: number; x?: number; y?: number; landed?: number }>();
  /** How fast the ticket in hand goes, and what was just let go: a ticket put down settles once it is at its new place. */
  private carry(st: ViewState): void {
    const now = performance.now(), dr = st.drag;
    if (this.held && this.held.id !== dr?.ticketId) {
      const t = st.tickets.find((q) => q.ticketId === this.held!.id);
      if (t && !stillMotion()) this.putDown.set(t.ticketId, { since: now });
      this.held = null; this.heldSize = 0;
    }
    if (dr) {
      const sx = dr.x * this.cam.z, h = this.held, dt = h ? now - h.at : 0;
      this.held = { id: dr.ticketId, sx, at: now, vx: h && dt > 0 ? easeVx(h.vx, ((sx - h.sx) / dt) * 1000, dt) : 0 };
    }
    /* the server never answered, or it has settled */
    for (const [id, d] of this.putDown) if (d.landed === undefined ? now - d.since > PUT_DOWN_WAIT_MS : now - d.landed > Math.max(BOUNCE_MS, DUST_MS)) this.putDown.delete(id);
  }
  /**
   * The size of a ticket let go, as a share of its own. It waits where it was let go while the server moves it (be it
   * one tile further, in the same box), then glides to its place, and comes down with a small bounce once it stands still.
   */
  private settling(P: Placed): { k: number; age: number | null } {
    const { t, x, y } = P, d = this.putDown.get(t.ticketId);
    if (!d) return { k: 1, age: null };
    if (d.landed === undefined) {
      if (P.parked) { d.x = undefined; void this.clock; return { k: 1, age: null }; }
      const still = d.x !== undefined && Math.abs(x - d.x) + Math.abs(y - d.y!) < 0.004;
      d.x = x; d.y = y; void this.clock;
      if (!still) return { k: 1, age: null };
      d.landed = performance.now();
    }
    void this.clock;
    const age = performance.now() - d.landed;
    return { k: bounce(age), age };
  }
  /** The dust a ticket raises as it comes down, under it: blown out along the ground, swelling and fading. */
  private dust(x: number, y: number, size: number, age: number, pal: Palette): void {
    const ctx = this.ctx;
    ctx.fillStyle = pal.light ? '#a1a1aa' : '#d4d4d8';
    for (const q of landingDust(age, size)) { ctx.globalAlpha = q.alpha; ctx.beginPath(); ctx.arc(x + q.dx, y + q.dy, q.r, 0, 6.3); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  /** When the plate of this machine's name began to open. */
  protected openedAt(id: string, now: number): number { return this.opened.get(id) ?? now; }
  protected pal: Palette | null = null;
  protected palAt = 0;
  /** The floor as last painted, and what it was painted for. */
  private backdrop: HTMLCanvasElement | null = null;
  private backdropKey: unknown[] = [];
  private glowCache = new Map<string, HTMLCanvasElement>();
  private shadowCache = new Map<string, HTMLCanvasElement>();
  /** The joints between slabs, one picture per ink and size (see `slabSide`): made once, never per frame. */
  private slabCache = new Map<string, CanvasPattern | null>();
  /** What it paints on, at this frame. */
  protected on!: Surface;
  /** The fonts words are written in: the app's own. */
  protected fonts = { sans: SANS, mono: MONO };
  protected get ctx(): CanvasRenderingContext2D { return this.on.ctx; }
  protected get cv(): HTMLCanvasElement { return this.on.cv; }
  protected get dpr(): number { return this.on.dpr; }
  protected get w(): number { return this.on.w; }
  protected get h(): number { return this.on.h; }
  protected get cam(): Surface['cam'] { return this.on.cam; }
  protected toWorld(sx: number, sy: number): { x: number; y: number } { return this.on.toWorld(sx, sy); }
  protected floorOf(layout: FactoryLayout): { x: number; y: number; w: number; h: number } { return this.on.floorOf(layout); }
  protected machine(id: string | null): MachineSpec | null { return this.on.machine(id); }

  ground(on: Surface, S: Scene, st: ViewState): void {
    this.clockNow = S.clock; this.animated = false;
    this.on = on; this.turn = S.turn;
    this.track(st);
    this.floor(st, S, this.palette());
    this.aim(on, S);
    this.shadows(st, this.palette());
  }

  /** Painted in layers (`Skin.layered`): it is, as long as its words are written over the picture, not in it. */
  get layered(): boolean { return !this.wordsInPicture; }
  aim(on: Surface, S: Scene): void {
    this.on = on; this.turn = S.turn;
    const ctx = this.ctx, cam = this.cam, d = this.dpr, z = cam.z;
    ctx.setTransform(z * d, 0, 0, z * d, (this.w / 2 - cam.x * z) * d, (this.h / 2 - cam.y * z) * d);
  }

  /**
   * A flat skin: everything stands on one layer, and its depth is the order things have always been painted in. Belts
   * first, their chevrons, bridges, then the boxes with what they hold, what rides the belts, the gantries over them,
   * what lies on the floor, the arms with what they carry, the tolls' arms, what leaves by an exit, and the links
   * between teleporters over all of it.
   */
  /** The decor (`decor.ts`): none until it is asked for (`setDecor`; the page asks as the settings say, `skins/index.ts`). */
  protected decorOpts: DecorOptions | null = null;
  /** The time the decor's clock gives: now, unless a check picture needs a time that does not move. */
  wallClock: () => Date = () => new Date();
  /** Give the floor a decor, or take it away. */
  setDecor(d: DecorOptions | null): this { this.decorOpts = d; return this; }
  /** How this skin draws its decor and its people (`modelDecor.ts`, `crewPaint.ts`, `botPaint.ts`): Fleex's as a model set on the plan, the neon one the same model in tubes of light. */
  protected decorStyle(): DecorStyle { return 'fleex'; }
  /**
   * The decor: the yard and the walls under everything, the props on the floor, faded in build mode. What
   * moves by itself (a plant, a cone's lamp, a water cooler, the vent, the clock's second hand) is a piece of
   * its own, painted at each frame where it stands: from close only, never in build mode, never for whoever asked
   * for less motion.
   */
  protected decorPieces(st: ViewState, out: Piece[], _standing: boolean): void {
    const d = this.decorOpts;
    if (!d) return;
    const pal = this.palette(), F = this.floorOf(st.layout), hall = hallOf(st.layout, F, d.wall), built = builtBox(st.layout.machines);
    const a = this.toWorld(0, 0), b = this.toWorld(this.w, this.h), view = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
    const paint = (): FlatDecorPaint => ({ ctx: this.ctx, pal, style: this.decorStyle(), z: this.cam.z, view, clock: this.clockNow, time: this.wallClock(), say: (t, x, y, size, color, o) => this.label(t, x, y, size, color, o) });
    const live = !st.edit && !stillMotion() && this.cam.z >= 16;
    out.push({ layer: 'floor', depth: -3, draw: () => { const p = paint(); if (d.wall === 'built') modelYard(p, hall, F); modelWalls(p, hall, built, 'FLEEX FACTORY', st.floorColor, live); } });
    if (live) for (const t of wallThings(hall, built)) if (t.kind === 'clock' || t.kind === 'vent') out.push({ layer: 'floor', depth: -2.9, box: () => wallThingBox(hall, t), draw: () => modelWallThing(paint(), hall, t, this.clock) });
    if (!d.props || (st.edit && d.build === 'hide')) return;
    const props = propsIn(st.layout, hall, view, d.props), moves = (q: (typeof props)[number]) => live && propMoves(q);
    out.push({ layer: 'floor', depth: -0.5, draw: () => modelProps(paint(), props.filter((q) => !moves(q)), !!st.edit, null) });
    for (const q of props) if (moves(q)) out.push({ layer: 'floor', depth: -0.5, box: () => propBox(q), draw: () => modelProps(paint(), [q], false, this.clock) });
  }

  /** The people (`people.ts`): none until they are asked for (`setPeople`; the page asks with the decor). */
  protected peopleOpts: PeopleOptions | null = null;
  protected readonly crowd = new Crowd();
  private crowdAt = -1;
  /** Bring people onto the floor, or send them away. */
  setPeople(o: PeopleOptions | null): this { this.peopleOpts = o; return this; }
  /**
   * The people at this frame: moved by the floor's clock (they stop when it does), none from far. Standing at their
   * row for a skin seen from three quarters, over the floor otherwise.
   */
  protected peoplePieces(S: Scene, st: ViewState, out: Piece[], standing: boolean): void {
    const o = this.peopleOpts;
    if (!o) { this.crowdStep = null; return; }
    const d = this.decorOpts, L = st.layout, hall = hallOf(L, this.floorOf(L), d?.wall ?? 'built'), pal = this.palette();
    const blocked = new Set(d?.props ? propsIn(L, hall, hall, d.props).map((q) => `${q.x},${q.y}`) : []);
    const waiting = S.boxes.filter((v) => v.kind === 'station' && v.gate && v.deciding.length > 0).map((v) => v.m);
    const door = wallThings(hall, builtBox(L.machines)).find((t) => t.kind === 'door');
    const still = o.still ?? (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.crowdStep = (dt) => this.crowd.update(dt, L, hall, blocked, waiting, { ...o, still }, door ? { x: door.x, y: hall.y } : undefined);
    const people = this.stepCrowd();
    if (this.cam.z < 10 || (st.edit && o.build === 'hide')) return;
    const a = st.edit ? 0.35 : 1, faded = (f: () => void) => () => { this.ctx.globalAlpha = a; f(); this.ctx.globalAlpha = 1; };
    /* someone who walks, or will in a moment, moves with the clock: said where they are painted, as for all that does (`clock`) */
    /* they breathe, blink and tap a foot where they stand, and the one in front is painted last */
    for (const p of people) out.push({ layer: 'standing', depth: standing ? p.y + 1 : 6.5 + Math.max(-400, Math.min(400, p.y)) * 1e-4, box: () => ({ x: p.x - 1.5, y: p.y - 2.5, w: 4, h: 4.5 }), draw: faded(() => { if (!still) this.animated = true; this.person(p, pal); }) });
    this.stationPeople(S, out, standing, o, pal);
  }
  /** The crowd moved by so many seconds, as it was last listed: between two listings, the people listed walk on (`tick`). */
  private crowdStep: ((dt: number) => Person[]) | null = null;
  private stepCrowd(): Person[] {
    const dt = this.crowdAt < 0 ? 0 : Math.max(0, Math.min(0.3, this.clockNow - this.crowdAt)); this.crowdAt = this.clockNow;
    return this.crowdStep ? this.crowdStep(dt) : [];
  }
  /**
   * A frame of a picture kept (`Skin.tick`): nothing is listed anew, the clocks move on and the people walk on, so
   * what is painted again of that picture (a pulse, someone walking) is painted as it now is.
   */
  tick(S: Scene): void {
    this.clockNow = S.clock; this.turn = S.turn;
    if (this.crowdStep) this.stepCrowd();
  }
  /** A person, as this skin draws one. */
  protected person(p: Person, pal: Palette): void { crewPerson(this.ctx, p, pal, stillMotion() ? 0 : this.clockNow, this.decorStyle() === 'neon'); }
  /**
   * A worker in the corner of each station that runs something, doing what the station does (`workerState`): at work,
   * a hand up under "!" or "?", waiting, or asleep with its "z"s rising: a robot (`botPaint.ts`) in the colour of the
   * kind of run its station does, in tubes of light in the neon skin.
   */
  protected stationPeople(S: Scene, out: Piece[], standing: boolean, o: PeopleOptions, pal: Palette): void {
    const neon = this.decorStyle() === 'neon';
    for (const v of S.boxes) {
      if (v.kind !== 'station' || !v.run || v.gate) continue;
      const m = v.m, state = workerState(v, o.hands), cx = m.x + m.w - 0.45, cy = m.y + m.h - 0.4, id = m.x * 31 + m.y;
      const kind = ['agent', 'skill', 'panel', 'script', 'split'].indexOf(v.run!) + 1;
      out.push({ layer: 'standing', depth: standing ? m.y + m.h + 0.5 : 6.6, box: () => ({ x: cx - 1.2, y: cy - 2, w: 2.6, h: 2.8 }), draw: () => {
        const t = stillMotion() ? 0 : this.clock, { mark } = botWorker(this.ctx, cx, cy, state, t, pal, pick(SHIRTS, kind), id, neon);
        if (state === 'sleep') for (const { k } of zees(t)) this.label(k > 0.6 ? 'Z' : 'z', cx + 0.24 + k * 0.15, cy - 0.44 - k * 0.32, 0.11 + 0.08 * k, veil(neon ? '#a7a3d6' : pal.light ? '#52525b' : '#d4d4d8', k < 0.15 ? k / 0.15 : 1 - k), { weight: 800, mono: true, min: 7, max: 16, dark: true });
        if (mark) this.label(state === 'call' ? '!' : '?', mark.x, mark.y, 0.16, state === 'call' ? '#ffffff' : neon ? '#ffd23f' : '#b45309', { align: 'center', weight: 800, max: 18, dark: true });
      } });
    }
  }

  pieces(S: Scene, st: ViewState, out: Piece[]): void {
    this.decorPieces(st, out, false);
    this.peoplePieces(S, st, out, false);
    const machinesFrom = out.length;
    const pal = this.palette(), z = this.cam.z, at = (depth: number, draw: () => void, turns?: boolean, box?: Piece['box']) => { out.push(turns ? { layer: 'standing', depth, draw, turns } : box ? { layer: 'standing', depth, draw, box } : { layer: 'standing', depth, draw }); };
    /* where a box, or a ticket, paints what moves by itself: itself and a little room round it (a halo, an antenna, a hand raised) */
    const round = (m: { x: number; y: number; w: number; h: number }) => () => ({ x: m.x - BOX_ROOM, y: m.y - BOX_ROOM, w: m.w + 2 * BOX_ROOM, h: m.h + 2 * BOX_ROOM }), about = (p: { x: number; y: number }) => () => ({ x: p.x - 0.5 - BOX_ROOM, y: p.y - 0.5 - BOX_ROOM, w: 1 + 2 * BOX_ROOM, h: 1 + 2 * BOX_ROOM });
    /*
     * Only what the view shows is painted: a floor is often seen from close, most of it beyond the edges, and what is
     * painted there costs as much as what is seen. A few tiles of room round the view, for what reaches past its own
     * tiles (a halo, a plate, an arm's tag, a light on the floor).
     */
    const a0 = this.toWorld(0, 0), a1 = this.toWorld(this.w, this.h), x0 = a0.x - VIEW_ROOM, y0 = a0.y - VIEW_ROOM, x1 = a1.x + VIEW_ROOM, y1 = a1.y + VIEW_ROOM;
    const seen = (m: { x: number; y: number; w?: number; h?: number }) => m.x < x1 && m.y < y1 && m.x + (m.w ?? 1) > x0 && m.y + (m.h ?? 1) > y0;
    const belts = S.belts.filter((b) => seen(b.m));
    /* the areas: decor on the floor, under everything */
    for (const a of S.areas) if (seen(a)) out.push({ layer: 'floor', depth: 0, draw: () => this.area(a, pal) });
    at(0, () => this.beltBases(belts, pal));
    /* what runs with the belts' clock, and is painted at every frame when the rest is kept (`Piece.turns`) */
    if (z >= 8) at(1, () => this.chevrons(belts, pal), true);
    for (const b of S.bridges) if (seen(b.m)) at(2, () => this.bridge(b, st, pal), true);
    for (const v of S.boxes) if (seen(v.m)) at(3, () => {
      if (v.kind === 'label') this.labelOf(v, pal);
      else if (v.kind === 'zone') this.zone(v, S, st, pal);
      else if (v.kind === 'station') this.station(v, st, pal);
      else if (v.kind === 'status') this.statusStation(v, st, pal);
      else if (v.kind === 'exit') this.exit(v, pal);
      else if (v.kind === 'dock') this.dock(v, st, pal);
      else this.port(v, st, pal);
    }, false, round(v.m));
    for (const b of belts) for (const r of b.riders) at(4, () => this.ticket(r, st), false, about(r));
    /* gantries stand over their belt: a ticket goes under the beam */
    for (const b of belts) if (b.gantry) at(5, () => this.gantry(b, pal));
    for (const p of S.loose) if (seen(p.t)) at(6, () => {
      /* the canvas of the moment it is painted at, not of the moment the pieces are listed: they may differ (`aim`) */
      const ctx = this.ctx;
      ctx.strokeStyle = pal.warn; ctx.lineWidth = 0.05; ctx.setLineDash([0.12, 0.1]); ctx.beginPath(); ctx.arc(p.t.x + 0.5, p.t.y + 0.5, 0.42, 0, 6.3); ctx.stroke(); ctx.setLineDash([]);
      this.ticket(p, st);
    }, false, about(p));
    for (const a of S.arms) if (seen(a.m)) at(7, () => this.arm(a, st, pal));
    for (const b of belts) if (b.toll) at(8, () => this.tollArm(b, st, pal));
    at(9, () => this.departures(S, pal));
    at(10, () => this.portLinks(S, pal));
    if (st.fx?.length) this.buildFx(st.fx, out, machinesFrom, pal);
  }

  /**
   * What building shows (`buildFx.ts`): a machine that warps in is painted only up to where it has filled from its
   * bottom, in its wire frame, then ringed; one taken off leaves a dashed outline
   * and grains. Nothing at rest.
   */
  private buildFx(fx: readonly ActiveFx[], out: Piece[], from: number, pal: Palette): void {
    const hidden: { x: number; y: number; w: number; h: number }[] = [];
    for (const f of fx) if (f.kind === 'warp') { const { fill } = warpLook(f.progress); if (fill < 1) hidden.push({ ...f.box, h: f.box.h * (1 - fill) }); }
    /* what stands on a machine still filling is cut above its fill line: the floor and its grid show there */
    if (hidden.length) for (let i = from; i < out.length; i++) {
      const p = out[i]!; if (p.layer !== 'standing') continue;
      const draw = p.draw;
      p.draw = () => {
        const ctx = this.ctx; ctx.save();
        try {
          ctx.beginPath(); ctx.rect(-1e5, -1e5, 2e5, 2e5);
          for (const r of hidden) ctx.rect(r.x, r.y, r.w, r.h);
          ctx.clip('evenodd'); draw();
        } finally { ctx.restore(); }
      };
    }
    out.push({ layer: 'overhead', depth: 1e6, draw: () => {
      const ctx = this.ctx; ctx.save();
      for (const f of fx) {
        const { x, y, w, h } = f.box;
        if (f.kind === 'warp') {
          const { ring } = warpLook(f.progress);
          ctx.strokeStyle = pal.accent;
          if (!ring) { ctx.globalAlpha = 1; ctx.lineWidth = 0.05; ctx.setLineDash([]); ctx.strokeRect(x, y, w, h); }
          else { ctx.globalAlpha = ring.alpha; ctx.lineWidth = 0.08; rr(ctx, x - ring.room, y - ring.room, w + 2 * ring.room, h + 2 * ring.room, 0.15 + ring.room); ctx.stroke(); }
        } else {
          const { alpha, grains } = dustLook(f.progress, f.box, f.grains);
          ctx.globalAlpha = alpha; ctx.strokeStyle = pal.text3; ctx.fillStyle = pal.text3; ctx.lineWidth = 0.05; ctx.setLineDash([0.15, 0.1]);
          ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
          for (const g of grains) ctx.fillRect(g.x - g.size / 2, g.y - g.size / 2, g.size, g.size);
        }
      }
      ctx.restore();
    } });
  }

  top(S: Scene, st: ViewState): void {
    this.readings(S, st);
    if (this.wordsInPicture) { this.flushLabels(); this.lit(); } else { this.lit(); this.flushLabels(); }
    this.names(st, S, this.palette());
  }
  /* `top`, in the three moments a picture kept in layers needs apart (`Skin.layered`) */
  readings(S: Scene, st: ViewState): void {
    const pal = this.palette();
    if (st.lens) this.lens(st.lens, st.layout, pal);
    this.overlay(st, S, pal);
  }
  light(): void { this.lit(); }
  forget(): void { this.labels.length = 0; this.boards.length = 0; this.nameplates.length = 0; }
  words(S: Scene | null, st: ViewState | null): void {
    this.flushLabels();
    if (S && st) this.names(st, S, this.palette());
  }

  /** What the picture becomes once everything is painted, before the words are written over it. Nothing, here. */
  protected lit(): void { /* a flat skin has no light of its own */ }

  protected palette(): Palette {
    const now = performance.now();
    if (this.pal && now - this.palAt < 2000) return this.pal;
    const cs = getComputedStyle(document.documentElement), v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
    this.palAt = now;
    this.pal = {
      bg: v('--theme-bg-base', '#09090b'), floor: v('--theme-bg-surface', '#18181b'), grid: v('--theme-border', '#27272a'), belt: v('--theme-bg-overlay', '#27272a'),
      edge: v('--theme-border-input', '#3f3f46'), chev: v('--theme-text-muted', '#71717a'), fast: v('--tint-blue-solid', '#60a5fa'), body: v('--theme-bg-overlay', '#27272a'),
      text: v('--theme-text-primary', '#fafafa'), text2: v('--theme-text-secondary', '#a1a1aa'), text3: v('--theme-text-muted', '#71717a'),
      ok: v('--theme-success', '#22c55e'), warn: v('--theme-warning', '#eab308'), danger: v('--theme-danger', '#ef4444'), accent: v('--theme-accent', '#D77655'),
      light: false, amber: '',
    };
    this.pal.light = isLight(this.pal.floor); this.pal.amber = this.pal.light ? '#d97706' : this.pal.warn;
    return this.pal;
  }

  /**
   * How high what is being painted stands, in tiles (a variant seen from three quarters lifts what stands): the words
   * and plates written on it go up with it.
   */
  protected lifted = 0;
  protected label(text: string, wx: number, wy: number, size: number, color: string, opts: Label[5] = {}): void { this.labels.push([text, wx, wy - this.lifted, size, color, opts]); }
  protected flushLabels(): void {
    const ctx = this.ctx;
    ctx.save(); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const l of this.labels) this.write(l);
    /* plates of several lines: one box as wide as its longest line, standing off the side of its machine it was given */
    const z = this.cam.z, px = this.wordSize(clamp(0.22 * z, 9, 11), 0.22, true) ?? clamp(0.22 * z, 9, 11), lh = px * 1.3, pad = px * 0.55;
    ctx.font = `700 ${px.toFixed(1)}px ${this.fonts.mono}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const b of this.boards) {
      const w = Math.max(...b.lines.map((l) => ctx.measureText(l).width)) + pad * 2, h = b.lines.length * lh + pad, sx = (b.wx - this.cam.x) * z + this.w / 2, sy = (b.wy - (b.lift ?? 0) - this.cam.y) * z + this.h / 2;
      const x0 = b.side === 'right' ? sx + 6 : b.side === 'left' ? sx - 6 - w : sx - w / 2, y0 = b.side === 'above' ? sy - 6 - h : b.side === 'below' ? sy + 6 : sy - h / 2;
      if (x0 > this.w || x0 + w < 0 || y0 > this.h || y0 + h < 0) continue;
      const lit = !!this.pal?.light, on = lit ? 1 : 0;
      this.plate(ctx, x0, y0, w, h, 4); ctx.fillStyle = lit ? LIGHT_PLATE : 'rgba(9,9,11,0.92)'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = lit ? legible(b.col, 1) : b.col; ctx.globalAlpha = 0.55; ctx.stroke(); ctx.globalAlpha = 1;
      b.lines.forEach((l, i) => { const ink = b.inks[i] ?? b.col; ctx.fillStyle = lit ? legible(ink, on) : ink; ctx.fillText(l, x0 + pad, y0 + pad / 2 + lh * (i + 0.5)); });
    }
    this.flushNameplates();
    ctx.restore(); this.labels.length = 0; this.boards.length = 0; this.nameplates.length = 0;
  }
  /** The names written whole (`nameplate.ts`), above their machine and over everything else: the one under the pointer last. */
  private flushNameplates(): void {
    if (!this.nameplates.length) return;
    const ctx = this.ctx, now = performance.now(), still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches, lit = !!this.pal?.light;
    const rank = (id: string) => this.unfold.indexOf(id);
    for (const n of [...this.nameplates].sort((a, b) => rank(a.id) - rank(b.id))) {
      ctx.font = n.font; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      if (n.spacing) ctx.letterSpacing = n.spacing;
      const pad = n.px * PAD, ph = n.px * 1.5, most = this.w - 2 * EDGE;
      let text = n.text, full = nameplateWidth(ctx.measureText(text).width, n.px);
      /* wider than the screen: the one name still cut, at the width of the screen */
      if (full > most) { while (text.length > 1 && nameplateWidth(ctx.measureText(`${text}…`).width, n.px) > most) text = text.slice(0, -1); text += '…'; full = most; }
      const since = now - (this.opened.get(n.id) ?? now), w = openWidth(Math.min(n.from, full), full, since, still);
      if (!still && since < OPEN_MS) this.unfolding = true;
      /* the text sits where the open plate puts it; the plate opening from its middle uncovers it */
      const at = plateAbove(n.cx, n.top, full, ph, this.w), { x, y } = plateAbove(at.x + full / 2, n.top, w, ph, this.w), r = Math.min(4, ph / 3);
      ctx.save();
      this.plate(ctx, x, y, w, ph, r); ctx.fillStyle = n.bg; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = lit ? legible(n.edge, 1) : n.edge; ctx.globalAlpha = 0.55; ctx.stroke(); ctx.globalAlpha = 1;
      ctx.clip();
      ctx.fillStyle = n.ink; ctx.fillText(text, at.x + pad, y + ph / 2);
      ctx.restore();
      if (n.spacing) ctx.letterSpacing = '0px';
    }
  }
  /** Text painted on the floor itself, now, so that what is drawn after it goes over it: a stencil, not a label. */
  private stencil(text: string, wx: number, wy: number, size: number, color: string, alpha: number, opts: Label[5] = {}): void {
    const ctx = this.ctx;
    ctx.save(); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.globalAlpha = alpha;
    this.write([text, wx, wy - this.lifted, size, color, opts]);
    ctx.restore();
  }
  /** The size words are written at, in CSS pixels, given the size asked (`px`, and `size` in tiles) and whether they are on a plate; null: not written. */
  protected wordSize(px: number, _size: number, _plated: boolean): number | null { return px; }
  /** The path of a plate words are written on, in pixels of the screen: rounded, here. */
  protected plate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void { rr(ctx, x, y, w, h, r); }
  /** The size of the names on the floor (`names`), in pixels of the screen. */
  protected nameSize(): number { return 11; }
  /** Where a word is written, in CSS pixels. */
  protected wordAt(sx: number, sy: number): [number, number] { return [sx, sy]; }
  /** Words may be spaced out (a marking in capitals). */
  protected spaced = true;
  /** The words are written into the picture before it is finished (`lit`), not over it after. */
  protected wordsInPicture = false;

  private write([raw, wx, wy, size, color, o]: Label): void {
    const ctx = this.ctx, z = this.cam.z;
    let px = size * z;
    if (px < 3.6) return;
    if (o.min) px = Math.max(px, o.min);
    if (o.max) px = Math.min(px, o.max);
    const sized = this.wordSize(px, size, !!o.plate);
    if (sized == null) return;
    px = sized * (o.scale ?? 1);
    const [sx, sy] = this.wordAt((wx - this.cam.x) * z + this.w / 2, (wy - this.cam.y) * z + this.h / 2 + (o.dy ?? 0));
    if (sx < -300 || sx > this.w + 300 || sy < -40 || sy > this.h + 40) return;
    ctx.font = `${o.weight ?? 500} ${px.toFixed(1)}px ${o.mono ? this.fonts.mono : this.fonts.sans}`;
    ctx.textAlign = o.align ?? 'left'; ctx.textBaseline = 'middle';
    let text = raw;
    if (o.fit) { const room = o.fit * z; if (isTruncated(ctx.measureText(text).width, room)) { while (text.length > 3 && ctx.measureText(`${text}…`).width > room) text = text.slice(0, -1); text += '…'; } }
    /* on a light theme: the dark plates turn light, with a hairline to stand on a white floor, and every ink is made to read on what it is written on */
    const lit = !!this.pal?.light && !o.dark, neutral = lit && !!o.plate && DARK_PLATE.test(o.plate), plate = neutral ? LIGHT_PLATE : o.plate;
    /* the name of a machine under the pointer or selected, cut short: written whole, on a plate of its own hung above the machine, once all the rest is; the card keeps its cut name */
    if (o.name && text !== raw && this.unfold.includes(o.name.m.id)) {
      const { m } = o.name, [cx, top] = this.wordAt((m.x + m.w / 2 - this.cam.x) * z + this.w / 2, (m.y - this.cam.y) * z + this.h / 2);
      /* a plate of the label's own (an exit's, its ink is made for it) is kept; otherwise one as opaque as the floor's plates are */
      const bg = plate && !neutral ? plate : lit ? '#ffffff' : '#09090b';
      /* a plate already straddling the top edge (an exit's): the nameplate hangs above it, not over it */
      this.nameplates.push({ id: m.id, text: raw, cx, top: plate ? Math.min(top, sy - px * 0.75) : top, px, font: ctx.font, spacing: o.spacing && this.spaced ? `${(px * o.spacing).toFixed(2)}px` : null, ink: lit ? legible(color, luminance(bg) ?? 1) : color, bg, edge: o.name.edge, from: nameplateWidth(ctx.measureText(text).width, px) });
    }
    if (plate) {
      const tw = ctx.measureText(text).width, pad = px * 0.45, ph = px * 1.5;
      const x0 = o.align === 'center' ? sx - tw / 2 - pad : o.align === 'right' ? sx - tw - pad : sx - pad;
      ctx.fillStyle = plate; this.plate(ctx, x0, sy - ph / 2, tw + pad * 2, ph, Math.min(4, ph / 3)); ctx.fill();
      if (o.flash) { ctx.globalAlpha = o.flash.k; ctx.fillStyle = o.flash.color; ctx.fill(); ctx.globalAlpha = 1; }
      if (neutral) { ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.stroke(); }
    }
    if (o.spacing && this.spaced) ctx.letterSpacing = `${(px * o.spacing).toFixed(2)}px`;
    const ink = lit ? legible(color, plate ? luminance(plate) ?? 1 : 1) : color;
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = px * 0.8; }
    ctx.fillStyle = ink; ctx.fillText(text, sx, sy);
    if (o.glow) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; }
    if (o.alpha !== undefined) ctx.globalAlpha = 1;
    if (o.spacing && this.spaced) ctx.letterSpacing = '0px';
  }

  /** A ticket as a thing, in the shape of its type, `T` tiles wide round (px, py). False when there is none to draw: a plain square is drawn instead. */
  protected token(look: TokenLook, type: string, tint: string, px: number, py: number, T: number, alpha: number): boolean {
    const ctx = this.ctx, z = this.cam.z, sprite = tokenSprite(type, tint, T * z * this.dpr, look);
    if (!sprite) return false;
    const w = sprite.width / (z * this.dpr);
    ctx.globalAlpha = alpha; ctx.drawImage(sprite, px - w / 2, py - w / 2, w, w); ctx.globalAlpha = 1;
    return true;
  }

  protected ticket(P: Placed, st: ViewState): void {
    const ctx = this.ctx, pal = this.palette(), { t, x: px, y: py, mark, dragging, picked, selected, dim, call } = P, down = this.settling(P), s = P.s * down.k;
    const z = this.cam.z, info = t.info, type = info?.type ?? '', color = TYPE_COLORS[type] ?? NO_TYPE;
    /*
     * A ticket is a token in the shape of its type (see `ticketToken.ts`), a little larger than the square it replaces
     * since a shape has holes. Too small to be told apart, it is the plain square again.
     */
    const T = s * 1.16, shaped = T * z >= 10;
    const stamp = (look: TokenLook, tint: string, alpha: number): boolean => shaped && this.token(look, type, tint, px, py, T, alpha);
    if (dim) {
      /* left out by the filter: still there, but faded and without any of its marks */
      if (!stamp('ghost', GHOST, 0.32)) { ctx.globalAlpha = 0.28; rr(ctx, px - s / 2, py - s / 2, s, s, s * 0.22); ctx.fillStyle = pal.text3; ctx.fill(); ctx.globalAlpha = 1; }
      return;
    }
    if (dragging) {
      /* in hand: its place keeps a dotted outline, and the size it is to be lifted from */
      this.heldSize = T;
      ctx.strokeStyle = pal.text3; ctx.lineWidth = 0.04; ctx.setLineDash([0.08, 0.06]);
      rr(ctx, px - T / 2, py - T / 2, T, T, T * 0.22); ctx.stroke(); ctx.setLineDash([]);
      return;
    }
    /* just put down: the dust it raised, under it */
    if (down.age !== null) this.dust(px, py, P.s * 1.16, down.age, pal);
    const alpha = mark === 'wait' ? 0.5 : 1;
    const token = stamp('solid', color, alpha);
    if (!token) {
      ctx.globalAlpha = alpha;
      rr(ctx, px - s / 2, py - s / 2, s, s, s * 0.22);
      ctx.fillStyle = color; ctx.fill();
      ctx.lineWidth = 0.045; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(px - s / 2 + s * 0.16, py - s / 2 + s * 0.14, s * 0.68, s * 0.14);
      ctx.globalAlpha = 1;
    }
    /* marks are placed around the token's box when there is one, around the square otherwise */
    const B = token ? T : s;
    if (mark === 'run' && s * z > 6 && !this.runMark(px, py, B, t.ticketId.length)) {
      /* at work: an arc turning, around a token, inside a square */
      const a0 = this.clock * 4 + t.ticketId.length, r = token ? B * 0.6 : s * 0.24;
      ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(px, py, r, a0, a0 + (token ? 2.6 : 4.2));
      if (token) { ctx.strokeStyle = 'rgba(9,9,11,0.85)'; ctx.lineWidth = 0.085; ctx.stroke(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.045; ctx.stroke(); }
      else { ctx.strokeStyle = 'rgba(0,0,0,0.62)'; ctx.lineWidth = s * 0.15; ctx.stroke(); }
      ctx.lineCap = 'butt';
    }
    else if ((mark === 'human' || mark === 'fail') && !humanCall(t)) { ctx.strokeStyle = mark === 'fail' ? pal.danger : pal.warn; ctx.lineWidth = Math.floor(this.clock * 2.4) % 2 === 0 ? 0.1 : 0.05; rr(ctx, px - B / 2 - 0.06, py - B / 2 - 0.06, B + 0.12, B + 0.12, 0.13); ctx.stroke(); }
    else if (mark === 'out') { ctx.strokeStyle = pal.text2; ctx.lineWidth = 0.04; rr(ctx, px - B / 2 - 0.04, py - B / 2 - 0.04, B + 0.08, B + 0.08, 0.1); ctx.stroke(); }
    /* a ticket waiting for a human calls for attention wherever it is: a pulsing halo and a "?" (or "!" when the run failed) */
    if (call) {
      const col = call === 'failed' ? pal.danger : pal.warn, ph = (this.clock * 0.9 + (t.ticketId.charCodeAt(0) % 10) / 10) % 1, grow = B * 0.7 * ph;
      ctx.globalAlpha = 0.85 * (1 - ph); ctx.strokeStyle = col; ctx.lineWidth = 0.07;
      rr(ctx, px - B / 2 - 0.05 - grow / 2, py - B / 2 - 0.05 - grow / 2, B + 0.1 + grow, B + 0.1 + grow, B * 0.3); ctx.stroke();
      ctx.globalAlpha = 1; ctx.lineWidth = 0.06 + 0.04 * Math.sin(this.clock * 6) ** 2;
      rr(ctx, px - B / 2 - 0.05, py - B / 2 - 0.05, B + 0.1, B + 0.1, B * 0.26); ctx.stroke();
      if (token) {
        /* the sign goes on a badge at the corner: over the token, it would hide what the ticket is */
        const bx = px + B * 0.36, by = py + B * 0.34, br = B * 0.25;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, 6.3); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 0.035; ctx.strokeStyle = 'rgba(9,9,11,0.9)'; ctx.stroke();
        this.label(call === 'failed' ? '!' : '?', bx, by + br * 0.08, br * 1.5, 'rgba(0,0,0,0.85)', { align: 'center', weight: 800, min: 7, max: 22 });
      } else this.label(call === 'failed' ? '!' : '?', px, py + s * 0.04, s * 0.74, 'rgba(0,0,0,0.82)', { align: 'center', weight: 800, min: 8, max: 30 });
    }
    if (!call && !dragging && t.phase === 'aside' && B * z >= 12) {
      /* set aside by a human: a pause sign on the corner, in the accent, where a question carries its "?" */
      const bx = px + B * 0.36, by = py + B * 0.34, br = B * 0.25;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, 6.3); ctx.fillStyle = pal.accent; ctx.fill(); ctx.lineWidth = 0.035; ctx.strokeStyle = 'rgba(9,9,11,0.9)'; ctx.stroke();
      ctx.fillStyle = 'rgba(9,9,11,0.88)'; ctx.fillRect(bx - br * 0.42, by - br * 0.45, br * 0.28, br * 0.9); ctx.fillRect(bx + br * 0.14, by - br * 0.45, br * 0.28, br * 0.9);
    }
    const found = P.found;
    if (info && !dragging) {
      /* its number, once there is room: inside a square, on a small plate under a token */
      if (!call && !token && !t.item && s * z >= 26) this.label(String(info.displayId), px, py + s * 0.06, s * 0.36, 'rgba(0,0,0,0.78)', { align: 'center', weight: 700, mono: true });
      if (token && !t.item && (B * z >= 34 || (st.numbers && B * z >= 13))) this.label(String(info.displayId), px, py + this.numberDy(B), B * 0.24, '#f4f4f5', { align: 'center', weight: 700, mono: true, plate: 'rgba(9,9,11,0.82)', min: 8 });
      /* priority: a pip in the top-left corner for what is urgent or high */
      const pip = PRIORITY_PIP[info.priority];
      if (pip && s * z >= 7) { ctx.beginPath(); ctx.arc(px - B / 2 + B * 0.06, py - B / 2 + B * 0.06, B * 0.15, 0, 6.3); ctx.fillStyle = pip; ctx.fill(); ctx.lineWidth = 0.03; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.stroke(); }
      /* favourite: a star on the top-right corner */
      if (info.favorite && s * z >= 7) {
        const cx = px + B / 2 - B * 0.04, cy = py - B / 2 + B * 0.04, r = B * 0.26;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r * 0.45 : r; ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); }
        ctx.closePath(); ctx.fillStyle = STAR; ctx.fill(); ctx.lineWidth = 0.03; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.stroke();
      }
    }
    /* GitHub: "GitHub…" while an arm or a toll waits for its pull requests, "GitHub unavailable" when it could not be read */
    const gh = githubBadge(info, Date.now());
    if (gh && !dragging && B * z >= 9) {
      const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      const by = py + B / 2 + B * 0.22, dot = gh === 'wait' ? (still ? '●' : Math.floor(this.clock * 2) % 2 === 0 ? '●' : '○') : '';
      this.label(gh === 'wait' ? `${dot} GitHub…` : 'GitHub unavailable', px, by, B * 0.22, gh === 'wait' ? pal.text2 : '#ffffff', { align: 'center', weight: 700, min: 7, max: 13, plate: gh === 'wait' ? 'rgba(9,9,11,0.78)' : pal.danger });
    }
    if (found) { ctx.strokeStyle = pal.accent; ctx.lineWidth = 0.07; rr(ctx, px - B / 2 - 0.09, py - B / 2 - 0.09, B + 0.18, B + 0.18, B * 0.3); ctx.stroke(); }
    if (selected) { ctx.strokeStyle = pal.text; ctx.lineWidth = 0.07; ctx.beginPath(); ctx.arc(px, py, Math.max(B * 0.92, 0.3), 0, 6.3); ctx.stroke(); }
    /* in the frame being dragged: it will be in the selection. The frame's own colour, filled, so it shows before the mouse is let go */
    if (picked) { ctx.fillStyle = 'rgba(96,165,250,0.22)'; ctx.strokeStyle = PICK; ctx.lineWidth = 0.09; ctx.beginPath(); ctx.arc(px, py, Math.max(B * 1.02, 0.34), 0, 6.3); ctx.fill(); ctx.stroke(); }
  }

  /**
   * Names on the floor, at any zoom: the tickets you follow (favourites, the selected one, what a search found), or
   * every ticket while the key is held. Tickets of one machine, or close together on a belt, share a box that lists
   * them, and boxes keep clear of each other (see `nameTags.ts`). Drawn last, in screen pixels.
   */
  protected names(st: ViewState, S: Scene, pal: Palette): void {
    const all = st.allNames === true, z = this.cam.z;
    const items: NamedTicket[] = [], byId = new Map<string, FactoryTicket>();
    for (const { t, x, y, box: m, via } of S.named) {
      byId.set(t.ticketId, t);
      /* where they are seen: as high as what carries them (on a skin seen from three quarters) */
      const b = m ? this.seen(m) : null, carrier = this.machine(t.machineId), lift = carrier ? this.seen(carrier).h - carrier.h : 0;
      items.push({
        id: t.ticketId, text: `${refOf(t.info)}${via ? ` → ${via}` : ''} ${t.info!.title}`, ...this.nameAt(t.ticketId, x, y, lift),
        box: m && b ? { id: m.id, rect: this.rectOnScreen(b, m) } : undefined,
      });
    }
    if (!items.length) return;
    const ctx = this.ctx, LH = 15, PAD = 5;
    ctx.save(); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const NS = this.nameSize();
    ctx.font = `500 ${NS}px ${this.fonts.sans}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const solid = st.layout.machines.filter((m) => m.kind === 'station' || m.kind === 'zone' || m.kind === 'exit').map((m) => this.rectOnScreen(this.seen(m), m));
    const boxes = layoutNames(items, { w: this.w, h: this.h }, (s) => ctx.measureText(s).width, { maxLines: all ? 8 : 6, maxWidth: 230, lineHeight: LH, pad: PAD, chip: 13, nearX: 120, nearY: 24, radius: Math.max(5, z * 0.26) }, solid);
    /* the lines that tie each box to what it names go under every box */
    const lit = pal.light;
    ctx.strokeStyle = lit ? 'rgba(24,24,27,0.4)' : 'rgba(244,244,245,0.45)'; ctx.lineWidth = 1; ctx.beginPath();
    for (const b of boxes) {
      const ends = b.points.length ? b.points.map((p) => tie(b, { x: p.x, y: p.y, w: 0, h: 0 })) : [tie(b, b.anchor)];
      for (const e of ends) { ctx.moveTo(e.x0, e.y0); ctx.lineTo(e.x1, e.y1); }
    }
    ctx.stroke();
    for (const b of boxes) {
      const hot = b.lines.some((l) => st.found?.has(l.id));
      this.plate(ctx, b.x, b.y, b.w, b.h, 5); ctx.fillStyle = lit ? LIGHT_PLATE : 'rgba(9,9,11,0.92)'; ctx.fill();
      ctx.strokeStyle = hot ? pal.accent : lit ? 'rgba(24,24,27,0.28)' : 'rgba(244,244,245,0.18)'; ctx.lineWidth = 1; ctx.stroke();
      b.lines.forEach((l, i) => {
        const t = byId.get(l.id), y = b.y + PAD + i * LH + LH / 2, sel = st.selTicket === l.id;
        this.plate(ctx, b.x + PAD, y - 4, 8, 8, 2); ctx.fillStyle = TYPE_COLORS[t?.info?.type ?? ''] ?? '#8b949e'; ctx.fill();
        if (t?.info?.favorite) { ctx.fillStyle = STAR; ctx.beginPath(); ctx.arc(b.x + PAD + 8, y - 4, 2.2, 0, 6.3); ctx.fill(); }
        ctx.font = `${sel ? 700 : 500} ${NS}px ${this.fonts.sans}`; ctx.fillStyle = lit ? (sel || st.found?.has(l.id) ? '#09090b' : 'rgba(24,24,27,0.86)') : sel || st.found?.has(l.id) ? '#ffffff' : 'rgba(244,244,245,0.86)';
        ctx.fillText(l.text, b.x + PAD + 13, y + 0.5);
      });
      if (b.more > 0) { ctx.font = `500 ${NS}px ${this.fonts.sans}`; ctx.fillStyle = lit ? 'rgba(24,24,27,0.6)' : 'rgba(244,244,245,0.55)'; ctx.fillText(`+${b.more} more`, b.x + PAD + 13, b.y + PAD + b.lines.length * LH + LH / 2 + 0.5); }
    }
    ctx.restore();
  }

  /** Where a ticket that carries its name is on the screen, as high as `lift` (a skin seen through a camera projects it). */
  protected nameAt(_id: string, x: number, y: number, lift: number): { x: number; y: number } { const z = this.cam.z; return { x: (x - this.cam.x) * z + this.w / 2, y: (y - lift - this.cam.y) * z + this.h / 2 }; }
  /** Where a machine is on the screen, as it is seen (`seen`): what the names keep clear of. */
  protected rectOnScreen(b: { x: number; y: number; w: number; h: number }, _m: MachineSpec): { x: number; y: number; w: number; h: number } { const z = this.cam.z; return { x: (b.x - this.cam.x) * z + this.w / 2, y: (b.y - this.cam.y) * z + this.h / 2, w: b.w * z, h: b.h * z }; }

  protected labelOf({ m }: LabelView, pal: Palette): void { this.label(m.text, m.x + 0.12, m.y + 0.5, 0.62, m.color || pal.text2, { weight: 700, min: 10, max: 24 }); }

  /**
   * The floor, before anything built on it. It has no edge: it is drawn as far as what is built, plus room to build
   * further. Out of build mode it is dressed (see `floorLook.ts`): a light over the middle, dots where tiles meet, and
   * around a station that works or waits for someone, the glow of its lamp. In build mode it keeps plain lines, which
   * is what one places machines against.
   *
   * It is painted on a canvas of its own and only when something it shows has changed (the view, the floor, the
   * theme, what a station is doing): soft light over large areas is the costliest thing on the page to paint, and it
   * changes the least. So its cost does not grow with the number of stations lit.
   */
  /**
   * Whether the ground is concrete: tinted with the floor's colour and cut into slabs. The Fleex skin's own look only;
   * the skins built on it (neon, 3D) keep their plain ground.
   */
  protected get concrete(): boolean { return this.id === 'fleex'; }

  private floor(st: ViewState, S: Scene, pal: Palette): void {
    const d = this.dpr, z = this.cam.z, L = st.layout;
    /* not in build mode, and not under a lens: there, colour is the lens's reading */
    const lit: [StationSpec, Lamp][] = S.lit;
    const key: unknown[] = [this.cv.width, this.cv.height, this.cam.x, this.cam.y, z, st.edit, st.grid !== false, L, pal, st.floorColor ?? null, lit.map(([m, s]) => `${m.id}:${s}`).join()];
    if (!this.backdrop) this.backdrop = document.createElement('canvas');
    const cv = this.backdrop;
    if (key.length === this.backdropKey.length && key.every((v, i) => v === this.backdropKey[i])) { this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.drawImage(cv, 0, 0); return; }
    this.backdropKey = key;
    if (cv.width !== this.cv.width || cv.height !== this.cv.height) { cv.width = this.cv.width; cv.height = this.cv.height; }
    const ctx = cv.getContext('2d', { alpha: false })!, F = this.floorOf(L), look = floorLook(pal.floor);
    /* the ground, tinted with this floor's colour when the factory has several (the Fleex skin only) */
    const ground = this.concrete ? tintedFloor(pal.floor, st.floorColor) : pal.floor;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    /* the view never leaves the floor: a first coat of its colour keeps a rounding at its edge from showing anything else */
    ctx.fillStyle = ground; ctx.fillRect(0, 0, this.w, this.h);
    ctx.setTransform(z * d, 0, 0, z * d, (this.w / 2 - this.cam.x * z) * d, (this.h / 2 - this.cam.y * z) * d);
    /* the light over the middle and the dusk at the edges are in the floor's own paint: one opaque coat */
    rr(ctx, F.x - 0.5, F.y - 0.5, F.w + 1, F.h + 1, 0.7); ctx.fillStyle = this.floorPaint(ctx, F, st, pal, ground); ctx.fill();
    ctx.strokeStyle = st.edit ? pal.accent : pal.grid; ctx.lineWidth = st.edit ? 0.08 : 0.05; ctx.stroke();

    if (st.edit) {
      if (st.grid !== false && z >= 6) {
        ctx.strokeStyle = pal.grid; ctx.globalAlpha = 0.9; ctx.lineWidth = 1 / z; ctx.beginPath();
        for (let i = 0; i <= F.w; i++) { ctx.moveTo(F.x + i, F.y); ctx.lineTo(F.x + i, F.y + F.h); }
        for (let i = 0; i <= F.h; i++) { ctx.moveTo(F.x, F.y + i); ctx.lineTo(F.x + F.w, F.y + i); }
        ctx.stroke(); ctx.globalAlpha = 1;
      }
    } else {
      if (this.concrete) this.slabs(ctx, F, st, pal);
      this.dress(ctx, F, st, pal);
      /* amber around a machine that needs someone, a dimmer red around one that is off; one that simply works throws no light */
      for (const [m, s] of lit) this.glow(ctx, m, s, pal);
      ctx.globalAlpha = 1;
    }
    this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.drawImage(cv, 0, 0);
  }

  /** The light a station's lamp throws on the floor round it: amber when it needs someone, a dimmer red when it is off. */
  protected glow(ctx: CanvasRenderingContext2D, m: StationSpec, s: Lamp, pal: Palette): void {
    const R = Math.max(m.w, m.h) * 1.25;
    ctx.globalAlpha = floorLook(pal.floor).glow * (s === 'off' ? 0.7 : 1); ctx.drawImage(this.glowSprite(s === 'off' ? pal.danger : pal.warn), m.x + m.w / 2 - R, m.y + m.h / 2 - R, R * 2, R * 2);
  }

  /** The paint of the floor: out of build mode, a light over the middle and dusk at the edges, in one opaque coat. */
  protected floorPaint(ctx: CanvasRenderingContext2D, F: { x: number; y: number; w: number; h: number }, st: ViewState, pal: Palette, ground = pal.floor): string | CanvasGradient {
    if (st.edit) return ground;
    const look = floorLook(pal.floor), cx = F.x + F.w / 2, cy = F.y + F.h / 2, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(F.w, F.h) * 0.62);
    g.addColorStop(0, mix(ground, '#ffffff', look.light)); g.addColorStop(0.6, ground); g.addColorStop(1, mix(ground, '#000000', look.dusk));
    return g;
  }

  /**
   * The floor cut into slabs, like poured concrete: a faint joint every `SLAB` tiles, through the strong dots. Seen at
   * work and close; at the map it fades out. One repeating picture, stretched to the zoom: a joint stays 1 to 2 CSS
   * pixels thick, and a new picture is only made when the zoom crosses a power of two.
   */
  protected slabs(ctx: CanvasRenderingContext2D, F: { x: number; y: number; w: number; h: number }, st: ViewState, pal: Palette): void {
    const seen = st.grid === false ? 0 : fadeIn(this.cam.z, MAP_Z, MAP_Z + 4);
    if (seen <= 0) return;
    const d = this.dpr, px = SLAB * this.cam.z * d, side = slabSide(px), ink = slabInk(pal.light);
    const pattern = this.slabPattern(ctx, ink, side, d);
    if (!pattern) return;
    /* the picture is in the floor's own units (the context draws in tiles): `side` pixels are one slab, the joint centred on its line */
    pattern.setTransform?.(new DOMMatrix().scale(SLAB / side).translate(-d / 2, -d / 2));
    ctx.globalAlpha = seen; ctx.fillStyle = pattern; ctx.fillRect(F.x, F.y, F.w, F.h); ctx.globalAlpha = 1;
  }

  /** One slab's corner: a joint `d` pixels thick along its top and its left, on a picture `side` pixels square. Made once per ink and size. */
  private slabPattern(ctx: CanvasRenderingContext2D, ink: string, side: number, d: number): CanvasPattern | null {
    const key = `${ink}|${side}|${d}`;
    if (this.slabCache.has(key)) return this.slabCache.get(key)!;
    const cv = document.createElement('canvas'); cv.width = cv.height = side;
    const c = cv.getContext('2d')!, t = Math.max(1, Math.round(d));
    c.fillStyle = ink; c.fillRect(0, 0, side, t); c.fillRect(0, t, t, side - t);
    const pattern = ctx.createPattern(cv, 'repeat');
    this.slabCache.set(key, pattern);
    return pattern;
  }

  /** What the floor is dressed with out of build mode, over its paint: a dot where tiles meet, only the ones in view. */
  protected dress(ctx: CanvasRenderingContext2D, F: { x: number; y: number; w: number; h: number }, st: ViewState, pal: Palette): void {
    const z = this.cam.z, look = floorLook(pal.floor);
    {
      /* dots, only the ones in view: one path for the plain ones, one for the stronger ones */
      const seen = st.grid === false ? 0 : fadeIn(z, 8, 12);
      if (seen > 0) {
        const a = this.toWorld(0, 0), b = this.toWorld(this.w, this.h);
        const i0 = Math.max(F.x, Math.floor(a.x)), i1 = Math.min(F.x + F.w, Math.ceil(b.x)), j0 = Math.max(F.y, Math.floor(a.y)), j1 = Math.min(F.y + F.h, Math.ceil(b.y));
        for (const major of [false, true]) {
          const r = major ? 0.06 : 0.035, round = r * z >= 1.2;
          ctx.beginPath();
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            if ((i % MAJOR === 0 && j % MAJOR === 0) !== major) continue;
            if (round) { ctx.moveTo(i + r, j); ctx.arc(i, j, r, 0, Math.PI * 2); } else ctx.rect(i - r, j - r, r * 2, r * 2);
          }
          ctx.globalAlpha = seen; ctx.fillStyle = major ? look.major : look.dot; ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  /** A machine that stands on the floor casts a shadow on it (not in build mode, which is a plain drawing). A picture made once per size, and stamped. */
  protected shadows(st: ViewState, pal: Palette): void {
    if (st.edit) return;
    const look = floorLook(pal.floor), a = this.toWorld(0, 0), b = this.toWorld(this.w, this.h);
    for (const m of st.layout.machines) {
      /* a zone is paint on the floor and an exit a frame of light: only a machine stands on it */
      if (m.kind !== 'station' || m.x + m.w + SHADOW_PAD < a.x || m.x - SHADOW_PAD > b.x || m.y + m.h + SHADOW_PAD < a.y || m.y - SHADOW_PAD > b.y) continue;
      this.ctx.drawImage(this.shadowSprite(m.w, m.h, look.shadow), m.x - SHADOW_PAD, m.y - SHADOW_PAD, m.w + SHADOW_PAD * 2, m.h + SHADOW_PAD * 2);
    }
  }

  /** A lamp's light, fading from its colour to nothing: painted once per colour, then stamped at the strength wanted. */
  private glowSprite(color: string): HTMLCanvasElement {
    let cv = this.glowCache.get(color);
    if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const c = cv.getContext('2d')!, g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, veil(color, 1)); g.addColorStop(1, veil(color, 0)); c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    this.glowCache.set(color, cv);
    return cv;
  }

  /**
   * The shadow of a box of that size, alone (what casts it is drawn out of the picture). Blurring is what costs: it is
   * done once per size, at a fixed scale, and the soft picture is then stretched to the zoom.
   */
  private shadowSprite(w: number, h: number, color: string): HTMLCanvasElement {
    const key = `${w}x${h}|${color}`;
    let cv = this.shadowCache.get(key);
    if (cv) return cv;
    const S = 24, far = 10000;
    cv = document.createElement('canvas'); cv.width = Math.round((w + SHADOW_PAD * 2) * S); cv.height = Math.round((h + SHADOW_PAD * 2) * S);
    const c = cv.getContext('2d')!;
    c.shadowColor = color; c.shadowBlur = 0.5 * S; c.shadowOffsetX = far + 0.1 * S; c.shadowOffsetY = 0.16 * S; c.fillStyle = '#000';
    c.setTransform(S, 0, 0, S, -far, 0);
    rr(c, SHADOW_PAD + 0.12, SHADOW_PAD + 0.12, w - 0.24, h - 0.24, 0.3); c.fill();
    if (this.shadowCache.size > 200) this.shadowCache.clear();
    this.shadowCache.set(key, cv);
    return cv;
  }

  /** Veil every station and zone, then heat the ones the lens has a value for: yellow is little, red is the most on the floor. */
  protected lens(layer: LensLayer, L: FactoryLayout, pal: Palette): void {
    const ctx = this.ctx;
    for (const m of L.machines) {
      if (m.kind !== 'station' && m.kind !== 'zone') continue;
      const v = layer.values.get(m.id) ?? 0, k = layer.max > 0 && v > 0 ? Math.sqrt(v / layer.max) : 0, hue = Math.round(52 - 52 * k);
      rr(ctx, m.x + 0.07, m.y + 0.07, m.w - 0.14, m.h - 0.14, 0.28);
      ctx.fillStyle = 'rgba(9,9,11,0.66)'; ctx.fill();
      if (k > 0) {
        ctx.fillStyle = `hsla(${hue}, 95%, 55%, ${(0.16 + 0.5 * k).toFixed(2)})`; ctx.fill();
        ctx.strokeStyle = `hsl(${hue}, 95%, 60%)`; ctx.lineWidth = 0.05 + 0.08 * k; ctx.stroke();
      }
      const text = layer.text.get(m.id);
      this.label(text ?? '–', m.x + m.w / 2, m.y + m.h / 2 + 0.2, 0.44, text ? '#ffffff' : pal.light ? '#a1a1aa' : pal.text3, { align: 'center', weight: 700, mono: true, min: 9, max: 22, fit: m.w - 0.2, dark: true });
    }
  }

  /**
   * Every belt's bed, rails and dead end, in a few strokes: one fill for the beds, one stroke for the rails of each
   * colour, one for the dead ends. Painted belt by belt (`beltBase`), a floor of a few hundred tiles took a thousand
   * small strokes a frame, for the same picture.
   */
  protected beltBases(belts: readonly BeltView[], pal: Palette): void {
    const ctx = this.ctx, bends = (v: BeltView) => {
      const b = v.m, f = v.bend, dx = DX[b.dir], dy = DY[b.dir], fx = DX[f as 0], fy = DY[f as 0], cw = -dx * fy + dy * fx > 0, a0 = Math.atan2(-dy, -dx);
      return { px: b.x + 0.5 - fx * 0.5 + dx * 0.5, py: b.y + 0.5 - fy * 0.5 + dy * 0.5, a0, a1: a0 + (cw ? 1 : -1) * Math.PI / 2, cw };
    };
    ctx.beginPath();
    for (const v of belts) {
      if (v.bend < 0) { ctx.rect(v.m.x - 0.01, v.m.y - 0.01, 1.02, 1.02); continue; }
      const { px, py, a0, a1, cw } = bends(v);
      ctx.moveTo(px, py); ctx.arc(px, py, 1.01, a0, a1, !cw); ctx.closePath();
    }
    ctx.fillStyle = pal.belt; ctx.fill();
    /* a fast belt has its rails in the fast colour: it reads from far, where chevrons are no longer drawn */
    ctx.lineWidth = 0.09;
    for (const fast of [false, true]) {
      let any = false;
      ctx.beginPath();
      for (const v of belts) {
        if (!!v.m.fast !== fast) continue;
        any = true;
        const { x, y } = v.m;
        if (v.bend >= 0) {
          const { px, py, a0, a1, cw } = bends(v);
          for (const r of [0.955, 0.045]) { ctx.moveTo(px + Math.cos(a0) * r, py + Math.sin(a0) * r); ctx.arc(px, py, r, a0, a1, !cw); }
        } else for (const s of v.rails) {
          if (s === 0) { ctx.moveTo(x + 0.955, y); ctx.lineTo(x + 0.955, y + 1); } else if (s === 2) { ctx.moveTo(x + 0.045, y); ctx.lineTo(x + 0.045, y + 1); }
          else if (s === 1) { ctx.moveTo(x, y + 0.955); ctx.lineTo(x + 1, y + 0.955); } else { ctx.moveTo(x, y + 0.045); ctx.lineTo(x + 1, y + 0.045); }
        }
      }
      if (any) { ctx.strokeStyle = fast ? mix(pal.fast, pal.belt, 0.35) : pal.edge; ctx.stroke(); }
    }
    /* a belt that leads nowhere says so */
    if (belts.some((v) => v.dead)) {
      ctx.beginPath();
      for (const v of belts) {
        if (!v.dead) continue;
        const { x, y } = v.m, dx = DX[v.m.dir], dy = DY[v.m.dir];
        ctx.moveTo(x + 0.5 + dx * 0.42 - dy * 0.4, y + 0.5 + dy * 0.42 - dx * 0.4); ctx.lineTo(x + 0.5 + dx * 0.42 + dy * 0.4, y + 0.5 + dy * 0.42 + dx * 0.4);
      }
      ctx.strokeStyle = pal.danger; ctx.lineWidth = 0.12; ctx.stroke();
    }
  }

  /** One belt's bed, rails and dead end, on its own: for a skin that paints belts one by one, each at its depth. */
  protected beltBase(v: BeltView, pal: Palette): void {
    const ctx = this.ctx, b = v.m, f = v.bend, { x, y } = b, dx = DX[b.dir], dy = DY[b.dir];
    /* a fast belt has its rails in the fast colour: it reads from far, where chevrons are no longer drawn */
    ctx.strokeStyle = b.fast ? mix(pal.fast, pal.belt, 0.35) : pal.edge; ctx.lineWidth = 0.09;
    if (f >= 0) {
      const fx = DX[f as 0], fy = DY[f as 0], px = x + 0.5 - fx * 0.5 + dx * 0.5, py = y + 0.5 - fy * 0.5 + dy * 0.5;
      const a0 = Math.atan2(-dy, -dx), cw = -dx * fy + dy * fx > 0, a1 = a0 + (cw ? 1 : -1) * Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, 1.01, a0, a1, !cw); ctx.closePath(); ctx.fillStyle = pal.belt; ctx.fill();
      ctx.beginPath(); ctx.arc(px, py, 0.955, a0, a1, !cw); ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 0.045, a0, a1, !cw); ctx.stroke();
    } else {
      ctx.fillStyle = pal.belt; ctx.fillRect(x - 0.01, y - 0.01, 1.02, 1.02);
      ctx.beginPath();
      for (const s of v.rails) {
        if (s === 0) { ctx.moveTo(x + 0.955, y); ctx.lineTo(x + 0.955, y + 1); } else if (s === 2) { ctx.moveTo(x + 0.045, y); ctx.lineTo(x + 0.045, y + 1); }
        else if (s === 1) { ctx.moveTo(x, y + 0.955); ctx.lineTo(x + 1, y + 0.955); } else { ctx.moveTo(x, y + 0.045); ctx.lineTo(x + 1, y + 0.045); }
      }
      ctx.stroke();
    }
    /* a belt that leads nowhere says so */
    if (v.dead) {
      ctx.strokeStyle = pal.danger; ctx.lineWidth = 0.12; ctx.beginPath();
      ctx.moveTo(x + 0.5 + dx * 0.42 - dy * 0.4, y + 0.5 + dy * 0.42 - dx * 0.4); ctx.lineTo(x + 0.5 + dx * 0.42 + dy * 0.4, y + 0.5 + dy * 0.42 + dx * 0.4); ctx.stroke();
    }
  }

  /**
   * The chevrons that run along a belt. A fast belt says it is one three ways: its chevrons come in pairs, in the fast
   * colour, and they run twice as fast.
   */
  protected beltChevrons(v: BeltView, pal: Palette): void {
    const ctx = this.ctx, b = v.m, f = v.bend, dx = DX[b.dir], dy = DY[b.dir], fx = f >= 0 ? DX[f as 0] : 0, fy = f >= 0 ? DY[f as 0] : 0;
    const px = b.x + 0.5 - fx * 0.5 + dx * 0.5, py = b.y + 0.5 - fy * 0.5 + dy * 0.5, off = (this.turn * (b.fast ? CHEVRON_FAST : CHEVRON_PACE)) % 0.5;
    /* on its own, a belt strokes its chevrons; among the others (`chevrons`), it only adds them to the path they share */
    const alone = !this.chevronPath;
    if (alone) { ctx.strokeStyle = b.fast ? pal.fast : pal.chev; ctx.beginPath(); }
    const one = (u: number) => {
      let cx: number, cy: number, tx: number = dx, ty: number = dy;
      if (f >= 0) { const ca = Math.cos(u * Math.PI / 2), sa = Math.sin(u * Math.PI / 2); cx = px + 0.5 * (fx * sa - dx * ca); cy = py + 0.5 * (fy * sa - dy * ca); tx = dx * sa + fx * ca; ty = dy * sa + fy * ca; }
      else { cx = b.x + 0.5 + dx * (u - 0.5); cy = b.y + 0.5 + dy * (u - 0.5); }
      ctx.moveTo(cx - tx * 0.09 + ty * 0.19, cy - ty * 0.09 - tx * 0.19); ctx.lineTo(cx + tx * 0.09, cy + ty * 0.09); ctx.lineTo(cx - tx * 0.09 - ty * 0.19, cy - ty * 0.09 + tx * 0.19);
    };
    /* where a line starts, nothing comes in from behind: the half of a pair that would be drawn before the tile is left out */
    const fed = v.fed;
    for (let k = 0; k < 2; k++) {
      const u = off + k * 0.5;
      if (!b.fast) { one(u); continue; }
      if (fed || u - CHEVRON_PAIR / 2 >= 0) one(u - CHEVRON_PAIR / 2);
      one(u + CHEVRON_PAIR / 2);
    }
    if (alone) ctx.stroke();
  }
  /** The belts' chevrons are being gathered in one path (`chevrons`): a belt adds its own and strokes nothing. */
  private chevronPath = false;
  /** Every belt's chevrons: one stroke for those of each colour, instead of one a chevron. */
  protected chevrons(belts: readonly BeltView[], pal: Palette): void {
    const ctx = this.ctx;
    ctx.lineWidth = 0.07; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const fast of [false, true]) {
      const some = belts.filter((v) => !!v.m.fast === fast);
      if (!some.length) continue;
      ctx.beginPath(); this.chevronPath = true;
      try { for (const v of some) this.beltChevrons(v, pal); } finally { this.chevronPath = false; }
      ctx.strokeStyle = fast ? pal.fast : pal.chev; ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  /**
   * A Set gantry: two posts either side of the belt and a beam across it. A ticket goes under the beam, stops there
   * the time it takes to write what the gantry changes, and goes on. What the gantry does is written on a plate
   * beside it, one operation a line, so its setting is read from the floor; red when it could not write.
   */
  protected gantry(v: BeltView, pal: Palette): void {
    const ctx = this.ctx, b = v.m, g = v.gantry!, { x, y } = b, across = g.across;
    const under = g.under, col = g.failed ? pal.danger : g.pass ? pal.ok : SET;
    /* laid out for a belt that runs east-west; turned a quarter for one that runs north-south */
    const box = (rx: number, ry: number, rw: number, rh: number, r: number) => { if (across) rr(ctx, x + rx, y + ry, rw, rh, r); else rr(ctx, x + ry, y + rx, rh, rw, r); };
    if (!this.gantryFrame(v, col, pal)) {
      ctx.strokeStyle = col; ctx.lineWidth = 0.045;
      for (const off of [-0.11, 0.89]) { box(0.09, off, 0.82, 0.22, 0.07); ctx.fillStyle = pal.body; ctx.fill(); ctx.stroke(); }
      box(0.365, -0.07, 0.27, 1.14, 0.09); ctx.fillStyle = col; ctx.globalAlpha = under ? 0.85 : 0.32; ctx.fill(); ctx.globalAlpha = 1; ctx.lineWidth = 0.035; ctx.stroke();
    }
    if (this.cam.z < 13 && !g.asked) return;
    const lines = g.lines, side = g.side;
    this.boards.push({ lift: this.lifted, lines, inks: lines.map((l, i) => (l.endsWith(' yet') || l.endsWith(' more') || l === 'lets everything through' ? pal.text3 : i >= g.set ? (g.pass ? pal.ok : pal.danger) : col)), col, side, wx: x + (side === 'right' ? 1 : side === 'left' ? 0 : 0.5), wy: y + (side === 'below' ? 1.1 : side === 'above' ? -0.1 : 0.5) });
  }

  /**
   * The arm of a toll: a short red arm on the edge of its belt, on the side it rejects to. It takes what the toll
   * rejects from the middle of the belt to the middle of the next tile, swinging by the way the belt runs, so it
   * does not cross what is coming.
   */
  /** A gantry's posts and beam, its own way: true when drawn. */
  protected gantryFrame(_v: BeltView, _col: string, _pal: Palette): boolean { return false; }

  protected tollArm(v: BeltView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, { ex, ey, hx, hy, carried } = v.toll!;
    const col = pal.danger, steel = mix(pal.body, pal.text2, 0.38), link = (dx: number, dy: number) => { ctx.beginPath(); ctx.moveTo(ex + dx, ey + dy); ctx.lineTo(hx + dx, hy + dy); ctx.stroke(); };
    ctx.lineCap = 'round';
    if (!st.edit) { ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 0.22; link(0.05, 0.08); }
    if (carried) { ctx.lineCap = 'butt'; this.ticket(carried, st); ctx.lineCap = 'round'; }
    ctx.strokeStyle = steel; ctx.lineWidth = 0.2; link(0, 0);
    ctx.strokeStyle = col; ctx.lineWidth = 0.06; link(0, 0);
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(hx, hy, 0.15, 0, 6.3); ctx.fillStyle = 'rgba(24,24,27,0.3)'; ctx.fill(); ctx.strokeStyle = pal.text; ctx.lineWidth = 0.045; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 0.17, 0, 6.3); ctx.fillStyle = pal.body; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.055; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 0.06, 0, 6.3); ctx.fillStyle = steel; ctx.fill();
  }

  /** Two belts crossing: the north-south one passes under, the east-west one over it. */
  protected bridge(v: BridgeView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, { m, riders } = v, { x, y } = m;
    /*
     * A bridge has no direction and no speed of its own: each lane is drawn the way the belts that feed it send
     * tickets across, and as fast as they do. A fast lane looks like a fast belt (paired chevrons in the fast colour,
     * running twice as fast, coloured rails), whichever lane it is, and the other lane keeps its own look.
     */
    const flow = v.flow;
    const rail = (fast: boolean, plain: string) => (fast ? mix(pal.fast, pal.belt, 0.35) : plain);
    ctx.fillStyle = pal.belt; ctx.fillRect(x - 0.01, y - 0.01, 1.02, 1.02);
    const lane = (f: LaneFlow, horizontal: boolean, fast: boolean) => {
      const cx0 = x + 0.5, cy0 = y + 0.5, off = (this.turn * (fast ? CHEVRON_FAST : CHEVRON_PACE)) % 0.5;
      ctx.lineWidth = 0.07; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      /* one chevron at `u` along the lane, pointing the way `s` says (+1 east or south, -1 west or north); a pair of them on a fast lane */
      const chevron = (u: number, s: number) => { if (fast) { single(u - s * CHEVRON_PAIR / 2, s); single(u + s * CHEVRON_PAIR / 2, s); } else single(u, s); };
      const single = (u: number, s: number) => {
        const cx = cx0 + (horizontal ? u : 0), cy = cy0 + (horizontal ? 0 : u);
        ctx.beginPath();
        if (horizontal) { ctx.moveTo(cx - 0.09 * s, cy - 0.19); ctx.lineTo(cx + 0.09 * s, cy); ctx.lineTo(cx - 0.09 * s, cy + 0.19); }
        else { ctx.moveTo(cx - 0.19, cy - 0.09 * s); ctx.lineTo(cx, cy + 0.09 * s); ctx.lineTo(cx + 0.19, cy - 0.09 * s); }
        ctx.stroke();
      };
      if (f === 'none') {
        /* nothing feeds this lane yet: a plain mark, no arrow that would promise a way */
        ctx.strokeStyle = pal.chev; ctx.globalAlpha = 0.6; ctx.beginPath();
        if (horizontal) { ctx.moveTo(cx0 - 0.16, cy0); ctx.lineTo(cx0 + 0.16, cy0); } else { ctx.moveTo(cx0, cy0 - 0.16); ctx.lineTo(cx0, cy0 + 0.16); }
        ctx.stroke(); ctx.globalAlpha = 1;
      } else if (f === 'clash') {
        /* fed from both ends: two chevrons facing each other, in the colour of a fault */
        ctx.strokeStyle = pal.danger; chevron(-0.2, 1); chevron(0.2, -1);
      } else {
        const s = f === 0 || f === 1 ? 1 : -1;
        ctx.strokeStyle = fast ? pal.fast : pal.chev;
        for (let k = 0; k < 2; k++) chevron(s * (off + k * 0.5 - 0.5), s);
        /*
         * Chevrons run in step along the whole lane, belts and bridge alike, so the one about to come in and the one
         * that has just left overlap this tile's edges. They are drawn by the neighbouring belts, before this tile's
         * background went over them: without this they would come in with their tip cut off and leave their tail
         * behind. Put back, inside this tile only, what the background covered.
         */
        ctx.save(); ctx.beginPath(); ctx.rect(x - 0.01, y - 0.01, 1.02, 1.02); ctx.clip();
        chevron(s * (off - 1), s); chevron(s * (off + 0.5), s);
        ctx.restore();
      }
      ctx.lineCap = 'butt';
    };
    const draw = (r: Placed) => this.ticket(r, st);
    /* under: the north-south lane, between its two rails */
    ctx.strokeStyle = rail(flow.underFast, pal.edge); ctx.lineWidth = 0.09; ctx.beginPath(); ctx.moveTo(x + 0.045, y); ctx.lineTo(x + 0.045, y + 1); ctx.moveTo(x + 0.955, y); ctx.lineTo(x + 0.955, y + 1); ctx.stroke();
    if (this.cam.z >= 8) lane(flow.under, false, flow.underFast);
    for (const r of riders) if (r.fx === 0) draw(r);
    /* over: the deck of the east-west lane, with a shadow on the lane below */
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x, y + 0.1, 1, 0.8);
    ctx.fillStyle = pal.belt; ctx.fillRect(x - 0.01, y + 0.16, 1.02, 0.68);
    ctx.strokeStyle = rail(flow.overFast, pal.text3); ctx.lineWidth = 0.08; ctx.beginPath(); ctx.moveTo(x, y + 0.16); ctx.lineTo(x + 1, y + 0.16); ctx.moveTo(x, y + 0.84); ctx.lineTo(x + 1, y + 0.84); ctx.stroke();
    if (this.cam.z >= 8) lane(flow.over, true, flow.overFast);
    for (const r of riders) if (r.fx !== 0) draw(r);
  }

  /**
   * An arm: a base on its tile, a flat link, and a suction cup that holds the ticket. Under it, painted on its tile,
   * an arrow in its colour says which way it works: narrow where it takes, wide where it drops, its head at the edge.
   * It is there when the arm is at rest or turned the other way, which is when one needs it.
   */
  protected arm(v: ArmView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, { m: a, bx, by, dx, dy, hx, hy, carried, filtered } = v;
    const col = armColor(a, { plain: pal.text2, sorts: pal.warn }), steel = mix(pal.body, pal.text2, 0.38);
    if (!this.armBody(v, st, pal, col, steel)) {
      const link = (ox: number, oy: number) => { ctx.beginPath(); ctx.moveTo(bx + ox, by + oy); ctx.lineTo(hx + ox, hy + oy); ctx.stroke(); };
      this.wayMark(bx, by, dx, dy, col, st.edit ? 1 : 0.62);
      ctx.lineCap = 'round';
      if (!st.edit) { ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 0.31; link(0.06, 0.1); }
      /* what it carries is held: it moves with the cup */
      if (carried) { ctx.lineCap = 'butt'; this.ticket(carried, st); ctx.lineCap = 'round'; }
      ctx.strokeStyle = steel; ctx.lineWidth = 0.29; link(0, 0);
      ctx.strokeStyle = col; ctx.lineWidth = 0.08; link(0, 0);
      ctx.lineCap = 'butt';
      /* the cup: a ring, through which the ticket shows, the one it holds as the one that waits for it on the quay */
      ctx.beginPath(); ctx.arc(hx, hy, 0.2, 0, 6.3); ctx.fillStyle = 'rgba(24,24,27,0.3)'; ctx.fill(); ctx.strokeStyle = pal.text; ctx.lineWidth = 0.055; ctx.stroke();
      ctx.beginPath(); ctx.arc(hx, hy, 0.055, 0, 6.3); ctx.fillStyle = pal.text; ctx.fill();
      ctx.beginPath(); ctx.arc(bx, by, 0.25, 0, 6.3); ctx.fillStyle = pal.body; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.068; ctx.stroke();
      ctx.beginPath(); ctx.arc(bx, by, 0.09, 0, 6.3); ctx.fillStyle = steel; ctx.fill();
    }
    const { tag, asked } = v;
    if (!tag || (!asked && (st.armTags === false || this.cam.z < 11))) return;
    /*
     * What the arm takes is written past its head, on the side it drops on: on its own row for an arm that points
     * sideways, in its own column otherwise. Arms stacked against a station then each carry their own tag, where a
     * tag above the arm read as belonging to the one before.
     */
    /* the tag is in the arm's colour: a dark plate tinted with it, and the colour lightened for the ink */
    /* on a light floor: a light plate tinted with it, and the colour darkened for the ink (`write` sees to the ink) */
    const o = { min: 9, max: 12, mono: true, plate: pal.light ? (a.color ? mix('#ffffff', col, 0.2) : filtered ? '#fef3c7' : 'rgba(9,9,11,0.84)') : a.color ? mix('#09090b', col, 0.2) : filtered ? 'rgba(40,32,4,0.92)' : 'rgba(9,9,11,0.84)' };
    const ink = pal.light ? (a.color ? col : filtered ? '#92400e' : pal.text2) : a.color ? mix(col, '#ffffff', 0.45) : filtered ? '#fde68a' : pal.text2;
    /* a teleporter is a tile a tag must not cover either: it has its ring and its own plate */
    if (v.solidDst && v.solidSrc) {
      /* squeezed between two machines, there is no room on its own line: beside it, as a last resort */
      if (dy === 0) this.label(tag, bx, a.y - 0.28, 0.3, ink, { ...o, align: 'center' });
      else this.label(tag, a.x + 1.14, by, 0.3, ink, { ...o, fit: 6 });
      return;
    }
    /* past the head, unless that is a machine: then behind the arm, over the belt it takes from */
    const fx = v.solidDst ? -dx : dx, fy = v.solidDst ? -dy : dy;
    if (fx > 0) this.label(tag, a.x + 1.12, by, 0.3, ink, { ...o, align: 'left', fit: 5 });
    else if (fx < 0) this.label(tag, a.x - 0.12, by, 0.3, ink, { ...o, align: 'right', fit: 5 });
    else this.label(tag, bx, fy > 0 ? a.y + 1.3 : a.y - 0.3, 0.3, ink, { ...o, align: 'center', fit: 2.6 });
  }

  /** An arm's way mark, link, cup and base (and what it carries), its own way: true when drawn. */
  protected armBody(_v: ArmView, _st: ViewState, _pal: Palette, _col: string, _steel: string): boolean { return false; }

  /** The arrow painted under an arm, from where it takes to where it drops. */
  protected wayMark(bx: number, by: number, dx: number, dy: number, col: string, strength: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    WAY.forEach(([u, v], i) => { const X = bx + u * dx - v * dy, Y = by + u * dy + v * dx; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
    ctx.closePath();
    ctx.fillStyle = col; ctx.globalAlpha = 0.26 * strength; ctx.fill();
    ctx.strokeStyle = col; ctx.globalAlpha = 0.7 * strength; ctx.lineWidth = 0.034; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.globalAlpha = 1; ctx.lineJoin = 'miter';
  }

  /**
   * The quay of each arm that takes from a box: a notch in its edge, in the arm's colour (a painted square on a
   * zone, which is paint itself), and the tickets on their way out, in line at the quay of the arm that will take
   * them. They slide there, slowly enough to be seen going.
   */
  protected quays(quays: Quay[], st: ViewState, pal: Palette, painted: boolean): void {
    const ctx = this.ctx;
    for (const { a, q, line, more, moreAt } of quays) {
      rr(ctx, q.x, q.y, q.w, q.h, 0.11);
      if (painted) { ctx.globalAlpha = 0.75; ctx.setLineDash([0.09, 0.07]); } else { ctx.fillStyle = pal.floor; ctx.fill(); }
      ctx.strokeStyle = armColor(a, { plain: pal.text2, sorts: pal.warn }); ctx.lineWidth = 0.045; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      /* the last in line first: the one that leaves next is on top */
      for (const p of line) this.ticket(p, st);
      if (more > 0 && moreAt) this.label(`+${more}`, moreAt.x, moreAt.y, 0.2, pal.text2, { mono: true, align: 'center', plate: 'rgba(9,9,11,0.84)' });
    }
  }

  /**
   * A station as a machine (see `machineArt.ts`): head plate, light, places, a bay for what was set aside, and a quay
   * in front of each arm for what is done. A status station stays the small box it was: it holds nothing.
   */
  protected station(v: StationView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, z = this.cam.z, { m, gate, parts: P, sorted: S, lamp: L } = v, { x, y, w, h } = m;
    const kind = v.run, look = kind ? KIND_LOOK[kind] : null, tint = look?.hue ?? pal.amber, tiny = (text: string, r: Rect, color = pal.text3) => this.label(text, r.x + 0.1, r.y + 0.17, 0.15, color, { weight: 700 });
    const pit = (r: Rect) => this.pit(r, pal);
    const drum = v.dispatch ? this.drumOf(v) : null;
    /* a dispatch station is a drum of its own (no switch, nothing runs): drawn whole by `dispatchBox` */
    if (drum) this.dispatchBox(v, drum, pal);
    else {
      this.stationBody(v, tint, pal);
      if (this.runMarks && v.runFrom !== null) this.runSweep(v, pal);
      this.stationHead(v, tint, pal);
      this.lamp(v, st.hoverLamp === m.id, pal);
    }
    /* places, or what a gate decides on */
    if (gate) {
      pit(P.work); this.stamp(P.work, pal); tiny(`TO DECIDE · ${S.deciding.length}`, P.work);
      for (const p of v.deciding) this.ticket(p, st);
      if (v.decidingMore > 0) this.label(`+${v.decidingMore}`, P.work.x + P.work.w - 0.1, P.work.y + P.work.h - 0.2, 0.22, pal.text2, { mono: true, align: 'right' });
    } else {
      for (const { c, t: p, size, cx, cy } of v.places) {
        pit(c);
        const t = p?.t;
        tiny(t ? (t.phase === 'running' ? (kind === 'jev' ? 'ASKING' : 'RUNNING') : 'HELD') : 'FREE', c, t?.phase === 'running' ? pal.ok : pal.text3);
        /* each run its own clock, on the line of its word: several at once, each says how long it has been going */
        const from = this.runMarks && t?.phase === 'running' && 0.17 * z >= 6 ? runFrom([t]) : null;
        if (from !== null) this.label(span(Date.now() - from), c.x + c.w - 0.1, c.y + 0.17, 0.15, pal.ok, { mono: true, weight: 700, align: 'right', min: 9, max: 12 });
        if (!t && kind && c.w * z >= 38) this.idle(kind, cx, cy, size, c, pal.light ? mix(tint, '#000000', 0.3) : tint);
        if (p) this.ticket(p, st);
      }
      if (v.extra && !drum) this.label(`+${v.extra}`, P.work.x + P.work.w - 0.1, P.work.y + 0.2, 0.22, pal.text2, { mono: true, align: 'right', plate: 'rgba(9,9,11,0.84)' });
    }
    if (P.lanes && v.lanes) this.lanes(P.lanes, v.lanes, tint, pal);
    /* what is done and that no arm takes: it will not leave by itself, and says so in red */
    if (P.out) {
      const o = P.out;
      this.tray(o, pal); tiny('NO ARM', o, pal.danger);
      for (const p of v.stuck) this.ticket(p, st);
      if (v.stuckMore > 0) this.label(`+${v.stuckMore}`, o.x + o.w / 2, o.y + o.h - 0.16, 0.2, pal.text2, { mono: true, align: 'center' });
    }
    /* the bay: what was set aside. Hazard stripes on its edge, as a hold area has. */
    if (P.aside) {
      const a = P.aside, band = 0.42, aside = v.asideCount;
      pit(a);
      this.hazard(a, band, aside > 0, pal);
      this.label('SET ASIDE', a.x + band + 0.1, a.y + 0.17, 0.15, pal.light ? (aside ? pal.warn : pal.text3) : veil(pal.warn, aside ? 0.9 : 0.45), { weight: 700 });
      for (const p of v.aside) this.ticket(p, st);
      if (v.asideMore > 0) this.label(`+${v.asideMore}`, a.x + a.w - 0.1, a.y + a.h / 2, 0.22, pal.text2, { mono: true, align: 'right' });
    }
    this.quays(v.quays, st, pal, false);
    /* the model it runs on, under it: its own, else its persona's, or a panel's orchestrator */
    const model = v.model;
    if (model) { const b = bodyOf(m), look = modelTagLook(model, pal.light); this.label(modelTag(model), b.x + b.w / 2, b.y + b.h + 0.26, 0.24, look.ink, { align: 'center', mono: true, plate: look.plate, min: 9, max: 12, fit: b.w + 1 }); }
    /* a script station says what it runs when it is pointed at: one line a command */
    if (v.plate) {
      const lines = v.plate, col = tint;
      /* over the station, or under it when there is no room left above in the view */
      const above = (y - this.cam.y) * z + this.h / 2 > lines.length * 15 + 24;
      this.boards.push({ lift: this.lifted, lines, inks: lines.map((l) => (l.startsWith('no command') || l.endsWith(' yet') ? pal.text3 : col)), col, side: above ? 'above' : 'below', wx: x + w / 2, wy: above ? y : y + h });
    }
    if (L === 'off') { ctx.globalAlpha = 0.28; this.trace(m); ctx.fillStyle = '#000'; ctx.fill(); ctx.globalAlpha = 1; }
  }

  /**
   * A gate's mark, faint behind what it decides on: a rubber stamp come down at a slant — a double ring of ink and a
   * tick, no word. It tells a gate from a zone or a machine at a glance: here, someone judges.
   */
  protected stamp(r: Rect, pal: Palette): void {
    const ctx = this.ctx, R = Math.min(r.w, r.h) * 0.34;
    if (R < 0.25) return;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, ink = veil(pal.amber, pal.light ? 0.16 : 0.2);
    ctx.save();
    rr(ctx, r.x, r.y, r.w, r.h, 0.14); ctx.clip();
    ctx.translate(cx, cy); ctx.rotate(-0.21);
    ctx.strokeStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    /* a thick outer ring and a thin inner one, as a rubber stamp has */
    ctx.lineWidth = R * 0.11; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = R * 0.035; ctx.beginPath(); ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2); ctx.stroke();
    /* the tick, struck hard */
    ctx.lineWidth = R * 0.16; ctx.beginPath();
    ctx.moveTo(-R * 0.4, R * 0.01); ctx.lineTo(-R * 0.12, R * 0.29); ctx.lineTo(R * 0.4, -R * 0.29); ctx.stroke();
    ctx.restore();
  }

  /**
   * A Jev station's board: its lanes over the last 7 days, one a line: a light (its hue when an arm takes the lane, red
   * when none does), the name, a bar against the busiest lane, and the count.
   */
  protected lanes(r: Rect, lanes: NonNullable<StationView['lanes']>, tint: string, pal: Palette): void {
    const ctx = this.ctx, top = r.y + 0.38, room = Math.max(1, Math.floor((r.h - 0.46) / 0.26));
    const row = Math.min(0.36, (r.h - 0.46) / Math.max(1, Math.min(room, lanes.length)));
    this.pit(r, pal);
    this.label('LANES · 7 DAYS', r.x + 0.12, r.y + 0.17, 0.15, pal.text3, { weight: 700, fit: r.w - 0.2 });
    if (0.15 * this.cam.z < 5) return;
    const shown = lanes.length > room ? lanes.slice(0, room - 1) : lanes, max = Math.max(1, ...lanes.map((l) => l.count));
    const nameW = Math.min(1.5, r.w * 0.42), barX = r.x + 0.3 + nameW, numW = 0.36, barW = Math.max(0, r.x + r.w - 0.12 - numW - barX - 0.08);
    shown.forEach((l, i) => {
      const y = top + i * row + row / 2, ink = l.armed ? tint : pal.danger;
      ctx.beginPath(); ctx.arc(r.x + 0.19, y, 0.055, 0, 6.3); ctx.fillStyle = ink; ctx.fill();
      this.label(l.name, r.x + 0.32, y, 0.17, l.armed ? pal.text2 : pal.danger, { mono: true, fit: nameW - 0.06 });
      if (barW > 0.2) {
        rr(this.ctx, barX, y - 0.045, barW, 0.09, 0.045); ctx.fillStyle = veil(ink, 0.14); ctx.fill();
        if (l.count) { rr(this.ctx, barX, y - 0.045, Math.max(0.09, (barW * l.count) / max), 0.09, 0.045); ctx.fillStyle = veil(ink, 0.75); ctx.fill(); }
      }
      this.label(String(l.count), r.x + r.w - 0.12, y, 0.17, l.count ? pal.text : pal.text3, { mono: true, align: 'right', weight: 700 });
    });
    if (shown.length < lanes.length) this.label(`+${lanes.length - shown.length} lanes`, r.x + 0.32, top + shown.length * row + row / 2, 0.15, pal.text3, { mono: true });
  }

  /** The tray of what is done and that no arm takes: a place with a red edge. */
  protected tray(o: Rect, pal: Palette): void {
    const ctx = this.ctx;
    this.pit(o, pal); ctx.strokeStyle = pal.danger; ctx.lineWidth = 0.04; ctx.stroke();
  }
  /** The hazard stripes on the edge of the bay, `band` wide; brighter when something is set aside. */
  protected hazard(a: Rect, band: number, full: boolean, pal: Palette): void {
    const ctx = this.ctx;
    ctx.save(); rr(ctx, a.x, a.y, a.w, a.h, 0.14); ctx.clip(); ctx.beginPath(); ctx.rect(a.x, a.y, band, a.h); ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(a.x, a.y, band, a.h);
    ctx.strokeStyle = veil(pal.light ? HAZARD : pal.warn, full ? (pal.light ? 1 : 0.75) : pal.light ? 0.7 : 0.35); ctx.lineWidth = 0.09; ctx.beginPath();
    for (let k = -a.h; k < band + a.h; k += 0.22) { ctx.moveTo(a.x + k, a.y + a.h); ctx.lineTo(a.x + k + a.h, a.y); }
    ctx.stroke(); ctx.restore();
  }

  /** A place is a hollow in the body: deep on a dark machine, a faint shade on a light one, where what is written in it must still read. */
  protected pit(r: Rect, pal: Palette): void {
    const ctx = this.ctx;
    rr(ctx, r.x, r.y, r.w, r.h, 0.14); ctx.fillStyle = pal.light ? 'rgba(0,0,0,0.07)' : 'rgba(0,0,0,0.4)'; ctx.fill(); ctx.lineWidth = 0.02; ctx.strokeStyle = pal.light ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.06)'; ctx.stroke();
  }
  /** The body: a plate lit from above. A gate keeps its dashed amber edge; what runs something has its kind's shape and hue. */
  protected stationBody(v: StationView, tint: string, pal: Palette): void {
    const ctx = this.ctx, { m, gate } = v, kind = v.run, { x, y, w, h } = m;
    if (kind) this.behind(m, kind, tint, pal);
    this.trace(m);
    ctx.fillStyle = this.bodyFill(kind, y, h, pal);
    ctx.fill();
    const edge = this.bodyEdge(gate, tint, pal);
    ctx.lineWidth = edge.width; ctx.strokeStyle = edge.color;
    if (gate) ctx.setLineDash([0.3, 0.2]);
    ctx.stroke(); ctx.setLineDash([]);
    if (kind === 'script') {
      /* the title bar of a terminal window, with its three buttons */
      ctx.fillStyle = veil(tint, 0.22); ctx.fillRect(x + 0.1, y + 0.1, w - 0.2, BAR - 0.04);
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + 0.3 + i * 0.2, y + 0.08 + BAR / 2, 0.055, 0, 6.3); ctx.fillStyle = veil(tint, 0.9 - i * 0.25); ctx.fill(); }
    }
  }
  /** The head plate: what it is (a full badge for what runs something, its word over the name), its name, and what it runs. */
  protected stationHead(v: StationView, tint: string, pal: Palette): void {
    const ctx = this.ctx, z = this.cam.z, { m, gate, parts: P } = v, kind = v.run, look = kind ? KIND_LOOK[kind] : null;
    rr(ctx, P.badge.x, P.badge.y, P.badge.w, P.badge.h, 0.18);
    if (kind) { ctx.fillStyle = tint; ctx.fill(); } else { ctx.fillStyle = veil(tint, 0.16); ctx.fill(); ctx.lineWidth = 0.035; ctx.strokeStyle = veil(tint, 0.55); ctx.stroke(); }
    if (P.badge.w * z >= 11) this.glyph(m.exec, P.badge.x + P.badge.w * 0.15, P.badge.y + P.badge.h * 0.15, P.badge.w * 0.7, kind ? '#09090b' : tint, kind ? 2.2 : 2);
    /* the word needs room to be read: seen from far, the head keeps its two lines and the shape and the hue say the kind */
    /* each place says how long its own run has been going; the head, just left of the light, only for the runs no place shows (the oldest of them) */
    const since = this.runMarks && v.extraFrom !== null && 0.17 * z >= 6 ? span(Date.now() - v.extraFrom) : null, sinceW = since ? (since.length * 0.62 * Math.min(12, Math.max(9, 0.2 * z))) / z + 0.12 : 0;
    if (since) this.label(since, P.lamp.x - 0.08, P.name.y - 0.13, 0.2, pal.ok, { mono: true, weight: 700, align: 'right', min: 9, max: 12 });
    const fit = P.lamp.x - P.name.x - 0.1 - sinceW, worded = !!look && 0.17 * z >= 6;
    if (worded) this.label(look.word, P.name.x, P.name.y - 0.13, 0.17, tint, { mono: true, weight: 700, spacing: 0.16, fit });
    this.label(m.name || (gate ? 'Gate' : 'Station'), P.name.x, P.name.y + (worded ? 0.14 : 0), worded ? 0.31 : 0.33, pal.text, { weight: 650, min: 9, max: 17, fit, name: { m, edge: tint } });
    const what = v.what;
    this.label(worded ? what : `${gate ? 'gate' : m.exec} · ${what}`, P.name.x, P.name.y + (worded ? 0.44 : 0.36), worded ? 0.19 : 0.2, pal.text3, { fit });
  }
  /** Where each dispatch station's drum last stopped, and the decision it last played (see `dispatchDrum.ts`). */
  private drums = new Map<string, DrumMemo>();
  private drumOf(v: StationView): Drum {
    const d = v.dispatch!, id = v.m.id;
    const { drum, memo } = dispatchDrum(v.m, d.tickets, d.stuck, this.drums.get(id), Date.now(), stillMotion());
    if (memo) this.drums.set(id, memo);
    /* the band runs, or shows where it stopped: painted again at every frame */
    if (drum.face === 'spin' || drum.face === 'landed') void this.clock;
    return drum;
  }
  /** The colour of a lane: the one of the arm that takes it, as its quay shows it; a lane no arm takes is grey. */
  private laneInk(v: StationView, lane: string, pal: Palette): string {
    const arm = v.dispatch?.arms[lane];
    return arm ? armColor(arm, { plain: pal.text2, sorts: pal.warn }) : pal.text3;
  }
  /**
   * A dispatch station, as its mock-up has it (the canvas "Dispatch — propositions visuelles par état", piste B,
   * drawn for a box 5 tiles wide: 48 px a tile). A body tinted with its colour; a badge, the word DISPATCH over its
   * name, and under them what it is doing; a window where its drum turns, its rules then its fallback on a band, the
   * row in the window's frame the one that held; under the window, what it did. Unset: dashed amber.
   */
  private dispatchBox(v: StationView, d: Drum, pal: Palette): void {
    const ctx = this.ctx, z = this.cam.z, m = v.m, { x, y, w, h } = m, lit = pal.light, col = DISPATCH_COLOR;
    const ink = lit ? '#a4441f' : '#e8a083', edge = lit ? '#e9b9a5' : veil(col, 0.6), unset = d.face === 'unset';
    const state = unset ? pal.amber : d.face === 'stuck' ? pal.danger : d.face === 'landed' && d.pick !== null ? this.laneInk(v, d.rows[d.pick]!.lane, pal) : d.face === 'spin' ? col : ink;
    /* the body */
    rr(ctx, x + 0.04, y + 0.04, w - 0.08, h - 0.08, 0.33);
    ctx.fillStyle = lit ? mix(pal.floor, col, 0.06) : mix(pal.body, col, 0.07); ctx.fill();
    ctx.strokeStyle = unset ? pal.amber : d.face === 'spin' || d.face === 'landed' ? col : edge; ctx.lineWidth = 0.045;
    if (unset) ctx.setLineDash([0.18, 0.12]); ctx.stroke(); ctx.setLineDash([]);
    /* the head: badge, word, name, and what it is doing */
    const bx = x + 0.25, by = y + 0.25, bs = 0.75;
    rr(ctx, bx, by, bs, bs, 0.19); ctx.fillStyle = veil(col, lit ? 0.12 : 0.18); ctx.fill(); ctx.strokeStyle = unset ? pal.amber : edge; ctx.lineWidth = 0.03; ctx.stroke();
    if (bs * z >= 11) this.glyph('dispatch', bx + bs * 0.17, by + bs * 0.17, bs * 0.66, ink, 2);
    const nx = x + 1.21, fit = w - 1.21 - 0.25;
    if (z >= 7) this.label('DISPATCH', nx, y + 0.35, 0.19, ink, { mono: true, weight: 700, min: 7, max: 10, fit, spacing: 0.04 });
    this.label(m.name || 'Dispatch', nx, y + 0.68, 0.29, pal.text, { weight: 650, min: 9, max: 15, fit, name: { m, edge: col } });
    this.label(d.head, x + 0.25, y + 1.3, 0.2, state, { mono: true, weight: 700, min: 7, max: 11, fit: w - 0.5 });
    /* the window: 3 rows of 28 px, its middle one framed */
    const rowH = 0.58, mx = 0.58, win: Rect = { x: x + mx, y: y + 2.17, w: w - mx * 2, h: rowH * 3 }, cy = win.y + win.h / 2;
    if (win.y + win.h > y + h - 0.2) return;
    /* the notch over the window, pointing at the frame */
    ctx.beginPath(); ctx.moveTo(win.x + win.w / 2 - 0.125, win.y - 0.17); ctx.lineTo(win.x + win.w / 2 + 0.125, win.y - 0.17); ctx.lineTo(win.x + win.w / 2, win.y - 0.04); ctx.closePath();
    ctx.fillStyle = unset ? pal.amber : d.face === 'idle' ? edge : state; ctx.fill();
    rr(ctx, win.x, win.y, win.w, win.h, 0.17); ctx.fillStyle = lit ? 'rgba(24,24,27,0.05)' : 'rgba(0,0,0,0.32)'; ctx.fill();
    if (unset) this.label('no rule yet', win.x + win.w / 2, cy, 0.23, pal.text3, { mono: true, weight: 700, align: 'center', min: 8, max: 12 });
    else if (z * rowH >= 9) {
      /* the band: each row at its place from the window's middle, fading out towards its edges */
      const n = d.rows.length, x0 = win.x + 0.17, x1 = win.x + win.w - 0.17;
      for (let k = Math.floor(d.pos) - 2; k <= Math.ceil(d.pos) + 2; k++) {
        const dist = k - d.pos, a = Math.abs(dist), alpha = a <= 1 ? 1 - 0.6 * a : Math.max(0, 0.4 - (a - 1) * 0.8);
        if (alpha < 0.04) continue;
        const r = d.rows[((k % n) + n) % n]!, ry = cy + dist * rowH;
        this.label(r.index < 0 ? '—' : String(r.index), x0, ry, 0.19, pal.text3, { mono: true, weight: 700, min: 7, max: 10, alpha });
        this.label(r.lane, x0 + 0.33, ry, 0.23, this.laneInk(v, r.lane, pal), { mono: true, weight: 700, min: 8, max: 12, alpha, fit: (x1 - x0) * 0.48 });
        this.label(r.cond, x1, ry, 0.2, pal.text3, { align: 'right', min: 7, max: 10, alpha, fit: (x1 - x0) * 0.45 });
      }
    }
    /* the frame the band stops in: tinted with the lane once it has stopped */
    rr(ctx, win.x - 0.04, cy - 0.31, win.w + 0.08, 0.62, 0.15);
    if (d.face === 'landed' || d.face === 'stuck') { ctx.fillStyle = veil(state, lit ? 0.08 : 0.12); ctx.fill(); }
    ctx.strokeStyle = unset ? pal.amber : d.face === 'idle' ? edge : state; ctx.lineWidth = 0.042;
    if (unset) ctx.setLineDash([0.1, 0.08]); ctx.stroke(); ctx.setLineDash([]);
    /* what it did, under the window */
    const ly = win.y + win.h + 0.36;
    if (ly + 0.1 < y + h) this.label(d.line, x + w / 2, ly, 0.21, d.face === 'idle' ? pal.text2 : state, { mono: true, weight: 700, align: 'center', min: 7, max: 11, fit: w - 0.5 });
    if (ly + 0.45 < y + h) this.label(d.note, x + w / 2, ly + 0.33, 0.21, pal.text3, { align: 'center', min: 7, max: 11, fit: w - 0.5 });
  }

  /** A station's run marks (a sweep round its edge, a run clock on its head): this skin's alone, a skin that paints stations its own way says no. */
  protected runMarks = true;
  /**
   * A station at work: a light that sweeps round its edge in the colour of what works, a turn every `SWEEP_S`.
   * Still, the plain colour all round, for who asked for less motion or where a conic gradient cannot be made.
   */
  protected runSweep(v: StationView, pal: Palette): void {
    const ctx = this.ctx, b = bodyOf(v.m);
    this.trace(v.m);
    ctx.lineWidth = pal.light ? 0.1 : 0.085;
    if (stillMotion() || typeof ctx.createConicGradient !== 'function') { ctx.strokeStyle = pal.ok; ctx.stroke(); return; }
    const g = ctx.createConicGradient((this.clock / SWEEP_S) * Math.PI * 2, b.x + b.w / 2, b.y + b.h / 2);
    g.addColorStop(0, veil(pal.ok, 0)); g.addColorStop(0.18, pal.ok); g.addColorStop(0.36, veil(pal.ok, 0)); g.addColorStop(1, veil(pal.ok, 0));
    ctx.strokeStyle = g; ctx.stroke();
  }
  /** The light: red off, amber it needs someone, green it works. On a machine that runs something it is the switch. */
  protected lamp(v: StationView, pointed: boolean, pal: Palette): void {
    const ctx = this.ctx, { parts: P, lamp: L } = v;
    rr(ctx, P.lamp.x, P.lamp.y, P.lamp.w, P.lamp.h, 0.12); ctx.fillStyle = '#0d0d10'; ctx.fill(); ctx.lineWidth = 0.03; ctx.strokeStyle = pointed ? pal.text : pal.edge; ctx.stroke();
    P.lights.forEach((l, i) => {
      /* a lamp is a light on a dark housing: on a light theme its colours are the bright ones, not the theme's text colours */
      const on = (i === 0 && L === 'off') || (i === 1 && L === 'call') || (i === 2 && L === 'on'), col = pal.light ? ['#ef4444', HAZARD, '#22c55e'][i]! : i === 0 ? pal.danger : i === 1 ? pal.warn : pal.ok;
      if (on) { ctx.globalAlpha = 0.28 * (i === 1 ? 0.6 + 0.4 * Math.sin(this.clock * 4) ** 2 : 1); ctx.beginPath(); ctx.arc(l.x, l.y, l.r * 2.3, 0, 6.3); ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1; }
      ctx.beginPath(); ctx.arc(l.x, l.y, l.r, 0, 6.3); ctx.fillStyle = on ? col : '#2a2a2f'; ctx.fill();
    });
  }

  /** What a station's body is filled with: a plate lit from above; a terminal's dark glass for a script. */
  protected bodyFill(kind: RunKind | null, y: number, h: number, pal: Palette): string | CanvasGradient {
    if (kind === 'script') return mix(pal.body, '#000000', pal.light ? 0.1 : 0.55);
    const g = this.ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, mix(pal.body, '#ffffff', 0.09)); g.addColorStop(1, pal.body);
    return g;
  }
  /** A station's edge: in its kind's hue, thicker and dashed for a gate. */
  protected bodyEdge(gate: boolean, tint: string, pal: Palette): { color: string; width: number } {
    return { color: tint, width: gate ? 0.12 : pal.light ? 0.07 : 0.055 };
  }

  /** The outline of a machine's body, as a path: each kind that runs something has its own (see `machineArt.ts`). */
  protected trace(m: StationSpec): void {
    const ctx = this.ctx, b = bodyOf(m), x = b.x + 0.07, y = b.y + 0.07, w = b.w - 0.14, h = b.h - 0.14;
    if (m.exec !== 'skill') { rr(ctx, x, y, w, h, m.exec === 'agent' || m.exec === 'jev' ? SHOULDER : m.exec === 'script' ? 0.07 : ROUND); return; }
    const c = Math.min(CUT, w / 4, h / 4);
    ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c); ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h - c); ctx.lineTo(x, y + c); ctx.closePath();
  }

  /** What stands behind the body: an agent's antenna, the two plates behind a panel's front one. */
  private behind(m: StationSpec, kind: RunKind, tint: string, pal: Palette): void {
    const ctx = this.ctx, b = bodyOf(m);
    if (kind === 'agent') {
      const ax = b.x + 0.92;
      ctx.strokeStyle = tint; ctx.lineWidth = 0.055; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(ax, b.y + 0.1); ctx.lineTo(ax, b.y - 0.1); ctx.stroke(); ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.arc(ax, b.y - 0.13, 0.08, 0, 6.3); ctx.fillStyle = tint; ctx.fill();
    } else if (kind === 'split') {
      /* three chutes on its right side: one ticket goes in, several come out */
      const n = 3, ch = Math.min(0.5, (b.h - 0.9) / n - 0.12);
      for (let i = 0; i < n; i++) {
        const cy = b.y + b.h * ((i + 1) / (n + 1));
        rr(ctx, b.x + b.w - 0.16, cy - ch / 2, 0.3, ch, 0.07); ctx.fillStyle = pal.body; ctx.fill(); ctx.lineWidth = 0.05; ctx.strokeStyle = veil(tint, 0.75); ctx.stroke();
      }
    } else if (kind === 'panel') {
      for (const [k, a] of [[1, 0.35], [0.5, 0.6]] as const) {
        rr(ctx, b.x + 0.07 + STACK * k, b.y + 0.07 - STACK * k, b.w - 0.14, b.h - 0.14, ROUND);
        ctx.fillStyle = pal.body; ctx.fill(); ctx.lineWidth = 0.055; ctx.strokeStyle = veil(tint, a); ctx.stroke();
      }
    }
  }

  /** A machine's icon, as strokes, in a square of that side. */
  /** How far under a ticket's middle its number is written, in tiles. */
  protected numberDy(B: number): number { return B * 0.52; }

  /** A ticket at work, its own way: true when drawn (otherwise an arc turns round it). */
  protected runMark(_px: number, _py: number, _B: number, _seed: number): boolean { return false; }

  private glyph(exec: string, x: number, y: number, side: number, color: string, lw: number): void {
    if (typeof Path2D === 'undefined') return;
    const ctx = this.ctx, k = side / 24;
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const icon = iconPath(exec);
    if (icon) ctx.stroke(icon);
    ctx.restore();
  }

  /**
   * A free place says what will work there, faintly: a robot's head (agent), a tool in its holder (skill), three
   * seats (panel), a prompt (script), a question (Jev). A ticket that comes in covers it.
   */
  protected idle(kind: RunKind, cx: number, cy: number, size: number, c: Rect, tint: string): void {
    const ctx = this.ctx, s = Math.min(size, 0.7);
    if (kind === 'agent') this.glyph('agent', cx - s / 2, cy - s / 2, s, veil(tint, 0.3), 1.6);
    else if (kind === 'skill') {
      ctx.setLineDash([0.09, 0.09]); ctx.lineWidth = 0.04; ctx.strokeStyle = veil(tint, 0.3); ctx.beginPath(); ctx.arc(cx, cy, s * 0.46, 0, 6.3); ctx.stroke(); ctx.setLineDash([]);
      this.glyph('skill', cx - s * 0.3, cy - s * 0.3, s * 0.6, veil(tint, 0.4), 1.8);
    } else if (kind === 'split') this.glyph('split', cx - s / 2, cy - s / 2, s, veil(tint, 0.35), 1.6);
    else if (kind === 'panel') {
      for (const [dx, dy] of [[-0.36, -0.2], [0.36, -0.2], [0, 0.32]] as const) { ctx.beginPath(); ctx.arc(cx + dx * s, cy + dy * s, s * 0.21, 0, 6.3); ctx.fillStyle = veil(tint, 0.2); ctx.fill(); ctx.lineWidth = 0.03; ctx.strokeStyle = veil(tint, 0.5); ctx.stroke(); }
    } else if (kind === 'jev') this.glyph('jev', cx - s / 2, cy - s / 2, s, veil(tint, 0.3), 1.6);
    else {
      const sx = c.x + 0.12, sy = c.y + 0.34, sw = c.w - 0.24, sh = c.h - 0.46;
      if (sh < 0.3) return;
      rr(ctx, sx, sy, sw, sh, 0.05); ctx.fillStyle = this.pal?.light ? 'rgba(0,0,0,0.1)' : 'rgba(0,0,0,0.45)'; ctx.fill();
      this.label('$', sx + 0.1, sy + 0.2, 0.2, veil(tint, 0.8), { mono: true, weight: 700 });
      ctx.fillStyle = veil(tint, 0.7); ctx.fillRect(sx + 0.3, sy + 0.1, 0.07, 0.2);
      if (sh > 0.5) { ctx.fillStyle = veil(tint, 0.3); ctx.fillRect(sx + 0.1, sy + sh - 0.16, sw * 0.55, 0.05); }
    }
  }

  protected statusStation(v: StatusView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, { m, big } = v, { x, y, w, h } = m, gate = false, nat = true;
    const state = v.busy ? pal.ok : pal.text3;
    rr(ctx, x + 0.07, y + 0.07, w - 0.14, h - 0.14, 0.28); ctx.fillStyle = pal.body; ctx.fill();
    ctx.lineWidth = gate ? 0.12 : 0.06; ctx.strokeStyle = gate ? pal.warn : nat ? pal.ok : pal.edge;
    if (gate) ctx.setLineDash([0.3, 0.2]);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = state; rr(ctx, x + 0.42, y + 0.2, w - 0.84, 0.08, 0.04); ctx.fill();
    this.label(m.name || (gate ? 'Gate' : 'Station'), x + w / 2, y + (big ? 0.62 : 0.54), big ? 0.32 : 0.26, pal.text, { align: 'center', weight: 600, min: 8, max: 14, fit: w - 0.25, name: { m, edge: pal.ok } });
    for (const c of v.slots) {
      rr(ctx, c.x, c.y, c.size, c.size, 0.08); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
      if (c.t) this.ticket(c.t, st);
    }
    if (v.more > 0) this.label(`+${v.more}`, v.moreAt.x, v.moreAt.y, 0.24, pal.text2, { mono: true, align: 'right' });
    /* what no arm takes stays here, in red; the rest is at the quay of its arm */
    const o = v.outBox;
    if (o) { rr(ctx, o.x, o.y, o.w, o.h, 0.1); ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fill(); ctx.strokeStyle = pal.danger; ctx.lineWidth = 0.04; ctx.stroke(); }
    for (const p of v.out) this.ticket(p, st);
    this.quays(v.quays, st, pal, false);
    if (v.full) this.label('full', x + w / 2, y + h + 0.26, 0.26, '#fdba74', { align: 'center', plate: 'rgba(9,9,11,0.84)', min: 9, max: 12 });
  }

  /**
   * The Inbound is paint on the floor (any other zone shows its rules: `ruledZone`): a faint fill, a dashed line round it, three corners. Everything it says is
   * stencilled: its name, a padlock (shut, nothing leaves without you; open with chevrons, it lets tickets out by
   * itself), how many tickets it holds as a large figure on the ground, and, where it stops releasing above a number
   * of tickets in work, that number as a line that fills.
   */
  protected zone(v: ZoneView, S: Scene, st: ViewState, pal: Palette): void {
    if (!v.m.inbound) { if (v.look) this.ruledZone(v, v.look, st, pal); return; }
    const ctx = this.ctx, { m, stock } = v, { x, y, w, h } = m, auto = m.release === 'auto', c = pal.accent;
    ctx.fillStyle = c; ctx.globalAlpha = pal.light ? 0.1 : 0.055; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
    const chute = parachuteAt(m);
    this.parachuteMark(chute, c, pal);
    ctx.strokeStyle = c; ctx.globalAlpha = pal.light ? 0.8 : 0.45; ctx.lineWidth = 0.045; ctx.setLineDash([0.2, 0.16]); ctx.strokeRect(x + 0.035, y + 0.035, w - 0.07, h - 0.07); ctx.setLineDash([]);
    /* three corners: the fourth is the padlock's */
    ctx.globalAlpha = 1; ctx.lineWidth = 0.11; ctx.lineCap = 'square'; ctx.beginPath();
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) { ctx.moveTo(cx + sx * 0.4, cy + sy * 0.055); ctx.lineTo(cx + sx * 0.055, cy + sy * 0.055); ctx.lineTo(cx + sx * 0.055, cy + sy * 0.4); }
    ctx.stroke(); ctx.lineCap = 'butt';
    this.label((m.name || 'Zone').toUpperCase(), x + 0.26, y + 0.42, 0.26, c, { mono: true, weight: 700, min: 9, max: 15, fit: w - (auto ? 1.25 : 0.95), name: { m, edge: c } });
    const lock = lockAnchor(m), col = auto ? pal.ok : m.release === 'batch' ? pal.warn : pal.danger;
    if (st.edit && st.hoverLock === m.id) {
      /* build mode, the pointer on it: the shackle going to and fro towards what a click makes of it, in its colour */
      const t = (1 - Math.cos(this.clock * 5)) / 2, to = auto ? pal.danger : pal.ok;
      this.padlock(lock.x, lock.y, auto ? 1 - t : t, mix(col, to, t * 0.85), auto);
    } else this.padlock(lock.x, lock.y, auto ? 1 : 0, col, auto);
    /* the stock, on the ground: tickets stand on it */
    if (w >= 2 && h >= 2) {
      /* a ghost at zero, the zone's colour as soon as something is in it; a change counts from the old figure to the new one and swells once (none of it for less motion) */
      const t = stillMotion() ? undefined : v.tally, n = t ? Math.round(t.from + (stock - t.from) * (1 - (1 - t.k) ** 3)) : stock;
      const swell = t?.pulse != null ? Math.sin(Math.PI * t.pulse) : 0;
      this.stencil(String(n).padStart(2, '0'), x + 0.2, y + h - 0.56, 0.9, c, zoneCountAlpha(n, pal.light), { mono: true, weight: 700, ...(swell > 0 ? { scale: 1 + 0.15 * swell } : {}) });
    }
    if (v.lot) {
      /* a zone that lets out by lots: how full the next one is, or where the open one stands */
      const g = v.lot, cc = g.tone === 'bad' ? pal.danger : g.tone === 'run' ? pal.ok : pal.warn, x0 = x + 0.24, x1 = x + w - 0.24, ly = y + h - 0.17;
      ctx.lineCap = 'round'; ctx.lineWidth = 0.09;
      ctx.strokeStyle = c; ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.moveTo(x0, ly); ctx.lineTo(x1, ly); ctx.stroke(); ctx.globalAlpha = 1;
      if (g.k > 0) { ctx.strokeStyle = cc; ctx.beginPath(); ctx.moveTo(x0, ly); ctx.lineTo(x0 + (x1 - x0) * g.k, ly); ctx.stroke(); }
      ctx.lineCap = 'butt';
      if (w >= 3) this.label(g.text, x1 + 0.04, y + h - 0.42, 0.19, cc, { mono: true, weight: 700, align: 'right', min: 8, max: 11, fit: w - 1.5 });
    }
    this.landings(v, chute, c, st, pal);
    if (v.more > 0) this.label(`+${v.more}`, x + w - 0.28, y + 0.95, 0.26, pal.text2, { align: 'right', mono: true, plate: 'rgba(9,9,11,0.84)' });
    this.quays(v.quays, st, pal, true);
  }

  /**
   * Any zone but the Inbound (the canvas "La zone, repensée", piste A, drawn at 40 px a tile; the numbers below are its
   * pixels): neutral paint, its rules stencilled. Its name; in its top right corner, always in the same places, its
   * agent, needs you and how it lets tickets out (pale when not set); a second line, the status it sets and the rule
   * of its lot; its stock; at the bottom its count, its next departure and its week. What a size keeps: `zoneLook.ts`.
   */
  private ruledZone(v: ZoneView, look: ZoneLook, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, { m, stock } = v, { x, y, w, h } = m, P = PX, ink = pal.text3, still = stillMotion(), band = zoneBand(w, h, look);
    const auto = m.release === 'auto', batch = m.release === 'batch', status = m.status || '';
    /* the paint: a faint fill, a dashed line round it, four corners */
    ctx.fillStyle = ink; ctx.globalAlpha = pal.light ? 0.06 : 0.05; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = ink; ctx.globalAlpha = pal.light ? 0.7 : 0.5; ctx.lineWidth = 1.8 * P; ctx.setLineDash([8 * P, 6.4 * P]); ctx.strokeRect(x + 1.4 * P, y + 1.4 * P, w - 2.8 * P, h - 2.8 * P); ctx.setLineDash([]);
    ctx.globalAlpha = 1; ctx.lineWidth = 4.4 * P; ctx.lineCap = 'square'; ctx.beginPath();
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1], [x + w, y, -1, 1]] as const) { ctx.moveTo(cx + sx * 16 * P, cy + sy * 2.2 * P); ctx.lineTo(cx + sx * 2.2 * P, cy + sy * 2.2 * P); ctx.lineTo(cx + sx * 2.2 * P, cy + sy * 16 * P); }
    ctx.stroke(); ctx.lineCap = 'butt';
    /* the top right corner: how it lets tickets out; before it, needs you and its agent */
    const lock = lockAnchor(m), ty = y + 8 * P, mx = lock.x;
    if (batch) this.cornerMark(lotPath(), mx, ty + P, pal.amber, 1, 'stroke', 1.6);
    else if (st.edit && st.hoverLock === m.id) {
      /* build mode, the pointer on it: the shackle going to and fro towards what a click makes of it, in its colour */
      const t = (1 - Math.cos(this.clock * 5)) / 2, col = auto ? pal.ok : pal.danger, to = auto ? pal.danger : pal.ok;
      this.padlock(lock.x, lock.y, auto ? 1 - t : t, mix(col, to, t * 0.85), auto);
    } else this.padlock(lock.x, lock.y, auto ? 1 : 0, auto ? pal.ok : pal.danger, auto);
    let left = mx;
    if (look.marks.needs) this.cornerMark(bellPath(), mx - 19 * P, ty, m.needsYou ? pal.amber : pal.text3, m.needsYou ? 1 : 0.2, 'fill');
    if (look.marks.agent) {
      /* on once it can run; an agent that lacks something (a persona, a prompt, a time zone…) picks nothing: in the danger tone, as a failed run */
      const gap = !!v.agentGap, on = !!m.onRelease?.persona && !gap, rx = mx - 37 * P, ry = ty + P, col = gap ? pal.danger : on ? (pal.light ? ROBOT.light : ROBOT.dark) : pal.text3;
      /* at work: it swings to and fro about its middle */
      const turn = on && v.agentRuns && !still ? (12 * Math.PI / 180) * Math.sin((this.clock * 2 * Math.PI) / AGITATE_S) : 0;
      ctx.save(); ctx.globalAlpha = on || gap ? 1 : 0.2; ctx.translate(rx + 6 * P, ry + 7 * P); ctx.rotate(turn); ctx.scale(P, P); ctx.translate(-6, -7);
      ctx.fillStyle = col; ctx.fill(robotHeadPath()); ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(6, 3); ctx.lineTo(6, 0); ctx.stroke();
      ctx.fillStyle = pal.body; ctx.fill(robotEyesPath());
      ctx.restore();
      left = rx;
    }
    /* the name; on a zone too low for a second line, the status it sets as a dot before it */
    const paint = ZONE_PAINT[status] ?? ink;
    if (look.statusDot) { ctx.beginPath(); ctx.arc(x + 13 * P, y + 17.5 * P, 3.4 * P, 0, Math.PI * 2); ctx.fillStyle = paint; ctx.fill(); }
    const nx = x + (look.statusDot ? 20 : 10) * P;
    this.label((m.name || 'Zone').toUpperCase(), nx, y + 0.42, 0.26, pal.text, { mono: true, weight: 700, min: 9, max: 15, fit: Math.max(0.3, left - nx - 6 * P), name: { m, edge: ink } });
    /* the second line: the status it sets on the left, the rule of its lot on the right; its words only where they read (`zoneWords`) */
    const l2 = y + 35.5 * P, word = { mono: true, weight: 700 } as const, words = zoneWords(this.cam.z), said = this.zoneSaid(v);
    if (!words) { if (look.line2 && status) { ctx.beginPath(); ctx.arc(x + 14 * P, l2, 3.4 * P, 0, Math.PI * 2); ctx.fillStyle = paint; ctx.fill(); } }
    else if (look.line2 === 'full' && status) {
      rr(ctx, x + 9 * P, y + 28 * P, (36 + status.length * 6.2) * P, 15 * P, 7.5 * P); ctx.fillStyle = veil(pal.text, pal.light ? 0.05 : 0.07); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 18 * P, l2, 3.4 * P, 0, Math.PI * 2); ctx.fillStyle = paint; ctx.fill();
      this.stencil(`SET ${status.toUpperCase()}`, x + 25 * P, l2, 8.5 * P, pal.text, 1, word);
    } else if (look.line2 === 'compact' && status) {
      ctx.beginPath(); ctx.arc(x + 14 * P, l2, 3.4 * P, 0, Math.PI * 2); ctx.fillStyle = paint; ctx.fill();
      this.stencil(status.toUpperCase(), x + 21 * P, l2, 8 * P, pal.text, 1, word);
    } else if (look.line2) this.stencil(look.line2 === 'full' ? 'STATUS UNCHANGED' : 'UNCHANGED', x + 10 * P, l2, 8 * P, pal.text3, 1, word);
    if (words && said.rule) {
      const r = said.rule, rx = x + w - 10 * P;
      this.stencil(r.head, rx, l2, (look.rule === 'short' ? 8 : 8.5) * P, pal.amber, 1, { ...word, align: 'right' });
      if (r.slots) this.stencil(r.slots, rx, y + 47 * P, 7.5 * P, pal.text2, 1, { ...word, align: 'right', fit: w - 20 * P });
    }
    /* a lot forming: a dashed frame round its tickets, marching; one that failed, in red and still */
    const lot = v.lotView?.lot, framed = lot && (lot.status === 'failed' || ((lot.status === 'open' || lot.status === 'running') && !still));
    if (framed && v.held.length) {
      /* the lot's tickets shown: those folded into `+N` are outside the frame */
      const ids = new Set(lot.ticketIds), mine = v.held.filter((p) => ids.has(p.t.ticketId)), of = mine.length ? mine : v.held, half = 0.25;
      const x0 = Math.min(...of.map((p) => p.x)) - half, y0 = Math.min(...of.map((p) => p.y)) - half, x1 = Math.max(...of.map((p) => p.x)) + half, y1 = Math.max(...of.map((p) => p.y)) + half;
      rr(ctx, x0, y0, x1 - x0, y1 - y0, 6 * P); ctx.strokeStyle = lot.status === 'failed' ? pal.danger : pal.amber; ctx.lineWidth = 1.6 * P; ctx.setLineDash([4 * P, 3 * P]);
      if (lot.status !== 'failed') ctx.lineDashOffset = -this.clock * 0.25;
      ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    }
    /* the count, on the ground: tickets stand on it; a change counts from the old figure to the new one and swells once */
    const t = still ? undefined : v.tally, n = t ? Math.round(t.from + (stock - t.from) * (1 - (1 - t.k) ** 3)) : stock, swell = t?.pulse != null ? Math.sin(Math.PI * t.pulse) : 0;
    const figure = String(n).padStart(2, '0'), base = y + band.base, countEnd = x + 9 * P + figure.length * band.count * MONO_EM;
    if (w >= 2 && h >= 2) this.stencil(figure, x + 9 * P, base - band.count * 0.35, band.count, ink, zoneCountAlpha(n, pal.light), { ...word, ...(swell > 0 ? { scale: 1 + 0.15 * swell } : {}) });
    /* its week: open (green) or closed (red), the cursor on the hour now; or a dot by the count */
    const open = said.hours?.open ?? true, stateCol = open ? pal.ok : pal.danger;
    if (band.grid && m.hours) {
      const g = band.grid, gx = x + g.x, gy = y + g.y, u = g.w / 24;
      for (let d = 0; d < 7; d++) {
        const yy = gy + d * (g.row + g.gap), row = m.hours[d] ?? '';
        ctx.fillStyle = pal.danger; ctx.globalAlpha = 0.38; rr(ctx, gx, yy, g.w, g.row, P); ctx.fill();
        ctx.fillStyle = pal.ok; ctx.globalAlpha = 0.85;
        for (let a = 0; a < 24; a++) {
          if (row[a] !== '1') continue;
          let b = a; while (b < 24 && row[b] === '1') b++;
          rr(ctx, gx + a * u, yy, (b - a) * u, g.row, P); ctx.fill(); a = b;
        }
      }
      ctx.globalAlpha = 1;
      if (v.nowCell) {
        const cx = gx + v.nowCell.hour * u, cy = gy + v.nowCell.day * (g.row + g.gap);
        ctx.strokeStyle = pal.text; ctx.lineWidth = 1.6 * P; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx, cy - 2.2 * P); ctx.lineTo(cx, cy + g.row + 2.2 * P); ctx.stroke(); ctx.lineCap = 'butt';
      }
      if (!words) { /* nothing written */ } else if (look.weekCaption) this.stencil(said.hours?.caption ?? '', x + w - 10 * P, gy - 7.5 * P, 7 * P, stateCol, 1, { ...word, align: 'right' });
      else if (look.weekWord) this.stencil(open ? 'OPEN' : 'CLOSED', x + w - 10 * P, gy - 6.5 * P, 7 * P, stateCol, 1, { ...word, align: 'right' });
    } else if (look.week === 'dot') {
      ctx.beginPath(); ctx.arc(countEnd + 8 * P, base - 5 * P, 4 * P, 0, Math.PI * 2); ctx.fillStyle = stateCol; ctx.fill();
      if (w >= 3 && words) this.stencil(open ? 'OPEN' : 'CLOSED', countEnd + 15 * P, base - 4 * P, 7 * P, stateCol, 1, word);
    }
    /* a lot on slots: when it next leaves, between the count and the week, where it fits */
    if (words && said.departure && look.departure && countEnd + (8 + 14 * 7 * MONO_EM + 6) * P <= (band.grid ? x + band.grid.x : x + w)) {
      const d = said.departure, dx = countEnd + 8 * P;
      this.stencil(d.cap, dx, base - 13.5 * P, 7 * P, pal.text2, 1, word);
      this.stencil(d.value, dx, base - 3.2 * P, 9 * P, d.tone === 'skipped' ? pal.danger : d.tone === 'left' ? pal.ok : pal.amber, 1, word);
    }
    for (const p of v.held) this.ticket(p, st);
    if (v.more > 0 && v.moreAt) this.label(`+${v.more}`, v.moreAt.x, v.moreAt.y, 9 * P, pal.text2, { align: 'center', mono: true, weight: 700, min: 7 });
    this.quays(v.quays, st, pal, true);
  }

  /** A glyph of a zone's corner, in the canvas's pixels from its top left, filled or stroked. */
  private cornerMark(path: Path2D, x: number, y: number, col: string, alpha: number, how: 'fill' | 'stroke', width = 1): void {
    const ctx = this.ctx;
    ctx.save(); ctx.translate(x, y); ctx.scale(PX, PX); ctx.globalAlpha = alpha;
    if (how === 'fill') { ctx.fillStyle = col; ctx.fill(path); } else { ctx.strokeStyle = col; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path); }
    ctx.restore();
  }

  /** What each zone says in words, worked out once a second, or when its spec, hours or lot change (`zoneLook.ts`). */
  private said = new Map<string, { sec: number; m: ZoneSpec; hours: ZoneView['hoursView']; lot: ZoneView['lotView']; out: ZoneSaid }>();
  private zoneSaid(v: ZoneView): ZoneSaid {
    const now = Date.now(), sec = Math.floor(now / 1000), memo = this.said.get(v.m.id);
    if (memo && memo.sec === sec && memo.m === v.m && memo.hours === v.hoursView && memo.lot === v.lotView) return memo.out;
    const m = v.m, look = v.look, out: ZoneSaid = {
      rule: look?.rule ? ruleText(m.batch ?? {}, look.rule === 'short') : null,
      hours: m.hours?.length ? zoneHours(m, v.hoursView, now) : null,
      departure: look?.departure ? departureText(v.lotView, m.timezone, now) : null,
    };
    this.said.set(m.id, { sec, m, hours: v.hoursView, lot: v.lotView, out });
    return out;
  }

  /**
   * The Inbound's parachute, faint on its ground as an exit bears its mark: a scalloped canopy, its lines, and the
   * crate under it where tickets land. Drawn in the canvas's pixels (its zone of 4 tiles is 160 of them), about the
   * crate's middle.
   */
  private parachuteMark(at: Chute, c: string, pal: Palette): void {
    const ctx = this.ctx;
    ctx.save(); ctx.translate(at.cx, at.cy); ctx.scale(at.q, at.q);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = veil(c, pal.light ? 0.24 : 0.3); ctx.fillStyle = veil(c, pal.light ? 0.07 : 0.09);
    ctx.lineWidth = 4; ctx.fill(canopyPath()); ctx.stroke(canopyPath());
    ctx.lineWidth = 2.2; ctx.stroke(linesPath());
    ctx.lineWidth = 4; rr(ctx, -9, 24.5, 18, 16, 4); ctx.stroke();
    ctx.restore();
  }

  private inbounds = new Map<string, InboundMemo>();
  /**
   * What the Inbound holds; a ticket that has just landed there comes down from above it under a small canopy of its
   * own, swaying, onto the crate; the canopy folds and the ticket goes to its place (none of it for less motion).
   */
  private landings(v: ZoneView, at: Chute, c: string, st: ViewState, pal: Palette): void {
    const now = Date.now(), memo = inboundDrops(this.inbounds.get(v.m.id), v.ids ?? v.held.map((p) => p.t.ticketId), now);
    this.inbounds.set(v.m.id, memo);
    const still = stillMotion(), land = { x: at.cx, y: at.cy + 32.5 * at.q }, from = { x: at.cx, y: v.m.y - 0.8 };
    for (const p of v.held) {
      const came = memo.drops.get(p.t.ticketId), pose = came === undefined || still || p.dragging ? null : dropPose(now - came, from, land, p, 6 * at.q);
      if (!pose) { this.ticket(p, st); continue; }
      void this.clock;
      if (pose.canopy > 0) {
        /* the canopy over the ticket, in the canvas's pixels of a ticket of 16 */
        const ctx = this.ctx, u = p.s / 16, k = pose.canopy;
        ctx.save(); ctx.translate(pose.x, pose.y + 10 * u * (1 - k)); ctx.rotate(pose.tilt); ctx.scale(u * (0.4 + 0.6 * k), u * (0.2 + 0.8 * k));
        ctx.globalAlpha = k; ctx.fillStyle = pal.light ? c : mix(c, '#ffffff', 0.25); ctx.strokeStyle = ctx.fillStyle;
        ctx.fill(chutePath()); ctx.lineWidth = 1.4; ctx.stroke(chuteLinesPath());
        ctx.restore();
      }
      this.ticket({ ...p, x: pose.x, y: pose.y }, st);
    }
    if (memo.drops.size && !still) void this.clock;
  }

  /**
   * A dock of 3 by 2 (picked on `docs/factory/intake.html`, I1). A desk, where tickets are born: green, a badge with a
   * plus, "NEW TICKET" over its name. An intake, where items of a source come in: in its source's colour, the source's
   * mark in relief on its badge, "INTAKE" over its name, HELD (what waits for its conversation to be quiet, drawn faded
   * in the dock) and DROPPED (what its rules left out over 24 h). What is let out waits at the quays of its arms.
   */
  protected dock(v: DockView, st: ViewState, pal: Palette): void {
    if (v.hook) { this.webhookDock(v, v.hook, st, pal); return; }
    if (v.gh) { this.githubDock(v, v.gh.view, st, pal); return; }
    if (v.m.kind === 'scheduler') { this.schedulerDock(v, st, pal); return; }
    if (v.m.kind === 'desk') { this.deskDock(v, st, pal); return; }
    const ctx = this.ctx, { m } = v, { x, y, w, h } = m, z = this.cam.z, intake = m.kind === 'intake';
    const col = m.kind === 'intake' ? SOURCE_COLORS[m.source] : m.kind === 'webhook' ? WEBHOOK_COLOR : DESK_COLOR;
    rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.22); ctx.fillStyle = pal.body; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 0.05; ctx.stroke();
    const b = 0.6, bx = x + 0.24, by = y + 0.24;
    if (m.kind === 'intake') {
      rr(ctx, bx, by, b, b, 0.14); ctx.fillStyle = mix(col, pal.body, 0.82); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.03; ctx.stroke();
      /* the source's mark, as an item of it is drawn in this skin */
      this.token('solid', sourceType(m.source), col, bx + b / 2, by + b / 2, b * 0.78, 1);
    } else {
      /* a green square with a plus: a ticket that is about to be */
      rr(ctx, bx, by, b, b, 0.14); ctx.fillStyle = col; ctx.fill();
      ctx.strokeStyle = 'rgba(9,9,11,0.9)'; ctx.lineWidth = 0.07; ctx.lineCap = 'round'; ctx.beginPath();
      ctx.moveTo(bx + b / 2, by + 0.15); ctx.lineTo(bx + b / 2, by + b - 0.15); ctx.moveTo(bx + 0.15, by + b / 2); ctx.lineTo(bx + b - 0.15, by + b / 2); ctx.stroke(); ctx.lineCap = 'butt';
    }
    if (z >= 7) this.label(intake ? 'INTAKE' : 'NEW TICKET', bx + b + 0.16, by + 0.12, 0.17, col, { mono: true, weight: 700, min: 7, max: 10, fit: w - b - 0.6 });
    this.label(m.name || (m.kind === 'intake' ? SOURCE_LABEL[m.source] : 'Desk'), bx + b + 0.16, by + 0.42, 0.28, pal.text, { weight: 650, min: 9, max: 15, fit: w - b - 0.6, name: { m, edge: col } });
    if (intake && z >= 10) {
      this.label(`HELD ${v.waiting}`, x + 0.26, y + h - 0.48, 0.16, v.waiting ? pal.warn : pal.text3, { mono: true, weight: 700, min: 7, max: 10 });
      if (v.pullFailed === null) this.label(`DROPPED ${v.dropped}`, x + 0.26, y + h - 0.26, 0.16, pal.text3, { mono: true, weight: 700, min: 7, max: 10 });
      else if (v.pullFailed) this.label('PULL FAILED', x + 0.26, y + h - 0.26, 0.16, pal.danger, { mono: true, weight: 700, min: 7, max: 10 });
      /* on a line of its own, under the badge: the counters and what the dock holds share the bottom */
      if (z >= 14 && v.noArm) this.label('no arm takes from it', x + 0.26, y + 1.04, 0.14, pal.danger, { mono: true });
    } else if (!intake && z >= 14) {
      if (v.noArm) this.label('no arm takes from it', x + w / 2, y + h - 0.28, 0.16, pal.danger, { mono: true, align: 'center', fit: w - 0.3 });
      else this.label(st.edit ? 'double-click: settings' : 'double-click: the form', x + 0.24, y + h - 0.28, 0.16, pal.text3, { mono: true, fit: w - 0.4 });
    }
    for (const p of v.held) this.ticket(p, st);
    if (v.more > 0) this.label(`+${v.more}`, x + w - 0.16, y + h - 0.6, 0.2, pal.text2, { align: 'right', mono: true, plate: 'rgba(9,9,11,0.84)' });
    this.quays(v.quays, st, pal, false);
  }

  /** What each desk held at the last frame, and the last ticket born on it (see `deskDock.ts`). */
  private desks = new Map<string, DeskMemo>();
  /**
   * A desk, drawn as one (the canvas "Desk — propositions visuelles par état", piste C, a box of 3 by 3 drawn at
   * 64 px a tile; the coordinates below are its pixels). A body tinted green, a badge with a laptop, the word DESK
   * over its name. In it a small flat office: a green chair from behind, a desk with its drawers, a mug, a plant, and
   * a laptop whose screen shows the desk's form (its board, type and priority, a dash where it sets none). What
   * waits for the arm is piled on the desk, counted; a ticket born here is checked on the screen and flies out of it
   * towards the arm. Under it, one line: what to do, what it holds, or that no arm takes from it.
   */
  private deskDock(v: DockView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, m = v.m as DeskSpec, { x, y, w, h } = m, lit = pal.light, now = Date.now();
    const C = lit
      ? { g: '#16a34a', ink: '#15803d', soft: 'rgba(34,197,94,0.12)', body: mix(pal.floor, '#22c55e', 0.05), edge: '#a7e3bb', deskTop: '#a8a29e', deskLeg: '#78716c', bezel: '#27272a', screen: '#ffffff', mug: '#c96442', chair: '#52525b', chairLine: 'rgba(0,0,0,0.15)', pot: '#78716c', floor: 'rgba(0,0,0,0.08)', paper: '#ffffff', paperLine: '#d4d4d8', label: '#6b6b70', paperInk: '#18181b' }
      : { g: DESK_COLOR, ink: '#86efac', soft: 'rgba(74,222,128,0.16)', body: mix(pal.body, DESK_COLOR, 0.06), edge: veil(DESK_COLOR, 0.5), deskTop: '#78716c', deskLeg: '#57534e', bezel: '#0b0b0d', screen: '#f4f4f0', mug: '#e8a083', chair: '#52525b', chairLine: 'rgba(0,0,0,0.18)', pot: '#a1a1aa', floor: 'rgba(255,255,255,0.08)', paper: '#f4f4f0', paperLine: '#c9c9c2', label: '#6b6b70', paperInk: '#18181b' };
    const all = v.tickets ?? [], memo = deskBirth(this.desks.get(m.id), all.map((t) => t.ticketId), now);
    this.desks.set(m.id, memo);
    const age = memo.born ? now - memo.born.at : Infinity, born = age < BORN_MS, still = stillMotion();
    if (born) void this.clock;
    const bornT = born ? all.find((t) => t.ticketId === memo.born!.id) : undefined;
    const waiting = v.held.length + v.more, noArm = v.noArm, red = pal.danger;
    /* the mock-up's pixels, in tiles: its box of 192 is the desk's 3 tiles */
    const k = Math.min(w, h) / 3 / 64, X = (px: number) => x + px * k, Y = (py: number) => y + py * k;
    /* the body and its head */
    rr(ctx, x + 0.02, y + 0.02, w - 0.04, h - 0.04, 16 * k); ctx.fillStyle = C.body; ctx.fill();
    ctx.strokeStyle = noArm ? red : born ? C.g : C.edge; ctx.lineWidth = 2 * k; ctx.stroke();
    rr(ctx, X(12), Y(12), 36 * k, 36 * k, 9 * k); ctx.fillStyle = C.soft; ctx.fill(); ctx.strokeStyle = noArm ? red : born ? C.g : C.edge; ctx.lineWidth = 1.5 * k; ctx.stroke();
    ctx.save(); ctx.translate(X(19), Y(19)); ctx.scale((22 * k) / 24, (22 * k) / 24);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(new Path2D('M5 6h14v10H5z M2.5 19h19')); ctx.restore();
    this.label('DESK', X(58), Y(17), 9 * k, C.ink, { mono: true, weight: 700, spacing: 0.04, min: 7, max: 10 });
    this.label(m.name || 'Desk', X(58), Y(33), 14 * k, pal.text, { weight: 650, min: 9, max: 15, fit: 120 * k, name: { m, edge: C.g } });
    /* the office, in the mock-up's units (a scene of 170 by 108 at 10, 54) */
    const S = (u: number) => X(10 + u), T = (u: number) => Y(54 + u);
    ctx.save(); ctx.translate(S(0), T(0)); ctx.scale(k, k);
    const box = (bx: number, by: number, bw: number, bh: number, r: number, fill: string) => { rr(ctx, bx, by, bw, bh, r); ctx.fillStyle = fill; ctx.fill(); };
    box(0, 103, 170, 2, 1, C.floor);
    box(20, 62, 148, 6, 2, C.deskTop); ctx.fillStyle = C.deskLeg; ctx.fillRect(27, 68, 5, 35); box(128, 68, 34, 24, 2, C.deskLeg); box(140, 78, 10, 2, 1, C.deskTop); ctx.fillStyle = C.deskLeg; ctx.fillRect(157, 92, 5, 11);
    box(151, 51, 11, 11, 2, C.pot); ctx.fillStyle = C.g; ctx.fill(new Path2D('M156 51 C153 43 147 41 145 36 C151 37 155 42 156 47 C157 40 161 35 166 34 C164 40 160 44 157 51 Z'));
    box(54, 18, 66, 42, 3, C.bezel); box(57, 21, 60, 35, 1.5, C.screen); ctx.fillStyle = C.g; ctx.fillRect(57, 21, 60, 5);
    const form = deskForm(m.defaults, st.boardName);
    if (born) {
      ctx.beginPath(); ctx.arc(87, 37, 6, 0, Math.PI * 2); ctx.fillStyle = C.g; ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(84, 37); ctx.lineTo(86, 39); ctx.lineTo(90, 35); ctx.stroke();
    } else {
      ctx.strokeStyle = C.paperLine; ctx.lineWidth = 0.6;
      form.forEach((l, i) => { ctx.setLineDash(l.set ? [] : [1.5, 1.5]); ctx.beginPath(); ctx.moveTo(61, 36 + i * 8.5); ctx.lineTo(113, 36 + i * 8.5); ctx.stroke(); });
      ctx.setLineDash([]);
    }
    ctx.fillStyle = C.bezel; ctx.fill(new Path2D('M47 62 H127 L123 59 H51 Z'));
    box(38, 52, 8, 10, 1.5, C.mug); ctx.strokeStyle = C.mug; ctx.lineWidth = 1.4; ctx.stroke(new Path2D('M46 55 h1.5 a2 2 0 0 1 0 4 h-1.5'));
    /* what waits, piled on the desk, and how many */
    const pile = Math.min(3, waiting), pileCol = noArm ? red : pal.text3;
    for (let i = 0; i < pile; i++) { rr(ctx, 129, 57.5 - i * 4, 17, 4, 1); ctx.fillStyle = C.paper; ctx.fill(); ctx.strokeStyle = pileCol; ctx.lineWidth = 1; ctx.stroke(); }
    if (waiting > 0) { ctx.beginPath(); ctx.arc(146, 46, 5.5, 0, Math.PI * 2); ctx.fillStyle = pileCol; ctx.fill(); }
    /* the chair, from behind */
    box(4, 42, 26, 31, 6, C.g); box(9, 47, 16, 3, 1.5, C.chairLine); box(1, 73, 32, 6, 3, C.chair); ctx.fillStyle = C.chair; ctx.fillRect(15, 79, 4, 15);
    ctx.strokeStyle = C.chair; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(5, 96); ctx.lineTo(29, 96); ctx.stroke(); ctx.lineCap = 'butt';
    for (const cx of [6, 28]) { ctx.beginPath(); ctx.arc(cx, 100.5, 2.2, 0, Math.PI * 2); ctx.fillStyle = C.chair; ctx.fill(); }
    ctx.restore();
    /* the screen's words, and the pile's count */
    if (born) this.label(`#${bornT?.info?.displayId ?? ''} CREATED`.replace('# ', ''), S(87), T(51), 5 * k, lit ? '#15803d' : '#15803d', { mono: true, weight: 700, align: 'center', dark: true });
    else form.forEach((l, i) => {
      this.label(l.k, S(61), T(34 + i * 8.5 - 1.5), 4.2 * k, C.label, { mono: true, weight: 700, dark: true });
      this.label(l.v, S(80), T(34 + i * 8.5 - 2), 6 * k, l.set ? C.paperInk : C.label, { weight: 600, dark: true, fit: 33 * k });
    });
    if (waiting > 0) this.label(String(waiting), S(146), T(46), 6 * k, '#ffffff', { mono: true, weight: 700, align: 'center', dark: true });
    /* the ticket just born, flying out of the screen towards the arm */
    if (born && !still) {
      const p = clamp((age - 300) / 1300, 0, 1), e = 1 - (1 - p) ** 3;
      if (p > 0 && p < 1) {
        const fx = X(99 + 94 * e), fy = Y(93.5 - 12 * Math.min(1, p * 4)), s = 1 - 0.25 * e, fw = 20 * k * s, fh = 15 * k * s;
        ctx.globalAlpha = p > 0.85 ? (1 - p) / 0.15 : 1;
        rr(ctx, fx - fw / 2, fy - fh / 2, fw, fh, 3 * k); ctx.fillStyle = C.paper; ctx.fill(); ctx.strokeStyle = C.g; ctx.lineWidth = 2 * k; ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    /* one line under it */
    const foot = noArm ? ['NO ARM TAKES FROM IT', red] : born && bornT?.info ? [`#${bornT.info.displayId} · JUST WRITTEN`, C.ink] : waiting > 0 ? ['WAITING FOR THE ARM', pal.text2] : [st.edit ? 'double-click: settings' : 'double-click: write a ticket', pal.text3];
    this.label(foot[0]!, X(14), Y(174), 9.5 * k, foot[1]!, { mono: true, weight: 700, min: 7, max: 11, fit: 166 * k });
    this.quays(v.quays, st, pal, false);
  }

  /**
   * A webhook: a dock as a desk is, in violet, a hook on its badge, "WEBHOOK" over its name, RECEIVED and REFUSED over
   * 24 hours (REFUSED in amber once one was), and what keeps calls out: NO KEY, PAUSED (the dock greyed and hatched),
   * LOCAL (an address no tool elsewhere can reach).
   */
  protected webhookDock(v: DockView, hook: NonNullable<DockView['hook']>, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, { m } = v, { x, y, w, h } = m, z = this.cam.z, col = hook.paused ? pal.text3 : WEBHOOK_COLOR;
    rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.22); ctx.fillStyle = pal.body; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 0.05; ctx.stroke();
    if (hook.paused) {
      /* hatched, as something switched off */
      ctx.save(); rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.22); ctx.clip();
      ctx.strokeStyle = mix(pal.text3, pal.body, 0.6); ctx.lineWidth = 0.04; ctx.beginPath();
      for (let k = -h; k < w; k += 0.3) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
      ctx.stroke(); ctx.restore();
    }
    const b = 0.6, bx = x + 0.24, by = y + 0.24;
    rr(ctx, bx, by, b, b, 0.14); ctx.fillStyle = mix(col, pal.body, 0.82); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.03; ctx.stroke();
    /* the hook: a shank, a curve and its point */
    ctx.strokeStyle = col; ctx.lineWidth = 0.06; ctx.lineCap = 'round'; ctx.beginPath();
    const cx = bx + b / 2, top = by + 0.12, r = 0.13, cy = by + b - 0.12 - r;
    ctx.moveTo(cx + r, top); ctx.lineTo(cx + r, cy); ctx.arc(cx, cy, r, 0, Math.PI, false); ctx.lineTo(cx - r, cy - 0.08);
    ctx.stroke(); ctx.beginPath(); ctx.arc(cx + r, top, 0.04, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); ctx.lineCap = 'butt';
    if (z >= 7) this.label('WEBHOOK', bx + b + 0.16, by + 0.12, 0.17, col, { mono: true, weight: 700, min: 7, max: 10, fit: w - b - 0.6 });
    this.label(m.name || 'Webhook', bx + b + 0.16, by + 0.42, 0.28, pal.text, { weight: 650, min: 9, max: 15, fit: w - b - 0.6, name: { m, edge: col } });
    if (z >= 10) {
      this.label(`RECEIVED ${hook.received}`, x + 0.26, y + h - 0.48, 0.16, hook.received ? pal.ok : pal.text3, { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.4 });
      this.label(`REFUSED ${hook.refused}`, x + 0.26, y + h - 0.26, 0.16, hook.refused ? pal.warn : pal.text3, { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.4 });
      /* what keeps calls out, then what keeps tickets in, one a line under the name: the counters have the bottom to themselves */
      const badges = [hook.paused && ['PAUSED', pal.text2], hook.noKey && ['NO KEY', pal.danger], hook.local && ['LOCAL', pal.warn], z >= 14 && v.noArm && ['no arm takes from it', pal.danger]].filter(Boolean) as [string, string][];
      badges.forEach(([text, c], i) => this.label(text, bx + b + 0.16, by + 0.78 + i * 0.24, 0.15, c, { mono: true, weight: 700, min: 7, max: 10, fit: w - b - 0.5 }));
    }
    for (const p of v.held) this.ticket(p, st);
    if (v.more > 0) this.label(`+${v.more}`, x + w - 0.16, y + h - WEBHOOK_HELD_UP - 0.08, 0.2, pal.text2, { align: 'right', mono: true, plate: 'rgba(9,9,11,0.84)' });
    this.quays(v.quays, st, pal, false);
  }

  /**
   * A GitHub Intake (#864): a dock of 3 by 3 in GitHub's grey, GitHub's mark on its badge, "GITHUB" over its name, when
   * it last pulled, what keeps it from pulling (NOT SET UP, PAUSED, PULL FAILED, RATE LIMITED), an import's progress,
   * and CREATED / ALREADY ON FLOOR over 24 h at the bottom. Not set up, it is faded with a dashed edge; paused, hatched.
   * What it holds stands on a row above the counters, as at a webhook.
   */
  protected githubDock(v: DockView, view: GithubIntakeView | null, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, m = v.m as GithubIntakeSpec, { x, y, w, h } = m, z = this.cam.z, d = githubDock(m, view, Date.now());
    const col = d.paused ? pal.text3 : GITHUB_COLOR;
    if (d.unset) ctx.globalAlpha = 0.6;
    rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.22); ctx.fillStyle = pal.body; ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 0.05; if (d.unset) ctx.setLineDash([0.18, 0.12]); ctx.stroke(); ctx.setLineDash([]);
    if (d.paused) {
      ctx.save(); rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.22); ctx.clip();
      ctx.strokeStyle = mix(pal.text3, pal.body, 0.6); ctx.lineWidth = 0.04; ctx.beginPath();
      for (let k = -h; k < w; k += 0.3) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
      ctx.stroke(); ctx.restore();
    }
    const b = 0.6, bx = x + 0.24, by = y + 0.24;
    rr(ctx, bx, by, b, b, 0.14); ctx.fillStyle = mix(col, pal.body, 0.82); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.03; ctx.stroke();
    this.token('solid', sourceType('github'), col, bx + b / 2, by + b / 2, b * 0.78, d.unset ? 0.6 : 1);
    if (z >= 7) this.label('GITHUB', bx + b + 0.16, by + 0.12, 0.17, col, { mono: true, weight: 700, min: 7, max: 10, fit: w - b - 0.6 });
    this.label(m.name || 'GitHub Intake', bx + b + 0.16, by + 0.42, 0.28, pal.text, { weight: 650, min: 9, max: 15, fit: w - b - 0.6, name: { m, edge: col } });
    if (z >= 10) {
      this.label(d.line, x + 0.26, y + 1.06, 0.16, d.pulling ? pal.accent : pal.text2, { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.4 });
      const tone = (b: string) => (b === 'Pull failed' ? pal.danger : b === 'Not set up' ? pal.text3 : b === 'Importing' ? pal.accent : pal.warn);
      const badges = d.badges.filter((b) => b !== 'Importing');
      badges.forEach((b, i) => this.label(b.toUpperCase(), x + 0.26, y + 1.3 + i * 0.22, 0.15, tone(b), { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.4 }));
      if (d.importing) {
        const iy = y + 1.3 + badges.length * 0.22, bw = w - 0.52, k = d.importing.total ? Math.min(1, d.importing.done / d.importing.total) : 0;
        this.label(`IMPORTING ${d.importing.done}/${d.importing.total}`, x + 0.26, iy, 0.15, pal.accent, { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.4 });
        rr(ctx, x + 0.26, iy + 0.2, bw, 0.08, 0.04); ctx.fillStyle = mix(pal.text3, pal.body, 0.6); ctx.fill();
        if (k > 0) { rr(ctx, x + 0.26, iy + 0.2, bw * k, 0.08, 0.04); ctx.fillStyle = pal.accent; ctx.fill(); }
      }
      if (!d.unset) {
        this.label(`CREATED ${d.created}`, x + 0.26, y + h - 0.48, 0.16, d.created ? pal.ok : pal.text3, { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.4 });
        this.label(`ALREADY ON FLOOR ${d.skipped}`, x + 0.26, y + h - 0.26, 0.16, pal.text3, { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.4 });
      }
      if (z >= 14 && v.noArm && !d.importing && badges.length < 2) this.label('no arm takes from it', x + 0.26, y + 1.3 + badges.length * 0.22, 0.14, pal.danger, { mono: true, fit: w - 0.4 });
    }
    ctx.globalAlpha = 1;
    for (const p of v.held) this.ticket(p, st);
    if (v.more > 0) this.label(`+${v.more}`, x + w - 0.16, y + h - WEBHOOK_HELD_UP - 0.08, 0.2, pal.text2, { align: 'right', mono: true, plate: 'rgba(9,9,11,0.84)' });
    this.quays(v.quays, st, pal, false);
  }

  /**
   * A Scheduler (piste B, "dial and day"): a dock of 3 by 3 tinted violet, a ring round a round clock badge, a switch,
   * the time left to its next slot in big, and at its foot its day with its slots, or the tray where its run prints
   * the ticket. Off or not set up it is grey and flat, its ring dotted, and it sleeps. At work its ring turns, waves
   * leave the badge and a ticket comes out of the tray. What it holds waits in the tray, for the first arm.
   */
  private schedulerDock(v: DockView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, m = v.m as SchedulerSpec, { x, y, w, h } = m, z = this.cam.z, col = SCHEDULER_COLOR, lit = pal.light;
    const d = schedulerDial(m, v.sched, Date.now()), face = d.face, asleep = face === 'off' || face === 'gap', run = face === 'run';
    /* the countdown and the run's clock move every second, what turns at every frame: the piece is painted again (`clock`) */
    const still = stillMotion(), moves = run || face === 'wait' || (asleep && !still && z >= 10), t = moves ? this.clock : 0;
    const ink = lit ? '#6d28d9' : '#c4b5fd', track = veil(pal.text3, 0.35), grey = pal.text3;
    const ringCol = face === 'paused' ? pal.amber : col;
    /* the body: violet-tinted, flat grey when it sleeps, a soft violet halo round it at work */
    rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.3);
    ctx.fillStyle = asleep ? mix(pal.floor, pal.body, 0.5) : lit ? mix(pal.floor, col, 0.08) : mix(pal.body, col, 0.08); ctx.fill();
    if (run) { ctx.strokeStyle = veil(col, 0.22); ctx.lineWidth = 0.14; ctx.stroke(); }
    ctx.strokeStyle = asleep ? grey : run ? col : face === 'paused' ? pal.amber : lit ? '#c4b5fd' : veil(col, 0.55); ctx.lineWidth = 0.035;
    if (asleep) ctx.setLineDash([0.12, 0.1]); ctx.stroke(); ctx.setLineDash([]);
    /* the dial: a ring and a round badge with a clock */
    const cx = x + 0.66, cy = y + 0.66, R = 0.4, b = 0.26;
    if (run && !still) for (const k of [0, 0.5]) {
      const p = (t / 2.2 + k) % 1;
      ctx.globalAlpha = 0.55 * (1 - p); ctx.beginPath(); ctx.arc(cx, cy, b * (1 + 0.9 * p), 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.lineWidth = 0.06; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.strokeStyle = track; if (asleep) ctx.setLineDash([0.05, 0.08]); ctx.stroke(); ctx.setLineDash([]);
    if (run) { const a = still ? 0 : (t / 2.2) * Math.PI * 2; ctx.beginPath(); ctx.arc(cx, cy, R, a - Math.PI / 2, a - Math.PI / 2 + Math.PI * 0.56); ctx.strokeStyle = col; ctx.stroke(); }
    else if (!asleep && d.ring > 0) { ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * d.ring); ctx.strokeStyle = ringCol; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(cx, cy, b, 0, Math.PI * 2);
    if (asleep) { ctx.strokeStyle = grey; ctx.lineWidth = 0.025; ctx.stroke(); } else { ctx.fillStyle = ringCol; ctx.fill(); }
    /* its hands: the time of day in its zone while it waits, racing at work, stopped at ten past ten asleep */
    const dayNow = d.day?.now ?? 0, hand = (turns: number, len: number, width: number) => { const a = turns * Math.PI * 2; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len); ctx.stroke(); };
    ctx.strokeStyle = asleep ? grey : 'rgba(9,9,11,0.9)';
    if (asleep) { hand(-2 / 12, b * 0.5, 0.045); hand(2 / 12, b * 0.72, 0.035); }
    else if (run) { hand(still ? 0.35 : t / 19.2, b * 0.5, 0.045); hand(still ? 0.1 : t / 1.6, b * 0.72, 0.035); }
    else { hand((dayNow * 2) % 1, b * 0.5, 0.045); hand((dayNow * 24) % 1, b * 0.72, 0.035); }
    ctx.lineCap = 'butt';
    if (asleep && !still && z >= 10) for (const { k, size } of zees(t)) this.label('z', cx + 0.3 + k * 0.2, cy - 0.32 - k * 0.4, size * 0.6, veil(grey, 1 - k), { weight: 800, mono: true, min: 7, max: 11 });
    /* its switch, where a lamp would be: on in violet (its knob breathing at work), off in grey */
    const sw = 0.42, sh = 0.24, sx = x + w - 0.24 - sw, sy = y + 0.22, on = !asleep;
    rr(ctx, sx, sy, sw, sh, sh / 2); ctx.fillStyle = on ? ringCol : track; ctx.fill();
    ctx.globalAlpha = run && !still ? 0.55 + 0.45 * Math.cos(t * Math.PI * 1.25) : 1;
    ctx.beginPath(); ctx.arc(on ? sx + sw - sh / 2 : sx + sh / 2, sy + sh / 2, sh / 2 - 0.035, 0, Math.PI * 2); ctx.fillStyle = on ? '#ffffff' : lit ? '#ffffff' : grey; ctx.fill();
    ctx.globalAlpha = 1;
    const nx = x + 1.18, fitName = w - 1.18 - sw - 0.34;
    if (z >= 7) this.label('SCHEDULER', nx, y + 0.44, 0.15, asleep ? grey : ink, { mono: true, weight: 700, min: 7, max: 10, fit: fitName });
    this.label(m.name || 'Scheduler', nx, y + 0.72, 0.26, asleep ? pal.text2 : pal.text, { weight: 650, min: 9, max: 15, fit: w - 1.3, name: { m, edge: col } });
    if (z >= 10) {
      const bigCol = asleep ? grey : run ? ink : face === 'paused' ? pal.amber : pal.text;
      this.label(d.big, x + 0.26, y + 1.42, 0.3, bigCol, { mono: true, weight: 700, min: 9, max: 20, fit: w - 0.5 });
      if (d.small) this.label(d.small, x + 0.26, y + 1.72, 0.14, d.tone === 'bad' ? pal.danger : d.tone === 'warn' ? pal.warn : asleep ? grey : pal.text2, { mono: true, weight: 700, min: 7, max: 10, fit: w - 0.5 });
    }
    /* its foot: the tray where a run prints and where what it holds waits; else its day */
    const holds = v.held.length > 0 || v.more > 0, fx = x + 0.26, fw = w - 0.52;
    if (run || holds) {
      const ty = y + h - 0.84, th = 0.6;
      rr(ctx, fx, ty, fw, th, 0.14); ctx.fillStyle = lit ? 'rgba(24,24,27,0.05)' : 'rgba(0,0,0,0.32)'; ctx.fill();
      if (run && !holds) {
        const px = fx + fw - 0.95, pw = 0.68;
        ctx.save(); rr(ctx, fx, ty, fw, th, 0.14); ctx.clip();
        const p = still ? 0.6 : (t / 2.8) % 1, drop = p < 0.45 ? p / 0.45 : 1, fade = p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1;
        ctx.globalAlpha = fade; rr(ctx, px, ty - 0.4 + drop * 0.47, pw, 0.38, 0.06); ctx.fillStyle = lit ? '#ffffff' : '#fafafa'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.02; ctx.stroke();
        ctx.fillStyle = col; ctx.fillRect(px + 0.1, ty - 0.4 + drop * 0.47 + 0.1, 0.36, 0.035); ctx.fillStyle = grey; ctx.fillRect(px + 0.1, ty - 0.4 + drop * 0.47 + 0.18, 0.26, 0.035);
        ctx.restore(); ctx.globalAlpha = 1;
        ctx.fillStyle = grey; rr(ctx, px - 0.07, ty, pw + 0.14, 0.05, 0.02); ctx.fill();
        if (z >= 14) this.label('WRITING', fx + 0.14, ty + th / 2, 0.12, ink, { mono: true, weight: 700, min: 7, max: 9 });
      }
    } else if (d.day && z >= 14) {
      const ty = y + h - 0.5, tw = fw;
      rr(ctx, fx, ty - 0.035, tw, 0.07, 0.035); ctx.fillStyle = track; ctx.fill();
      if (!asleep) { rr(ctx, fx, ty - 0.035, tw * d.day.now, 0.07, 0.035); ctx.fillStyle = veil(col, lit ? 0.18 : 0.22); ctx.fill(); }
      d.day.slots.forEach((at, i) => {
        const sx2 = fx + tw * at;
        if (i === 0 && !asleep) {
          if (!still) { const p = (t / 2) % 1; ctx.globalAlpha = 0.6 * (1 - p); ctx.beginPath(); ctx.arc(sx2, ty, 0.09 + 0.12 * p, 0, Math.PI * 2); ctx.fillStyle = ringCol; ctx.fill(); ctx.globalAlpha = 1; }
          ctx.beginPath(); ctx.arc(sx2, ty, 0.09, 0, Math.PI * 2); ctx.fillStyle = ringCol; ctx.fill();
        } else { ctx.beginPath(); ctx.arc(sx2, ty, 0.065, 0, Math.PI * 2); ctx.fillStyle = asleep ? mix(pal.floor, pal.body, 0.5) : lit ? mix(pal.floor, col, 0.08) : mix(pal.body, col, 0.08); ctx.fill(); ctx.strokeStyle = asleep ? grey : ringCol; ctx.lineWidth = 0.025; ctx.stroke(); }
      });
      if (!asleep) { ctx.fillStyle = pal.text; rr(ctx, fx + tw * d.day.now - 0.02, ty - 0.13, 0.04, 0.26, 0.02); ctx.fill(); }
      this.label('00', fx, ty + 0.22, 0.11, grey, { mono: true, min: 7, max: 9 });
      this.label('24', fx + tw, ty + 0.22, 0.11, grey, { mono: true, align: 'right', min: 7, max: 9 });
    }
    if (z >= 10 && v.noArm && holds) this.label(`${v.held.length + v.more} WAITING · NO ARM TAKES FROM HERE`, x + w / 2, y + h - 0.12, 0.13, pal.danger, { mono: true, align: 'center', fit: w - 0.2 });
    else if (z >= 14 && v.noArm && !run) this.label('no arm takes from it', x + w / 2, y + h - 0.12, 0.13, pal.danger, { mono: true, align: 'center', fit: w - 0.3 });
    for (const p of v.held) this.ticket(p, st);
    if (v.more > 0) this.label(`+${v.more}`, x + w - 0.16, y + h - 0.6, 0.2, pal.text2, { align: 'right', mono: true, plate: 'rgba(9,9,11,0.84)' });
    this.quays(v.quays, st, pal, false);
  }

  /** A padlock, stencilled: shut and red, or open and green with two chevrons after it (what it holds leaves by itself). Laid out on a grid of 40 to the tile. */
  /** `lift`: 0 shut, 1 open, and every step between (the shackle going up or down); `chevrons`: drawn when it is open, faded as it shuts. */
  private padlock(x: number, y: number, lift: number, col: string, chevrons = lift >= 1): void {
    const ctx = this.ctx, k = LOCK_K, top = y + (2.5 - 2 * lift) * k;
    ctx.fillStyle = col; rr(ctx, x, y + 5 * k, 11 * k, 9 * k, 2 * k); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.8 * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x + 2.5 * k, y + 5 * k); ctx.lineTo(x + 2.5 * k, top); ctx.arc(x + 5.5 * k, top, 3 * k, Math.PI, 0); ctx.lineTo(x + 8.5 * k, top + (2.5 - 1.5 * lift) * k); ctx.stroke();
    if (chevrons && lift > 0) {
      ctx.globalAlpha = lift;
      ctx.beginPath();
      for (const cx of [15, 20]) { ctx.moveTo(x + cx * k, y + 5.5 * k); ctx.lineTo(x + (cx + 4) * k, y + 9.5 * k); ctx.lineTo(x + cx * k, y + 13.5 * k); }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  }

  /**
   * An exit is a frame of light: it keeps its tiles, and holds nothing. A ticket that reaches it is handed back to
   * Fleex, so it is not kept there: it fades as it crosses the frame (see `departures`). What stays is how many left
   * by it over the period the floor's figures cover.
   */
  protected exit(v: ExitView, pal: Palette): void {
    const ctx = this.ctx, { m } = v, { x, y, w, h } = m, z = this.cam.z, cancels = m.kind === 'exit' && exitStatus(m) === 'cancelled';
    const ok = exitHue(m, pal), ink = cancels ? '#18181b' : '#052e16';
    ctx.strokeStyle = ok;
    for (const [lw, a] of [[0.32, 0.07], [0.18, 0.14]] as const) { ctx.globalAlpha = a; ctx.lineWidth = lw; rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.2); ctx.stroke(); }
    ctx.globalAlpha = 1;
    rr(ctx, x + 0.06, y + 0.06, w - 0.12, h - 0.12, 0.2); ctx.fillStyle = mix(pal.floor, '#000000', pal.light ? 0.06 : 0.3); ctx.fill(); ctx.lineWidth = 0.055; ctx.stroke();
    const R = Math.min(w, h) * 0.46;
    ctx.globalAlpha = 0.24; ctx.drawImage(this.glowSprite(ok), x + w / 2 - R, y + h / 2 - R, R * 2, R * 2); ctx.globalAlpha = 1;
    /* what it does, always: its mark; over it, small and grey, what left by it */
    this.exitMark({ x: x + 0.06, y: y + 0.06, w: w - 0.12, h: h - 0.12 }, cancels, ok, pal);
    const grid = v.shelf.tokens.length || v.shelf.more ? shelfGrid(m) : null;
    if (grid) this.exitShelf(v.shelf, grid, pal);
    this.label((m.name || 'Exit').toUpperCase(), x + 0.3, y + 0.06, 0.24, ink, { mono: true, weight: 700, min: 9, max: 12, plate: ok, fit: Math.max(1.2, w - 0.6), name: { m, edge: ink } });
    /* how many left by it, painted large in its bottom left corner as a zone's stock is, readable from afar; the period small beside it */
    let used = 0;
    if (v.count !== null) {
      const n = String(v.count), nt = Math.max(EXIT_COUNT, 9 / z), cy = y + h - 0.1 - nt / 2, a = zoneCountAlpha(v.count, pal.light);
      /* it swells as it grows, with a halo in its hue: none of it for who asked for less motion */
      const swell = v.pulse === null || stillMotion() ? 0 : Math.sin(Math.PI * v.pulse);
      this.stencil(n, x + 0.24, cy, EXIT_COUNT, ok, a, { mono: true, weight: 700, min: 9, ...(swell > 0 ? { scale: 1 + 0.2 * swell, glow: ok } : {}) });
      const days = `· ${v.days} d`, dx = x + 0.24 + n.length * MONO_EM * nt + 0.1, st = Math.max(0.2, 8 / z);
      used = dx - x;
      /* a narrow exit: the figure alone */
      if (used + days.length * MONO_EM * st <= w - 0.15) { this.stencil(days, dx, cy + (nt - st) * 0.3, 0.2, ok, a, { mono: true, weight: 700, min: 8 }); used += days.length * MONO_EM * st; }
    }
    /* where it hands tickets back, when the corner leaves room for it */
    const hint = 'handed back to Fleex';
    if (w >= 3 && h >= 2 && used + 0.3 + hint.length * MONO_EM * 0.17 <= w - 0.24) this.label(hint, x + w - 0.24, y + h - 0.3, 0.17, pal.text3, { mono: true, align: 'right' });
  }

  /**
   * An exit's shelf: what left by it, filling its frame from the top left corner (the latest out) row by row, whole but
   * small and grey, each in the shape of its type; the last place says « +N » when more left than it has room for.
   */
  protected exitShelf(v: ShelfView, g: ShelfGrid, pal: Palette): void {
    const ctx = this.ctx, shaped = g.T * this.cam.z >= 10;
    for (const t of v.tokens) {
      const at = slotAt(g, t.slot), T = g.T * t.grow, grey = greyOf(TYPE_COLORS[t.e.type] ?? NO_TYPE);
      if (T <= 0 || (shaped && this.token('solid', t.e.type, grey, at.x, at.y, T, 1))) continue;
      /* too small to be told apart: the plain square, as on a belt */
      const q = T * 0.86;
      rr(ctx, at.x - q / 2, at.y - q / 2, q, q, q * 0.22); ctx.fillStyle = grey; ctx.fill();
    }
    if (v.more > 0) {
      const at = slotAt(g, g.cols * g.rows - 1);
      this.stencil(`+${v.more}`, at.x, at.y, g.T * 0.55, pal.text2, 1, { mono: true, weight: 700, align: 'center' });
    }
  }


  /**
   * An exit's mark, faint behind its name, as a gate bears its stamp: what it does to what leaves by it, told at a
   * glance. One that ships: a check in a ring, in its green. One that cancels: a bin, in its grey.
   */
  protected exitMark(r: Rect, cancels: boolean, hue: string, pal: Palette): void {
    const ctx = this.ctx, R = Math.min(r.w, r.h) * 0.3;
    if (R < 0.25) return;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    ctx.save();
    rr(ctx, r.x, r.y, r.w, r.h, 0.14); ctx.clip();
    ctx.translate(cx, cy);
    ctx.strokeStyle = veil(hue, cancels ? (pal.light ? 0.3 : 0.34) : (pal.light ? 0.22 : 0.28)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (!cancels) {
      /* a ring, and the check struck in it */
      ctx.fillStyle = veil(hue, pal.light ? 0.07 : 0.09);
      ctx.lineWidth = R * 0.1; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.lineWidth = R * 0.17; ctx.beginPath();
      ctx.moveTo(-R * 0.45, R * 0.02); ctx.lineTo(-R * 0.13, R * 0.33); ctx.lineTo(R * 0.47, -R * 0.3); ctx.stroke();
    } else {
      /* a bin: its lid and handle, a body narrowing to the foot, three ribs */
      const lw = R * 0.09, top = -R * 0.62, rim = -R * 0.45, foot = R * 0.95;
      ctx.lineWidth = lw; ctx.beginPath();
      ctx.moveTo(-R * 0.78, rim); ctx.lineTo(R * 0.78, rim);
      ctx.moveTo(-R * 0.25, rim); ctx.lineTo(-R * 0.22, top - R * 0.12); ctx.lineTo(R * 0.22, top - R * 0.12); ctx.lineTo(R * 0.25, rim);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-R * 0.62, rim + R * 0.12); ctx.lineTo(-R * 0.5, foot); ctx.lineTo(R * 0.5, foot); ctx.lineTo(R * 0.62, rim + R * 0.12);
      ctx.stroke();
      ctx.lineWidth = lw * 0.8; ctx.beginPath();
      for (const k of [-0.27, 0, 0.27]) { ctx.moveTo(R * k, rim + R * 0.35); ctx.lineTo(R * k * 0.9, foot - R * 0.22); }
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * A teleporter, on one tile: a ring where its ticket stands, and four chevrons round it that go in on a departure
   * and come out on an arrival. A departure's frame is closed; an arrival's is open in the middle of each side, where
   * its chevrons come out. The ring turns to amber dashes while a departure keeps its ticket because the arrival is
   * taken, and the whole pad to red when it cannot work as it is (a departure that leads nowhere, an arrival no arm
   * empties). Its name and what it leads to are on a plate beside it.
   */
  protected port(v: PortView, st: ViewState, pal: Palette): void {
    const ctx = this.ctx, { m, dep, bad, waiting, burst } = v, { x, y } = m, cx = x + 0.5, cy = y + 0.5, z = this.cam.z, col = bad ? pal.danger : v.color;
    rr(ctx, x + 0.068, y + 0.068, 0.864, 0.864, 0.2); ctx.fillStyle = mix(pal.floor, '#000000', pal.light ? 0.08 : 0.3); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 0.057;
    if (dep) ctx.stroke();
    else {
      ctx.lineCap = 'round'; ctx.beginPath();
      for (const [px, py, sx, sy] of [[x + 0.068, y + 0.068, 1, 1], [x + 0.932, y + 0.068, -1, 1], [x + 0.932, y + 0.932, -1, -1], [x + 0.068, y + 0.932, 1, -1]] as const) {
        ctx.moveTo(px, py + sy * 0.27); ctx.lineTo(px, py + sy * 0.2); ctx.quadraticCurveTo(px, py, px + sx * 0.2, py); ctx.lineTo(px + sx * 0.27, py);
      }
      ctx.stroke(); ctx.lineCap = 'butt';
    }
    ctx.beginPath(); ctx.arc(cx, cy, 0.26, 0, 6.3); ctx.fillStyle = col; ctx.globalAlpha = 0.1 + 0.3 * burst; ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = waiting ? pal.warn : col; ctx.lineWidth = 0.045;
    if (waiting) { ctx.setLineDash([0.11, 0.09]); ctx.lineDashOffset = -this.clock * 0.25; }
    ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    if (burst > 0) { ctx.globalAlpha = 1 - burst; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(cx, cy, 0.26 + 0.3 * burst, 0, 6.3); ctx.stroke(); ctx.globalAlpha = 1; }
    if (z >= 9) {
      /* in towards the ring on a departure, out of it on an arrival */
      const k = dep ? -1 : 1;
      ctx.strokeStyle = col; ctx.lineWidth = 0.05; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
      for (let s = 0; s < 4; s++) {
        const ux = DX[s as 0], uy = DY[s as 0], px = cx + ux * 0.37, py = cy + uy * 0.37;
        ctx.moveTo(px - k * ux * 0.045 - uy * 0.105, py - k * uy * 0.045 + ux * 0.105); ctx.lineTo(px + k * ux * 0.05, py + k * uy * 0.05); ctx.lineTo(px - k * ux * 0.045 + uy * 0.105, py - k * uy * 0.045 - ux * 0.105);
      }
      ctx.stroke(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    }
    if (v.held) this.ticket(v.held, st);
    if (v.gone) {
      /* the one that has just left: it shrinks where it stood */
      const out = v.gone, k = out.k, sprite = tokenSprite(out.type, TYPE_COLORS[out.type] ?? NO_TYPE, 0.37 * z * this.dpr);
      ctx.globalAlpha = Math.min(1, k * 1.5);
      if (sprite) { const size = (sprite.width / (z * this.dpr)) * k; ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size); }
      else { rr(ctx, cx - 0.16 * k, cy - 0.16 * k, 0.32 * k, 0.32 * k, 0.07); ctx.fillStyle = TYPE_COLORS[out.type] ?? NO_TYPE; ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    if (waiting || bad) {
      /* a pause sign while it holds its ticket back, "!" when it cannot work */
      const bx = x + 0.86, by = y + 0.14;
      ctx.beginPath(); ctx.arc(bx, by, 0.15, 0, 6.3); ctx.fillStyle = bad ? pal.danger : pal.warn; ctx.fill(); ctx.lineWidth = 0.035; ctx.strokeStyle = 'rgba(9,9,11,0.9)'; ctx.stroke();
      if (bad) this.label('!', bx, by + 0.012, 0.22, 'rgba(0,0,0,0.85)', { align: 'center', weight: 800, min: 7, max: 16 });
      else { ctx.fillStyle = 'rgba(9,9,11,0.88)'; ctx.fillRect(bx - 0.065, by - 0.07, 0.04, 0.14); ctx.fillRect(bx + 0.025, by - 0.07, 0.04, 0.14); }
    }
    const asked = v.asked;
    if (z < 11 && !asked) return;
    /* the plate: under the pad, over it when something stands under, beside it when it is boxed in. Its second line is what to know now. */
    const line = z >= 16 || asked || bad || waiting ? v.line : '';
    const name = { mono: true, weight: 700, min: 9, max: 12, plate: 'rgba(9,9,11,0.9)' } as const, sub = { mono: true, min: 8, max: 10, plate: 'rgba(9,9,11,0.9)' } as const;
    const ink = bad ? '#fca5a5' : waiting ? pal.warn : pal.text2;
    if (v.plate === 'below') {
      this.label(v.name, cx, y + 1, 0.24, col, { ...name, align: 'center', dy: 11 });
      if (line) this.label(line, cx, y + 1, 0.2, ink, { ...sub, align: 'center', dy: 26 });
    } else if (v.plate === 'above') {
      this.label(v.name, cx, y, 0.24, col, { ...name, align: 'center', dy: line ? -26 : -11 });
      if (line) this.label(line, cx, y, 0.2, ink, { ...sub, align: 'center', dy: -11 });
    } else {
      this.label(v.name, x + 1.14, cy, 0.24, col, { ...name, dy: line ? -8 : 0 });
      if (line) this.label(line, x + 1.14, cy, 0.2, ink, { ...sub, dy: 8 });
    }
  }

  /**
   * The link between a departure and its arrival. It is not on the floor all the time: it shows for the teleporter
   * that is selected or pointed at (for an arrival, every departure that leads to it), and while a ticket crosses,
   * with the ticket as a dot on it. Drawn over everything, since it crosses the floor.
   */
  protected portLinks(S: Scene, pal: Palette): void {
    const ctx = this.ctx;
    for (const { x1, y1, x2, y2, qx, qy, trim, color: col, hot, packet } of S.links) {
      const at = (u: number) => ({ x: (1 - u) ** 2 * x1 + 2 * (1 - u) * u * qx + u * u * x2, y: (1 - u) ** 2 * y1 + 2 * (1 - u) * u * qy + u * u * y2 });
      /* from the edge of one pad to the edge of the other */
      const path = () => { ctx.beginPath(); for (let i = 0; i <= 28; i++) { const p = at(trim + (1 - 2 * trim) * (i / 28)); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); } };
      ctx.lineCap = 'round'; ctx.setLineDash([0.07, 0.17]); ctx.lineDashOffset = -this.clock * 0.5;
      path(); ctx.strokeStyle = 'rgba(9,9,11,0.6)'; ctx.lineWidth = hot ? 0.13 : 0.1; ctx.stroke();
      path(); ctx.strokeStyle = col; ctx.lineWidth = hot ? 0.075 : 0.05; ctx.globalAlpha = hot ? 1 : 0.9; ctx.stroke();
      ctx.setLineDash([]); ctx.lineDashOffset = 0;
      /* its head, at the arrival */
      const e = at(1 - trim), e0 = at(1 - trim - 0.03), a = Math.atan2(e.y - e0.y, e.x - e0.x);
      ctx.lineJoin = 'round'; ctx.lineWidth = 0.06; ctx.beginPath();
      ctx.moveTo(e.x - Math.cos(a - 0.6) * 0.2, e.y - Math.sin(a - 0.6) * 0.2); ctx.lineTo(e.x, e.y); ctx.lineTo(e.x - Math.cos(a + 0.6) * 0.2, e.y - Math.sin(a + 0.6) * 0.2); ctx.stroke();
      ctx.globalAlpha = 1; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
      if (packet != null) {
        const p = at(trim + (1 - 2 * trim) * packet);
        ctx.fillStyle = col; ctx.globalAlpha = 0.28; ctx.beginPath(); ctx.arc(p.x, p.y, 0.23, 0, 6.3); ctx.fill();
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(p.x, p.y, 0.1, 0, 6.3); ctx.fill();
      }
    }
    for (const s of S.noEntry) {
      ctx.beginPath(); ctx.arc(s.x, s.y, 0.18, 0, 6.3); ctx.fillStyle = pal.danger; ctx.fill(); ctx.lineWidth = 0.035; ctx.strokeStyle = 'rgba(9,9,11,0.9)'; ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.06; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(s.x - 0.1, s.y); ctx.lineTo(s.x + 0.1, s.y); ctx.stroke(); ctx.lineCap = 'butt';
    }
  }

  /**
   * What leaves by an exit: the ticket goes on to the frame as it was, then it is an outline with a tick that fades
   * towards the middle, while the side it came in by lights up where it passed.
   */
  protected departures(S: Scene, pal: Palette): void {
    const ctx = this.ctx, z = this.cam.z;
    for (const l of S.leaving) {
      if (l.travel) {
        const px = l.x, py = l.y, sprite = tokenSprite(l.type, TYPE_COLORS[l.type] ?? NO_TYPE, 0.53 * z * this.dpr);
        if (sprite) { const s = sprite.width / (z * this.dpr); ctx.drawImage(sprite, px - s / 2, py - s / 2, s, s); }
        else { rr(ctx, px - 0.23, py - 0.23, 0.46, 0.46, 0.1); ctx.fillStyle = TYPE_COLORS[l.type] ?? NO_TYPE; ctx.fill(); }
        continue;
      }
      const { k, x: px, y: py, edge, a0, a1 } = l, ok = exitHue(l.m, pal);
      ctx.globalAlpha = 1 - k; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      /* the side lights up where it passed, no further than the side goes */
      ctx.strokeStyle = mix(ok, '#ffffff', 0.7); ctx.lineWidth = 0.1; ctx.beginPath(); ctx.moveTo(edge.x + edge.ax * a0, edge.y + edge.ay * a0); ctx.lineTo(edge.x + edge.ax * a1, edge.y + edge.ay * a1); ctx.stroke();
      ctx.strokeStyle = ok; ctx.lineWidth = 0.045; rr(ctx, px - 0.2, py - 0.2, 0.4, 0.4, 0.11); ctx.stroke();
      ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(px - 0.09, py); ctx.lineTo(px - 0.02, py + 0.07); ctx.lineTo(px + 0.1, py - 0.07); ctx.stroke();
      ctx.globalAlpha = 1; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    }
    this.gains(S, pal);
    if (this.finishMarks) this.finishes(S, pal);
  }
  /**
   * What has just left by an exit: a « +N » rising over it as it fades, in its hue with a halo, or grey and smaller for
   * one that cancels. Not from so far that its count is no longer written; in place for who asked for less motion.
   */
  protected gains(S: Scene, pal: Palette): void {
    if (0.24 * this.cam.z < 3.6) return;
    let still: boolean | null = null;
    for (const v of S.boxes) {
      if (v.kind !== 'exit' || !v.gains.length) continue;
      const { x, y, w, h } = v.m, ok = exitHue(v.m, pal);
      still ??= stillMotion();
      for (const g of v.gains) {
        const k = Math.min(1, g.k), rise = still ? 0 : 0.8 * (1 - (1 - k) * (1 - k)), alpha = k < 0.4 ? 1 : 1 - (k - 0.4) / 0.6;
        this.label(`+${g.n}`, x + w / 2, y + h / 2 - 0.3 - rise, 0.3, g.neutral ? pal.text3 : ok, { align: 'center', mono: true, weight: 700, min: 9, max: 14, alpha, ...(g.neutral ? { scale: 0.8 } : { glow: ok }) });
      }
    }
  }

  /** The end of a run over its station (sparks and its toll, or smoke and « failed »): this skin's alone, a skin that paints stations its own way says no. */
  protected finishMarks = true;
  /**
   * A run that has just ended, over its station: its words rise and fade as a « +N » does, in green with sparks that
   * leap up and fall for a success, in red with a puff of grey smoke for a failure. Not from so far that a « +N » is
   * no longer written; for who asked for less motion, the words alone, in place.
   */
  protected finishes(S: Scene, pal: Palette): void {
    if (!S.finishes.length || 0.24 * this.cam.z < 3.6) return;
    const still = stillMotion();
    for (const f of S.finishes) {
      const b = this.seen(f.m), cx = b.x + b.w / 2, top = b.y, k = Math.min(1, f.k), color = f.ok ? pal.ok : pal.danger;
      if (!still) { if (f.ok) this.sparks(f, cx, top, pal); else this.smoke(f, cx, top, pal); }
      const rise = still ? 0 : 0.8 * (1 - (1 - k) * (1 - k)), alpha = k < 0.4 ? 1 : 1 - (k - 0.4) / 0.6;
      this.label(f.text, cx, top - 0.3 - rise, 0.3, color, { align: 'center', mono: true, weight: 700, min: 9, max: 14, alpha, glow: color });
    }
  }
  /** Six to eight sparks fanned upwards from the top of the station, falling back, gone by `SPARK_S`. */
  protected sparks(f: FinishView, cx: number, top: number, pal: Palette): void {
    const ctx = this.ctx, t = Math.min(1, f.k) * GAIN_S;
    if (t >= SPARK_S) return;
    const r = seeded(f.seed), n = 6 + Math.floor(r() * 3);
    ctx.fillStyle = pal.ok; ctx.globalAlpha = 1 - t / SPARK_S;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (r() * 2 - 1) * (Math.PI / 3), v = 2.2 + r() * 1.2;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * v * t, top + Math.sin(a) * v * t + 3 * t * t, 0.05, 0, 6.3); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  /** Four or five grey puffs that rise slowly from the top of the station, swell and fade. */
  protected smoke(f: FinishView, cx: number, top: number, pal: Palette): void {
    const ctx = this.ctx, k = Math.min(1, f.k), r = seeded(f.seed), n = 4 + Math.floor(r() * 2), up = 1 - (1 - k) * (1 - k);
    ctx.fillStyle = pal.text3;
    for (let i = 0; i < n; i++) {
      const dx = (r() * 2 - 1) * 0.35, lift = (0.3 + r() * 0.3) * up, size = 0.12 + r() * 0.06;
      ctx.globalAlpha = 0.45 * (1 - k);
      ctx.beginPath(); ctx.arc(cx + dx * (0.6 + 0.4 * up), top - 0.1 - lift, size * (1 + 1.5 * up), 0, 6.3); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** An area: a tinted slab bordered in its colour, its name on the floor. */
  protected area(a: AreaSpec, pal: Palette): void {
    const ctx = this.ctx, { x, y, w, h } = a, c = a.color;
    ctx.fillStyle = c; ctx.globalAlpha = pal.light ? 0.1 : 0.07; ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = pal.light ? 0.75 : 0.55; ctx.strokeStyle = c; ctx.lineWidth = 0.06; ctx.strokeRect(x + 0.03, y + 0.03, w - 0.06, h - 0.06); ctx.globalAlpha = 1;
    this.areaName(a);
  }
  /** An area's name, where it was asked to be: in a corner, or over or under it. */
  protected areaName(a: { x: number; y: number; w: number; h: number; name: string; color: string; label?: AreaLabel }): void {
    const { x, y, w, h } = a, at = a.label ?? 'bl', right = at === 'tr' || at === 'br';
    const wy = at === 'tl' || at === 'tr' ? y + 0.38 : at === 'above' ? y - 0.32 : at === 'below' ? y + h + 0.32 : y + h - 0.38;
    this.label(a.name.toUpperCase(), right ? x + w - 0.25 : x + (at === 'above' || at === 'below' ? 0.05 : 0.25), wy, 0.3, a.color, { mono: true, weight: 700, align: right ? 'right' : 'left', min: 9, max: 16, spacing: 0.08, fit: w - 0.4 });
  }

  /** The box a machine is seen in: its tiles, for a flat skin; with its front face and its top lifted, seen from three quarters. */
  protected seen(m: MachineSpec): { x: number; y: number; w: number; h: number } { return m; }

  protected overlay(st: ViewState, S: Scene, pal: Palette): void {
    const ctx = this.ctx, outline = (m: MachineSpec, color: string, lw: number) => { const b = this.seen(m); ctx.strokeStyle = color; ctx.lineWidth = lw; rr(ctx, b.x - 0.04, b.y - 0.04, b.w + 0.08, b.h + 0.08, m.w > 1 ? 0.32 : 0.2); ctx.stroke(); };
    const hov = this.machine(st.hoverMachine), sel = this.machine(st.selMachine);
    if (hov && hov.id !== sel?.id) outline(hov, pal.text3, 0.05);
    for (const id of st.selMany) { const m = this.machine(id); if (m) outline(m, pal.accent, 0.08); }
    /* what the frame being dragged takes if it is let go now is ringed already */
    if (st.marquee && st.pickMachines) for (const id of st.pickMachines) { const m = this.machine(id); if (m) outline(m, PICK, 0.08); }
    if (st.marquee) {
      const q = st.marquee, mx = Math.min(q.x0, q.x1), my = Math.min(q.y0, q.y1), mw = Math.abs(q.x1 - q.x0), mh = Math.abs(q.y1 - q.y0), px = 1 / this.cam.z;
      /* its dashes march clockwise round it (strokeRect goes that way round): on the wall's clock, as the floor's stands
         still while the floor is stopped; still for whoever asks for less motion */
      const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!still) this.animated = true;
      ctx.fillStyle = 'rgba(96,165,250,0.12)'; ctx.strokeStyle = PICK; ctx.lineWidth = 0.05; ctx.setLineDash([0.2, 0.14]);
      ctx.lineDashOffset = still ? 0 : -((performance.now() / 1000) * 0.68) % 0.34;
      ctx.fillRect(mx, my, mw, mh); ctx.strokeRect(mx, my, mw, mh); ctx.setLineDash([]); ctx.lineDashOffset = 0;
      /* square corners, solid, a steady size on screen (never longer than half a side) */
      const arm = Math.min(14 * px, mw / 2, mh / 2);
      ctx.lineWidth = 3 * px; ctx.lineCap = 'square'; ctx.beginPath();
      for (const [cx, cy, sx, sy] of [[mx, my, 1, 1], [mx + mw, my, -1, 1], [mx + mw, my + mh, -1, -1], [mx, my + mh, 1, -1]] as const) {
        ctx.moveTo(cx + sx * arm, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + sy * arm);
      }
      ctx.stroke(); ctx.lineCap = 'butt';
      /* by the pointer, what it takes: "3 tickets · 2 machines" */
      if (q.tally) this.label(q.tally, q.x1 + 14 * px, q.y1 + 16 * px, 0.3, '#ffffff', { mono: true, weight: 700, plate: 'rgba(37,99,235,0.95)', dark: true, min: 11, max: 11 });
    }
    /* an area selected shows its own frame and handles (build mode, below) */
    if (sel && sel.kind !== 'area') {
      outline(sel, pal.text, 0.08);
      /* what feeds the selected machine, and what empties it */
      for (const n of S.feeders) outline(n, pal.ok, 0.07);
      for (const a of S.emptiers) outline(a, '#fb923c', 0.07);
    }
    /* in build mode, an arm that is selected or about to be placed says where it takes from and where it drops */
    for (const w of S.ways) this.armWay(w, pal);
    /* build mode: the area selected, with its handles; the one being drawn, moved or resized */
    if (st.edit) {
      const sa = st.areaSel ? this.machine(st.areaSel) : null, hs = Math.max(0.16, 7 / this.cam.z);
      const grips = (a: { x: number; y: number; w: number; h: number }, size: number, edge: string) => {
        for (const [hx, hy] of [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]] as const) {
          const px = a.x + a.w * hx, py = a.y + a.h * hy;
          ctx.fillStyle = pal.light ? '#ffffff' : '#09090b'; ctx.strokeStyle = edge; ctx.lineWidth = 0.05;
          ctx.fillRect(px - size / 2, py - size / 2, size, size); ctx.strokeRect(px - size / 2, py - size / 2, size, size);
        }
      };
      /* every area shows its handles: they, and its name, are what takes hold of it (the floor inside it is the floor) */
      for (const m of st.layout.machines) if (m.kind === 'area' && m.id !== sa?.id) grips(m, hs * 0.8, m.color);
      if (sa?.kind === 'area') {
        ctx.strokeStyle = pal.accent; ctx.lineWidth = 0.07; ctx.setLineDash([0.22, 0.14]); ctx.strokeRect(sa.x, sa.y, sa.w, sa.h); ctx.setLineDash([]);
        grips(sa, hs, pal.accent);
      }
      /* a zone, an exit or a station selected alone: its handles, to resize it on the floor */
      const rs = st.resizeSel ? this.machine(st.resizeSel) : null;
      if (rs && !st.areaGhost) grips(rs, hs, pal.accent);
      const ag = st.areaGhost;
      if (ag) {
        ctx.fillStyle = ag.ok ? 'rgba(96,165,250,0.16)' : 'rgba(239,68,68,0.2)'; ctx.fillRect(ag.x, ag.y, ag.w, ag.h);
        ctx.strokeStyle = ag.ok ? PICK : pal.danger; ctx.lineWidth = 0.07; ctx.setLineDash([0.22, 0.14]); ctx.strokeRect(ag.x, ag.y, ag.w, ag.h); ctx.setLineDash([]);
        this.label(`${ag.w} × ${ag.h}`, ag.x + ag.w / 2, ag.y - 0.35, 0.28, pal.text, { align: 'center', mono: true, weight: 700, plate: ag.ok ? 'rgba(30,64,120,0.95)' : 'rgba(127,29,29,0.95)', min: 10, max: 13 });
      }
    }
    const g = st.ghost;
    if (g) {
      for (const c of g.cells) {
        ctx.fillStyle = g.erase || !g.ok ? 'rgba(239,68,68,0.28)' : 'rgba(96,165,250,0.26)'; ctx.strokeStyle = g.erase || !g.ok ? pal.danger : '#60a5fa'; ctx.lineWidth = 0.06;
        rr(ctx, c.x + 0.05, c.y + 0.05, c.w - 0.1, c.h - 0.1, 0.18); ctx.fill(); ctx.stroke();
        if (c.dir != null) {
          const cx = c.x + c.w / 2, cy = c.y + c.h / 2, dx = DX[c.dir as 0], dy = DY[c.dir as 0];
          ctx.strokeStyle = pal.text; ctx.lineWidth = 0.08; ctx.lineCap = 'round'; ctx.beginPath();
          ctx.moveTo(cx - dx * 0.26, cy - dy * 0.26); ctx.lineTo(cx + dx * 0.22, cy + dy * 0.22);
          ctx.moveTo(cx + dx * 0.02 - dy * 0.18, cy + dy * 0.02 - dx * 0.18); ctx.lineTo(cx + dx * 0.24, cy + dy * 0.24); ctx.lineTo(cx + dx * 0.02 + dy * 0.18, cy + dy * 0.02 + dx * 0.18); ctx.stroke(); ctx.lineCap = 'butt';
        }
      }
      const first = g.cells[0];
      if (g.text && first) this.label(g.text, first.x + first.w / 2, first.y - 0.4, 0.3, pal.text, { align: 'center', plate: g.ok ? 'rgba(30,64,120,0.95)' : 'rgba(127,29,29,0.95)', min: 10, max: 13 });
    }
    const dr = st.drag;
    if (dr) {
      const box = S.dropBox!;
      ctx.strokeStyle = dr.ok ? pal.ok : pal.warn; ctx.lineWidth = 0.09; ctx.setLineDash(dr.ok ? [] : [0.16, 0.12]);
      rr(ctx, box.x + 0.03, box.y + 0.03, box.w - 0.06, box.h - 0.06, 0.2); ctx.stroke(); ctx.setLineDash([]);
      const t = st.tickets.find((q) => q.ticketId === dr.ticketId);
      /* what is being carried: the ticket's own token, lifted (larger, its shadow cast below it) and leaning the way
         it goes; for less motion, its shadow only */
      const still = stillMotion(), size = (this.heldSize || HELD_SIZE) * (still ? 1 : LIFT), lean = still ? 0 : tilt(this.held?.vx ?? 0);
      const held = t?.info?.type ?? '', sprite = tokenSprite(held, TYPE_COLORS[held] ?? NO_TYPE, size * this.cam.z * this.dpr);
      ctx.save(); ctx.translate(dr.x, dr.y); ctx.rotate(lean);
      /* its shadow has its shape (a hammer casts a hammer), cast down and to the right */
      const ox = size * 0.14, oy = size * 0.2, shade = sprite && silhouette(sprite);
      if (sprite) {
        const w = sprite.width / (this.cam.z * this.dpr);
        if (shade) { ctx.globalAlpha = 0.3; ctx.drawImage(shade, -w / 2 + ox, -w / 2 + oy, w, w); ctx.globalAlpha = 1; }
        ctx.drawImage(sprite, -w / 2, -w / 2, w, w);
      }
      if (!sprite || !shade) { ctx.fillStyle = 'rgba(0,0,0,0.28)'; rr(ctx, -size / 2 + ox, -size / 2 + oy, size, size, size * 0.22); ctx.fill(); }
      if (!sprite) { rr(ctx, -size / 2, -size / 2, size, size, size * 0.22); ctx.fillStyle = TYPE_COLORS[held] ?? NO_TYPE; ctx.fill(); }
      ctx.restore();
      this.label(dr.text, dr.x, dr.y - 0.75, 0.3, pal.text, { align: 'center', plate: dr.ok ? 'rgba(20,83,45,0.95)' : 'rgba(120,53,15,0.95)', min: 10, max: 13 });
    }
  }

  /**
   * Where an arm on that tile, pointing that way, takes from and drops on: the tile behind it in the frame's blue,
   * dashed, the tile in front of it in green, each with its name. So an arm is not put down the wrong way round.
   */
  protected armWay(w: ArmWay, pal: Palette, wordsOnly = false): void {
    const ctx = this.ctx, { x, y, dir, turn, idle, shut, takes, drops } = w, dx = DX[dir as 0], dy = DY[dir as 0];
    const tile = (tx: number, ty: number, color: string, dashed: boolean) => {
      ctx.fillStyle = color; ctx.globalAlpha = 0.16; rr(ctx, tx + 0.06, ty + 0.06, 0.88, 0.88, 0.16); ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 0.06; if (dashed) ctx.setLineDash([0.14, 0.1]); ctx.stroke(); ctx.setLineDash([]);
    };
    const sx = x - dx, sy = y - dy, tx = x + dx, ty = y + dy, red = 'rgba(69,10,10,0.95)', pink = '#fecaca';
    if (!wordsOnly) { tile(sx, sy, idle ? pal.danger : PICK, true); tile(tx, ty, shut ? pal.danger : pal.ok, false); }
    const o = { mono: true, weight: 700, min: 9, max: 11 } as const;
    const blue = { ...o, plate: idle ? red : 'rgba(23,37,84,0.95)' }, green = { ...o, plate: shut ? red : 'rgba(5,46,22,0.95)' };
    if (dy === 0) {
      /* side by side over the arm, each on its own side of it */
      this.label(takes, x + 0.5 - dx * 0.1, y - 0.34, 0.22, idle ? pink : '#bfdbfe', { ...blue, align: dx > 0 ? 'right' : 'left' });
      this.label(drops, x + 0.5 + dx * 0.1, y - 0.34, 0.22, shut ? pink : '#bbf7d0', { ...green, align: dx > 0 ? 'left' : 'right' });
      if (turn) this.label('right click · turn', x + 0.5, y + 1.34, 0.2, pal.text2, { ...o, align: 'center', plate: 'rgba(9,9,11,0.84)' });
    } else {
      /* one above the other, to the right of the tiles they name */
      this.label(takes, x + 1.16, sy + 0.5, 0.22, idle ? pink : '#bfdbfe', blue);
      this.label(drops, x + 1.16, ty + 0.5, 0.22, shut ? pink : '#bbf7d0', green);
      if (turn) this.label('right click · turn', x - 0.16, y + 0.5, 0.2, pal.text2, { ...o, align: 'right', plate: 'rgba(9,9,11,0.84)' });
    }
  }


  // ---------- minimap ----------
  minimap(c: CanvasRenderingContext2D, frame: MiniFrame, st: ViewState, scene: SceneLookup, on: Surface): void {
    this.on = on;
    const { w, h, dpr: d, s, ox, oy, floor: F } = frame, L = st.layout, pal = this.palette();
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    const step = MAJOR * s;
    if (step >= 6) {
      c.strokeStyle = pal.light ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)'; c.lineWidth = 1; c.beginPath();
      for (let x = ((ox % step) + step) % step; x < w; x += step) { c.moveTo(Math.round(x) + 0.5, 0); c.lineTo(Math.round(x) + 0.5, h); }
      for (let y = ((oy % step) + step) % step; y < h; y += step) { c.moveTo(0, Math.round(y) + 0.5); c.lineTo(w, Math.round(y) + 0.5); }
      c.stroke();
    }
    c.fillStyle = pal.floor; c.fillRect(ox + F.x * s, oy + F.y * s, F.w * s, F.h * s);
    c.strokeStyle = pal.edge; c.lineWidth = 1; c.strokeRect(Math.round(ox + F.x * s) + 0.5, Math.round(oy + F.y * s) + 0.5, Math.round(F.w * s) - 1, Math.round(F.h * s) - 1);
    /* the areas, faint, under the machines */
    for (const a of L.machines) if (a.kind === 'area') { c.globalAlpha = st.lens ? 0.12 : 0.28; c.fillStyle = a.color; c.fillRect(ox + a.x * s, oy + a.y * s, a.w * s, a.h * s); }
    c.globalAlpha = 1;
    /* under a layer, a station or a zone takes the colour of its reading, and the rest goes grey */
    const lens = st.lens, heat = (id: string): string | null => { if (!lens) return null; const v = lens.values.get(id) ?? 0; if (!(lens.max > 0 && v > 0)) return null; return `hsl(${Math.round(52 - 52 * Math.sqrt(v / lens.max))}, 95%, 52%)`; };
    for (const m of L.machines) {
      if (m.kind === 'label' || m.kind === 'area') continue;
      const hot = lens && (m.kind === 'station' || m.kind === 'zone') ? heat(m.id) : null;
      c.globalAlpha = lens && !hot ? 0.45 : 1;
      c.fillStyle = hot ?? (lens ? pal.edge : m.kind === 'belt' && m.fast ? pal.fast : m.kind === 'belt' || m.kind === 'bridge' ? pal.edge : m.kind === 'arm' ? armColor(m, { plain: pal.text2, sorts: pal.text2 }) : m.kind === 'exit' ? (exitStatus(m) === 'cancelled' ? pal.text3 : pal.ok) : m.kind === 'zone' ? (m.inbound ? pal.accent : pal.text3) : m.kind === 'teleporter' ? portColor(m, (id) => scene.machine(id) ?? undefined, st.far) : m.kind === 'desk' ? DESK_COLOR : m.kind === 'webhook' ? WEBHOOK_COLOR : m.kind === 'github' ? GITHUB_COLOR : m.kind === 'intake' ? SOURCE_COLORS[m.source] : m.kind === 'scheduler' ? SCHEDULER_COLOR : m.exec === 'human_gate' ? pal.warn : kindOf(m) ? mix(KIND_LOOK[kindOf(m)!].hue, pal.body, 0.35) : pal.text2);
      c.fillRect(ox + m.x * s, oy + m.y * s, Math.max(1, m.w * s), Math.max(1, m.h * s));
    }
    c.globalAlpha = 1;
    for (const t of st.tickets) {
      const q = scene.shown.get(t.ticketId); if (!q) continue;
      if (st.dim?.has(t.ticketId)) { c.fillStyle = pal.text3; c.fillRect(ox + q.x * s - 0.5, oy + q.y * s - 0.5, 1.5, 1.5); continue; }
      const hot = !!humanCall(t) || t.phase === 'loose', big = hot || !!st.found?.has(t.ticketId) || t.info?.favorite === true;
      /* a ticket that has just started to wait stands out a little more while its ping runs */
      const size = st.pings?.has(t.ticketId) ? 6 : big ? 4 : 2;
      c.fillStyle = hot ? pal.warn : TYPE_COLORS[t.info?.type ?? ''] ?? '#8b949e';
      c.fillRect(ox + q.x * s - size / 2, oy + q.y * s - size / 2, size, size);
      if (st.found?.has(t.ticketId)) { c.strokeStyle = pal.text; c.lineWidth = 1; c.strokeRect(ox + q.x * s - 3.5, oy + q.y * s - 3.5, 7, 7); }
    }
    if (st.pings) this.pings(c, st, scene, s, ox, oy, pal);
    if (frame.view !== false) this.viewFrame(c, s, ox, oy, pal);
  }
  /** The rings of the pings that run, over the tickets and under the view's frame: red for a failed run, else the warning's colour. */
  protected pings(c: CanvasRenderingContext2D, st: ViewState, scene: SceneLookup, s: number, ox: number, oy: number, pal: Palette): void {
    c.lineWidth = 1.5;
    for (const t of st.tickets) {
      const ping = st.pings?.get(t.ticketId), q = ping && scene.shown.get(t.ticketId);
      /* a ticket greyed by a filter, or not on the map, does not call the eye */
      if (!ping || !q || st.dim?.has(t.ticketId)) continue;
      c.strokeStyle = humanCall(t) === 'failed' ? pal.danger : pal.warn;
      for (const ring of ping.rings) {
        c.globalAlpha = ring.alpha; c.beginPath(); c.arc(ox + q.x * s, oy + q.y * s, ring.r, 0, Math.PI * 2); c.stroke();
      }
    }
    c.globalAlpha = 1;
  }
  /** What the view shows, framed on the minimap. */
  protected viewFrame(c: CanvasRenderingContext2D, s: number, ox: number, oy: number, pal: Palette): void {
    const hw = this.w / 2 / this.cam.z, hh = this.h / 2 / this.cam.z;
    c.strokeStyle = pal.text; c.lineWidth = 1; c.strokeRect(ox + (this.cam.x - hw) * s, oy + (this.cam.y - hh) * s, hw * 2 * s, hh * 2 * s);
  }}
