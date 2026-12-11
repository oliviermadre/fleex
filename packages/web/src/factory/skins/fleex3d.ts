/**
 * The 3D skin: the floor built in three.js, the cartoon factory of the 3D mock-up (`docs/factory/`), seen through a
 * camera that turns round it and tilts over it (`../eye.ts`).
 *
 * It is a skin like the others (`skin.ts`): it paints only, at the places and times the scene gives it, which are the
 * server's (`../pace.ts`). The world (`three/world.ts`) builds each machine from what the scene says of it and puts
 * each crate where the scene puts its ticket; its own clock moves nothing a ticket waits for.
 *
 * The view sees the floor through that camera as soon as the world is there (`eye`): a click finds what is seen under
 * the pointer, a drag of the floor moves it under the hand, a frame dragged over the floor lies on it. What the Fleex
 * skin draws over the floor (the selection, the frame, what is being placed, an arm's way, a lens's readings) is drawn
 * here too, by the same code, on a pen that lays it on the floor in perspective (`Laid`); the names and the marks of the
 * tickets (selected, found, a question, a failure, a run) stand over their crates.
 *
 * three.js is loaded the first time the skin paints (`ready`); until then, and in a browser without WebGL, the floor
 * is the Fleex skin's, flat.
 */
import { fades, levelOf, tagShown, type Level } from '../zoomLevel';
import { armColor } from '../armRules';
import { basis, onPlane, project, scaleAt, type Basis, type EyeCam } from '../eye';
import type { Placed, Scene } from '../scene';
import type { MachineSpec } from '../types';
import type { ViewState } from '../renderer';
import { getSky, hourOf, type Sky } from '../sky';
import { FleexSkin, PICK, STAR, TYPE_COLORS, type Palette } from './fleex';
import { refOf } from '../items';
import { tokenSprite } from '../ticketToken';
import { fanAt, fanRadius, pinsOf, unplaced, type PinIn } from '../mapPins';
import { signBg, signOf } from '../signs';
import { LIGHT_COLOR, lightOf } from '../ticketLight';
import { needsHuman, type FactoryTicket } from '../types';
import type { Piece, SkinEye, Surface } from './skin';
import type { World } from './three/world';
import { EDGE, OPEN_MS, openWidth, plateX } from './nameplate';

/** A sign holds as many characters; past them a name is cut, but on the sign of a machine under the pointer or selected. */
const SIGN_CHARS = 28;

/** The world, once three.js is loaded: one module for every 3D skin of the page. */
let loading: Promise<typeof import('./three/world') | null> | null = null;
function load(): Promise<typeof import('./three/world') | null> {
  loading ??= import('./three/world').then((w) => (w.canPaint() ? w : null)).catch(() => null);
  return loading;
}

/** How high over the floor what is drawn on it is laid: over the plinths, under the crates. */
const LAID_H = 0.14;

/**
 * A pen that draws on the floor seen in perspective: given points of the floor (as the Fleex skin draws, in tiles),
 * it draws where they are seen, at a height. Straight lines stay straight in perspective, so a rectangle is drawn by
 * its corners; a curve is drawn in short lines. Widths and dashes, given in tiles, are as wide as a tile is seen
 * where the path starts. Everything else is the canvas's own.
 */
class Laid {
  private path0: { x: number; y: number } | null = null;
  private cur: { x: number; y: number } | null = null;
  private lw = 1;
  private dash: number[] = [];
  h = LAID_H;
  constructor(private readonly c: CanvasRenderingContext2D, private readonly B: Basis) {}
  private p(x: number, y: number): { x: number; y: number } { return project(this.B, x, y, this.h); }
  private k(): number { const a = this.path0 ?? { x: this.B.ex, y: this.B.ey }; return scaleAt(this.B, a.x, a.y, this.h); }
  private to(x: number, y: number): void { const q = this.p(x, y); if (!this.cur) { this.c.moveTo(q.x, q.y); this.path0 ??= { x, y }; } else this.c.lineTo(q.x, q.y); this.cur = { x, y }; }
  beginPath(): void { this.c.beginPath(); this.path0 = null; this.cur = null; }
  moveTo(x: number, y: number): void { const q = this.p(x, y); this.c.moveTo(q.x, q.y); this.path0 ??= { x, y }; this.cur = { x, y }; }
  lineTo(x: number, y: number): void { if (!this.cur) { this.moveTo(x, y); return; } const q = this.p(x, y); this.c.lineTo(q.x, q.y); this.cur = { x, y }; }
  closePath(): void { this.c.closePath(); }
  rect(x: number, y: number, w: number, h: number): void { this.cur = null; this.to(x, y); this.to(x + w, y); this.to(x + w, y + h); this.to(x, y + h); this.c.closePath(); this.cur = null; }
  roundRect(x: number, y: number, w: number, h: number, r: number | number[] = 0): void {
    const q = Math.max(0, Math.min(typeof r === 'number' ? r : r[0] ?? 0, Math.abs(w) / 2, Math.abs(h) / 2));
    this.cur = null;
    const corner = (cx: number, cy: number, a0: number) => { for (let i = 0; i <= 4; i++) { const a = a0 + (i / 4) * (Math.PI / 2); this.to(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } };
    corner(x + w - q, y + q, -Math.PI / 2); corner(x + w - q, y + h - q, 0); corner(x + q, y + h - q, Math.PI / 2); corner(x + q, y + q, Math.PI);
    this.c.closePath(); this.cur = null;
  }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw = false): void {
    let span = a1 - a0;
    if (ccw) { if (span > 0) span -= Math.PI * 2; } else if (span < 0) span += Math.PI * 2;
    span = Math.max(-Math.PI * 2, Math.min(Math.PI * 2, span));
    const n = Math.max(6, Math.ceil(Math.abs(span) / (Math.PI / 16)));
    for (let i = 0; i <= n; i++) { const a = a0 + (span * i) / n; this.to(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void {
    const p0 = this.cur ?? { x: x1, y: y1 };
    const ax = p0.x - x1, ay = p0.y - y1, bx = x2 - x1, by = y2 - y1, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (!la || !lb || r <= 0) { this.lineTo(x1, y1); return; }
    const th = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)))), t = Math.min(r / Math.tan(th / 2), la, lb);
    const t1 = { x: x1 + (ax / la) * t, y: y1 + (ay / la) * t }, t2 = { x: x1 + (bx / lb) * t, y: y1 + (by / lb) * t };
    this.lineTo(t1.x, t1.y); this.quadraticCurveTo(x1, y1, t2.x, t2.y);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    const p0 = this.cur ?? { x: cx, y: cy };
    for (let i = 1; i <= 8; i++) { const u = i / 8, v = 1 - u; this.to(v * v * p0.x + 2 * v * u * cx + u * u * x, v * v * p0.y + 2 * v * u * cy + u * u * y); }
  }
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void {
    const p0 = this.cur ?? { x: c1x, y: c1y };
    for (let i = 1; i <= 12; i++) { const u = i / 12, v = 1 - u; this.to(v * v * v * p0.x + 3 * v * v * u * c1x + 3 * v * u * u * c2x + u * u * u * x, v * v * v * p0.y + 3 * v * v * u * c1y + 3 * v * u * u * c2y + u * u * u * y); }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, a0: number, a1: number): void {
    const n = 32;
    for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, ex = Math.cos(a) * rx, ey = Math.sin(a) * ry; this.to(cx + ex * Math.cos(rot) - ey * Math.sin(rot), cy + ex * Math.sin(rot) + ey * Math.cos(rot)); }
  }
  fill(): void { this.c.fill(); }
  stroke(): void { const k = this.k(); this.c.lineWidth = Math.max(1, this.lw * k); this.c.setLineDash(this.dash.map((d) => d * k)); this.c.stroke(); }
  fillRect(x: number, y: number, w: number, h: number): void { this.beginPath(); this.rect(x, y, w, h); this.fill(); }
  strokeRect(x: number, y: number, w: number, h: number): void { this.beginPath(); this.rect(x, y, w, h); this.stroke(); }
  set lineWidth(v: number) { this.lw = v; }
  get lineWidth(): number { return this.lw; }
  setLineDash(d: number[]): void { this.dash = d; }
  getLineDash(): number[] { return this.dash; }
  drawImage(img: CanvasImageSource, x: number, y: number, w?: number, h?: number): void {
    if (w == null || h == null) return;
    const q = this.p(x + w / 2, y + h / 2), k = scaleAt(this.B, x + w / 2, y + h / 2, this.h);
    this.c.drawImage(img, q.x - (w * k) / 2, q.y - (h * k) / 2, w * k, h * k);
  }
  fillText(t: string, x: number, y: number): void { const q = this.p(x, y); this.c.fillText(t, q.x, q.y); }
  /* the floor's transform is the pen's: what would set another is let be */
  setTransform(): void { /* kept */ }
  translate(): void { /* kept */ }
  scale(): void { /* kept */ }
  rotate(): void { /* kept */ }
  /** The canvas this pen draws on, every other thing passed through. */
  static on(c: CanvasRenderingContext2D, B: Basis): { pen: Laid; ctx: CanvasRenderingContext2D } {
    const pen = new Laid(c, B);
    const ctx = new Proxy(c, {
      get(target, k) { if (k in pen) { const v = (pen as unknown as Record<string | symbol, unknown>)[k]; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(pen) : v; } const v = Reflect.get(target, k, target); return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v; },
      set(target, k, v) { if (k === 'lineWidth') { pen.lineWidth = v as number; return true; } return Reflect.set(target, k, v, target); },
    });
    return { pen, ctx };
  }
}

/** How long the picture of the level left takes to fade out, in milliseconds. */
const FADE_MS = 180;

export class Fleex3DSkin extends FleexSkin {
  /** How much the floor shows (`../zoomLevel.ts`): the level last shown, kept between frames for the hysteresis. */
  level: Level | null = null;
  /** The picture of the level left, fading out over the new one since `fadeT0`. */
  private fadeCv: HTMLCanvasElement | null = null;
  private fadeT0: number | null = null;
  /** The camera of the last frame: the picture left at a change of level is seen from it (the map straightens the camera). */
  private lastCam: EyeCam | null = null;
  override readonly id: string = 'fleex-3d';
  /** Its stations are crates: no run sweep nor run clock (`FleexSkin.runMarks`). */
  protected override runMarks = false;
  /** Its names are cut as they always were, never shrunk first (`FleexSkin.shrinkFloor`): the shrinking is Fleex 2D's. */
  protected override shrinkFloor = 1;
  /** Nor the end of a run over them (`FleexSkin.finishMarks`). */
  protected override finishMarks = false;
  private world: World | null = null;
  /** three.js is loaded, the world built (or the skin stays flat for good: no WebGL). */
  readonly ready: Promise<void>;
  /** What the view asks of a skin seen through a camera, once the world is there. */
  private readonly asked: SkinEye = {
    heightOf: (m) => this.world?.heightOf(m) ?? 0,
    seat: (id) => this.world?.seat(id) ?? null,
    lampAt: (m) => this.world?.lampAt(m) ?? null,
    cupHeight: (a) => this.world?.cupHeight(a) ?? 1,
    pinAt: (sx, sy) => {
      if (this.level !== 'map') return null;
      for (let i = this.pins.length - 1; i >= 0; i--) { const q = this.pins[i]!; if (Math.hypot(q.sx - sx, q.sy - sy) <= q.r + 4) return { ids: q.ids, key: q.key }; }
      return null;
    },
  };
  /** At the map: the pins painted at the last frame, where on the screen and how large, for the pointer (`pinAt`). */
  private pins: { key: string; ids: string[]; sx: number; sy: number; r: number }[] = [];
  /** At the map: where each ticket's pin was painted, for its name. */
  private pinOf = new Map<string, { x: number; y: number }>();
  /** The camera at this frame, and the pen laid on the floor while the Fleex skin's overlays are drawn. */
  private B: Basis | null = null;
  private pen: Laid | null = null;
  /** The hour and the lights, when set for this skin alone (the pictures of `shots/`); else the page's (`sky.ts`). */
  sky: Sky | null = null;

  constructor() {
    super();
    this.ready = load().then((w) => { if (w) this.world = new w.World(); });
  }

  get eye(): SkinEye | null { return this.world ? this.asked : null; }
  /** Painted straight, every frame: the world is one picture. */
  override get layered(): boolean { return false; }

  private camOf(on: Surface): EyeCam { return { x: on.cam.x, y: on.cam.y, z: on.cam.z, yaw: on.cam.yaw ?? 0, tilt: on.cam.tilt ?? 0.9 }; }

  override ground(on: Surface, S: Scene, st: ViewState): void {
    const w = this.world;
    if (!w) { super.ground(on, S, st); return; }
    this.clockNow = S.clock; this.on = on; this.turn = S.turn;
    this.track(st);
    /* robots work, pads swirl, lights pulse: the floor is drawn often enough for them, unless it stands still */
    this.animated = !st.halted;
    const cam = this.camOf(on);
    this.B = basis(cam, on.w, on.h);
    const sky = this.sky ?? getSky(), look = { w: on.w, h: on.h, dpr: on.dpr, cam, hour: hourOf(sky), lights: sky.lights };
    /* a change of level: the picture as it was (the world still holds the last frame's level) fades out over the new one */
    const level = on.level ?? levelOf(cam.z, !!st.edit, this.level);
    if (fades(this.level, level) && !w.lifting && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const was = w.render(this.lastCam ? { ...look, cam: this.lastCam } : look);
      if (was) { const c = this.fadeCv ?? document.createElement('canvas'); c.width = on.cv.width; c.height = on.cv.height; c.getContext('2d')!.drawImage(was, 0, 0, c.width, c.height); this.fadeCv = c; this.fadeT0 = performance.now(); }
    }
    this.level = level; this.lastCam = cam;
    w.sync(S, { level, floor: this.floorOf(st.layout), edit: !!st.edit, grid: st.grid !== false, lot: !!this.decorOpts, storey: st.storey ?? null, tint: st.floorColor ?? null });
    const cv = w.render(look);
    const ctx = on.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    if (cv) ctx.drawImage(cv, 0, 0, on.cv.width, on.cv.height);
    if (this.fadeT0 != null && this.fadeCv) {
      const a = 1 - (performance.now() - this.fadeT0) / FADE_MS;
      if (a > 0 && !w.lifting) { ctx.globalAlpha = a; ctx.drawImage(this.fadeCv, 0, 0, on.cv.width, on.cv.height); ctx.globalAlpha = 1; this.animated = true; } else this.fadeT0 = null;
    }
  }

  /** The marks of the tickets, over their crates; everything else is the world's picture. */
  override pieces(S: Scene, st: ViewState, out: Piece[]): void {
    if (!this.world) { super.pieces(S, st, out); return; }
    /* on its way to another floor, the camera is not where the marks would be drawn: they wait for it */
    if (this.world.lifting) return;
    /* at the map the pins carry what the marks say */
    if (this.level === 'map') return;
    out.push({ layer: 'overhead', depth: 0, draw: () => this.marks(S, st) });
  }

  override top(S: Scene, st: ViewState): void {
    if (!this.world || !this.B) { super.top(S, st); return; }
    if (this.world.lifting) return;
    const pal = this.palette(), on = this.on, { pen, ctx } = Laid.on(on.ctx, this.B);
    on.ctx.save(); on.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.pen = pen; this.on = Object.create(on, { ctx: { value: ctx } }) as Surface;
    try {
      if (st.lens) this.lens(st.lens, st.layout, pal);
      this.overlay(st, S, pal);
    } finally { this.on = on; this.pen = null; on.ctx.restore(); }
    this.flushLabels();
    this.armRules(S, st);
    if (this.level === 'map') this.map(S, st, pal); else { this.pins = []; this.pinOf.clear(); }
    this.names(st, S, pal);
  }

  /**
   * What each arm takes, written past its head on the side it drops on (behind it when that is a machine), at a fixed
   * size on the screen, on a plate in its colour: when the pointer is on it or it is selected, or while the arm tags
   * are on (never at rest on the map). `tagShown` decides.
   */
  private armRules(S: Scene, st: ViewState): void {
    const B = this.B; if (!B) return;
    const level = this.level ?? 'close', ctx = this.ctx;
    ctx.save(); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = `700 11px ${this.fonts.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const a of S.arms) {
      if (!a.tag || !tagShown(level, a.asked, st.armTags)) continue;
      const f = a.solidDst ? -1 : 1, both = a.solidDst && a.solidSrc;
      const q = project(B, a.bx + (both ? 0 : f * a.dx * 0.95), a.by + (both ? 0 : f * a.dy * 0.95), 0.05);
      if (q.d <= 0 || q.x < -60 || q.y < -20 || q.x > this.w + 60 || q.y > this.h + 20) continue;
      const text = a.tag.length > 26 ? a.tag.slice(0, 25) + '…' : a.tag, tw = ctx.measureText(text).width + 12, y = both ? q.y - 16 : q.y;
      this.plate(ctx, q.x - tw / 2, y - 9, tw, 18, 4); ctx.fillStyle = signBg(armColor(a.m, { plain: '#9ca3af', sorts: '#e9b23c' })); ctx.fill();
      if (a.asked) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.fillStyle = '#ffffff'; ctx.fillText(text, q.x, y + 0.5);
    }
    ctx.restore();
  }

  /**
   * The map (`../zoomLevel.ts`): over the flat footprints, each box's name and the tickets as pins, both of a fixed size
   * on the screen; the tickets at rest in one box together in one pin with their count (`../mapPins.ts`), the list of
   * their titles beside it when the pointer is on it.
   */
  private map(S: Scene, st: ViewState, pal: Palette): void {
    const B = this.B, w = this.world;
    if (!B || !w) return;
    const ctx = this.ctx, sans = this.fonts.sans;
    ctx.save(); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    /* the names of the boxes, on their north edge */
    ctx.font = `700 12px ${sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    /* the sign of a machine under the pointer or selected opens to its whole name (`nameplate.ts`), over the others */
    const open: { sg: NonNullable<ReturnType<typeof signOf>>; x: number; y: number; id: string }[] = [];
    /* `w`: the width of a sign that opens, the whole name clipped to it */
    const sign = (sg: NonNullable<ReturnType<typeof signOf>>, x: number, y: number, tw: number, text: string, w?: number): void => {
      ctx.save();
      this.plate(ctx, w == null ? x - tw / 2 : plateX(x, 'center', w, this.w), y - 10, w ?? tw, 20, 5);
      if (sg.kind === 'zone') { ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = sg.color; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#18181b'; }
      else { ctx.fillStyle = signBg(sg.color); ctx.fill(); ctx.fillStyle = '#ffffff'; }
      if (w != null) { ctx.clip(); x = plateX(x, 'center', tw, this.w) + tw / 2; }
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    };
    for (const v of S.boxes) {
      const sg = signOf(v); if (!sg) continue;
      const q = project(B, v.m.x + v.m.w / 2, v.m.y, 0.05); if (q.d <= 0) continue;
      if (sg.text.length > SIGN_CHARS && this.unfold.includes(v.m.id)) { open.push({ sg, x: q.x, y: q.y, id: v.m.id }); continue; }
      const text = sg.text.length > SIGN_CHARS ? sg.text.slice(0, SIGN_CHARS - 1) + '…' : sg.text;
      sign(sg, q.x, q.y, ctx.measureText(text).width + 14, text);
    }
    const now = performance.now(), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const o of open.sort((a, b) => this.unfold.indexOf(a.id) - this.unfold.indexOf(b.id))) {
      let text = o.sg.text;
      const most = this.w - 2 * EDGE, cut = ctx.measureText(text.slice(0, SIGN_CHARS - 1) + '…').width + 14;
      while (text.length > 1 && ctx.measureText(text).width + 14 > most) text = text.slice(0, -2) + '…';
      const tw = ctx.measureText(text).width + 14, since = now - this.openedAt(o.id, now);
      if (!still && since < OPEN_MS) this.unfolding = true;
      sign(o.sg, o.x, o.y, tw, text, openWidth(Math.min(cut, tw), tw, since, still));
    }
    /* the tickets: where each is held at rest, or on the move */
    const ins: PinIn[] = [], byId = new Map<string, Placed>();
    const add = (p: Placed, box: string | null) => {
      const id = p.t.ticketId, at = w.seat(id) ?? { x: p.x, y: p.y };
      byId.set(id, p);
      ins.push({ id, box: p.dragging ? null : box, x: at.x, y: at.y, alone: !!needsHuman(p.t) || p.found || !!st.named?.has(id), selected: p.selected });
    };
    for (const b of S.belts) { for (const r of b.riders) add(r, null); if (b.toll?.carried) add(b.toll.carried, null); }
    for (const b of S.bridges) for (const r of b.riders) add(r, null);
    for (const a of S.arms) if (a.carried) add(a.carried, null);
    for (const p of S.loose) add(p, null);
    for (const v of S.boxes) {
      const id = v.m.id, all: Placed[] = [];
      if (v.kind === 'station') { for (const p of v.places) if (p.t) all.push(p.t); all.push(...v.deciding, ...v.stuck, ...v.aside); for (const q of v.quays) all.push(...q.line); }
      else if (v.kind === 'status') { for (const p of v.slots) if (p.t) all.push(p.t); all.push(...v.out); for (const q of v.quays) all.push(...q.line); }
      else if (v.kind === 'zone' || v.kind === 'dock') { all.push(...v.held); for (const q of v.quays) all.push(...q.line); }
      else if (v.kind === 'port' && v.held) all.push(v.held);
      for (const p of all) add(p, id);
    }
    const boxOf = new Map(S.boxes.map((v) => [v.m.id, v.m]));
    /* what a box holds past the room the scene draws it in is on the map too: in its count, and alone if it must show */
    for (const t of unplaced(st.tickets, new Set(byId.keys()), new Set(boxOf.keys()))) {
      const m = boxOf.get(t.machineId!)!, id = t.ticketId, selected = st.selTicket === id || !!st.selTickets?.has(id);
      add({ t, x: m.x + m.w / 2, y: m.y + m.h / 2, s: 0, mark: null, dragging: false, picked: !!st.pickTickets?.has(id), selected, found: !!st.found?.has(id), dim: !!st.dim?.has(id) && !selected, call: null } as unknown as Placed, m.id);
    }
    const pins = pinsOf(ins, (b) => { const m = boxOf.get(b)!; return { x: m.x + m.w / 2, y: m.y + m.h / 2 }; });
    this.pins = []; this.pinOf.clear();
    for (const q of pins) {
      const c = project(B, q.x, q.y, 0.05); if (c.d <= 0) continue;
      let x = c.x, y = c.y;
      if (q.fan != null && q.box) {
        const o = fanAt(q.fan.i, q.fan.n), R = fanRadius(q.fan.n, 26); x += o.dx * R; y += o.dy * R;
        ctx.strokeStyle = pal.light ? 'rgba(24,24,27,0.5)' : 'rgba(244,244,245,0.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(x, y); ctx.stroke();
      }
      if (x < -30 || y < -30 || x > this.w + 30 || y > this.h + 30) continue;
      const many = q.ids.length > 1, r = 13;
      if (many) {
        /* several together: a neutral ring and how many */
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#71717a'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#18181b'; ctx.font = `800 13px ${sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(q.ids.length), x, y + 0.5);
      } else {
        /* one ticket: Fleex's icon of its type, as everywhere else, in a chip edged in the colour of its state */
        const p = byId.get(q.ids[0]!)!, t = p.t, type = t.info?.type ?? (t.item ? `src:${t.item.source}` : '');
        ctx.globalAlpha = p.dim ? 0.35 : 1;
        this.plate(ctx, x - r, y - r, r * 2, r * 2, 6); ctx.fillStyle = '#ffffff'; ctx.fill();
        ctx.strokeStyle = LIGHT_COLOR[lightOf(t)]; ctx.lineWidth = 2.5; ctx.stroke();
        const sp = tokenSprite(type, TYPE_COLORS[t.info?.type ?? ''] ?? '#8b949e', 17 * this.dpr);
        if (sp) { const sw = sp.width / this.dpr; ctx.drawImage(sp, x - sw / 2, y - sw / 2, sw, sw); }
        const edge = (g: number) => { this.plate(ctx, x - r - g, y - r - g, (r + g) * 2, (r + g) * 2, 6 + g); };
        if (p.found) { ctx.strokeStyle = pal.accent; ctx.lineWidth = 2.5; edge(4); ctx.stroke(); }
        if (p.selected) { ctx.strokeStyle = pal.light ? '#18181b' : '#ffffff'; ctx.lineWidth = 3; edge(5); ctx.stroke(); ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.5; ctx.stroke(); }
        if (p.picked) { ctx.strokeStyle = PICK; ctx.lineWidth = 2; edge(3); ctx.stroke(); }
        if (t.info?.favorite) { ctx.fillStyle = STAR; this.star(ctx, x + r, y - r, 4); }
        ctx.globalAlpha = 1;
      }
      this.pins.push({ key: q.key, ids: q.ids, sx: x, sy: y, r });
      for (const id of q.ids) this.pinOf.set(id, { x, y });
    }
    /* the titles of the tickets of the pin of several the pointer is on, beside it */
    const hov = st.hoverPin ? this.pins.find((q) => q.key === st.hoverPin) : null;
    if (hov) {
      const NS = this.nameSize(), LH = 15, PAD = 6, MAX = 8, lines = hov.ids.slice(0, MAX).map((id) => { const t = byId.get(id)?.t; return { t, text: t?.info ? `${refOf(t.info)} ${t.info.title}` : t?.item ? t.item.source : id }; });
      const more = hov.ids.length - lines.length;
      ctx.font = `500 ${NS}px ${sans}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const tw = Math.min(260, Math.max(...lines.map((l) => ctx.measureText(l.text).width), more > 0 ? ctx.measureText(`+${more} more`).width : 0)) + PAD * 2 + 13;
      const bh = (lines.length + (more > 0 ? 1 : 0)) * LH + PAD * 2, bx = Math.min(hov.sx + hov.r + 8, this.w - tw - 4), by = Math.max(4, Math.min(hov.sy - bh / 2, this.h - bh - 4));
      this.plate(ctx, bx, by, tw, bh, 5); ctx.fillStyle = pal.light ? 'rgba(255,255,255,0.96)' : 'rgba(9,9,11,0.94)'; ctx.fill();
      ctx.strokeStyle = pal.light ? 'rgba(24,24,27,0.28)' : 'rgba(244,244,245,0.18)'; ctx.lineWidth = 1; ctx.stroke();
      lines.forEach((l, i) => {
        const y = by + PAD + i * LH + LH / 2;
        this.plate(ctx, bx + PAD, y - 4, 8, 8, 2); ctx.fillStyle = TYPE_COLORS[l.t?.info?.type ?? ''] ?? '#8b949e'; ctx.fill();
        ctx.fillStyle = pal.light ? 'rgba(24,24,27,0.88)' : 'rgba(244,244,245,0.88)';
        let text = l.text; const room = tw - PAD * 2 - 13; while (text.length > 1 && ctx.measureText(text).width > room) text = text.slice(0, -2) + '…';
        ctx.fillText(text, bx + PAD + 13, y + 0.5);
      });
      if (more > 0) { ctx.fillStyle = pal.light ? 'rgba(24,24,27,0.6)' : 'rgba(244,244,245,0.55)'; ctx.fillText(`+${more} more`, bx + PAD + 13, by + PAD + lines.length * LH + LH / 2 + 0.5); }
    }
    ctx.restore();
  }

  /** A word asked for over the floor: written where that point is seen, as large as a tile is seen there. */
  protected override label(text: string, wx: number, wy: number, size: number, color: string, opts: Parameters<FleexSkin['label']>[5] = {}): void {
    const B = this.B;
    if (!this.world || !B) { super.label(text, wx, wy, size, color, opts); return; }
    const h = this.pen?.h ?? LAID_H, q = project(B, wx, wy, h), z = this.cam.z, k = scaleAt(B, wx, wy, h);
    if (q.d <= 0) return;
    super.label(text, (q.x - this.w / 2) / z + this.cam.x, (q.y - this.h / 2) / z + this.cam.y, (size * k) / z, color, opts);
  }

  /**
   * Names over the tickets, seen through the camera: each box stands over what it names, on a stem, as if it hung in
   * the air above the crates; boxes too close on the screen become one that lists them. Drawn from the farthest to
   * the nearest, so a ticket in front has its name in front.
   */
  protected override names(st: ViewState, S: Scene, pal: Palette): void {
    const B = this.B, w = this.world;
    if (!w || !B) { super.names(st, S, pal); return; }
    const STEM = 0.9, LH = 15, PAD = 5, MAX = st.allNames ? 8 : 6, MAXW = 230, ctx = this.ctx, NS = this.nameSize();
    const byId = new Map<string, FactoryTicket>();
    type Tip = { id: string; text: string; x: number; y: number; foot: { x: number; y: number }; d: number };
    const tips: Tip[] = [];
    /* at the working level, every ticket that waits for you carries its title, as if it were named */
    const map = this.level === 'map';
    const named: { t: FactoryTicket; x: number; y: number }[] = map && !st.allNames ? S.named.filter((n) => n.t.ticketId === st.selTicket) : [...S.named];
    if (this.level === 'working' || map) {
      const has = new Set(named.map((n) => n.t.ticketId));
      for (const t of st.tickets) { const s = !has.has(t.ticketId) && t.info && needsHuman(t) ? w.seat(t.ticketId) : null; if (s) named.push({ t, x: s.x, y: s.y }); }
    }
    for (const { t, x, y } of named) {
      byId.set(t.ticketId, t);
      const s = w.seat(t.ticketId), sx = s?.x ?? x, sy = s?.y ?? y, h = s?.h ?? 0.2, pin = map ? this.pinOf.get(t.ticketId) : null;
      if (map && !pin) continue;
      /* at the map a name stands over its pin, a fixed height over it on the screen */
      const top = pin ? { x: pin.x, y: pin.y - 26, d: 1 } : project(B, sx, sy, h + STEM), foot = pin ? { x: pin.x, y: pin.y - 12, d: 1 } : project(B, sx, sy, h);
      if (top.d <= 0 || foot.x < -200 || foot.x > this.w + 200 || foot.y < -200 || foot.y > this.h + 200) continue;
      tips.push({ id: t.ticketId, text: `${refOf(t.info)} ${t.info!.title}`, x: top.x, y: top.y, foot: { x: foot.x, y: foot.y }, d: top.d });
    }
    if (!tips.length) return;
    ctx.save(); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = `500 ${NS}px ${this.fonts.sans}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const width = (s: string) => ctx.measureText(s).width;
    const fitText = (s: string, max: number) => { if (width(s) <= max) return s; let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (width(s.slice(0, m) + '…') <= max) lo = m; else hi = m - 1; } return s.slice(0, lo) + '…'; };
    /* a box: the tickets it names, nearest first; it stands centred over them, its foot where their stems meet */
    type Box = { tips: Tip[]; x: number; y: number; w: number; h: number; ax: number; ay: number; d: number };
    const boxOf = (ts: Tip[]): Box => {
      const list = [...ts].sort((a, b) => a.d - b.d), shown = list.slice(0, MAX), more = list.length - shown.length;
      const tw = Math.min(MAXW, Math.max(...shown.map((t) => width(t.text)), more > 0 ? width(`+${more} more`) : 0)) + PAD * 2 + 13;
      const bh = (shown.length + (more > 0 ? 1 : 0)) * LH + PAD * 2;
      const ax = ts.reduce((a, t) => a + t.x, 0) / ts.length, ay = Math.min(...ts.map((t) => t.y));
      return { tips: list, x: ax - tw / 2, y: ay - bh, w: tw, h: bh, ax, ay, d: Math.min(...ts.map((t) => t.d)) };
    };
    let boxes = tips.map((t) => boxOf([t]));
    /* boxes that touch become one, until none does */
    const GAP = 4;
    for (let merged = true, n = 0; merged && n < 200; n++) {
      merged = false;
      outer: for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!, b = boxes[j]!;
        if (a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP) {
          boxes.splice(j, 1); boxes[i] = boxOf([...a.tips, ...b.tips]); merged = true; break outer;
        }
      }
    }
    /* the farthest first: what is nearer is drawn over it */
    boxes = boxes.sort((a, b) => b.d - a.d);
    const lit = pal.light;
    for (const b of boxes) {
      ctx.strokeStyle = lit ? 'rgba(24,24,27,0.45)' : 'rgba(244,244,245,0.5)'; ctx.lineWidth = 1; ctx.beginPath();
      for (const t of b.tips) { ctx.moveTo(Math.max(b.x + 6, Math.min(b.x + b.w - 6, t.foot.x)), b.y + b.h); ctx.lineTo(t.foot.x, t.foot.y); }
      ctx.stroke();
      for (const t of b.tips) { ctx.fillStyle = lit ? 'rgba(24,24,27,0.6)' : 'rgba(244,244,245,0.7)'; ctx.beginPath(); ctx.arc(t.foot.x, t.foot.y, 1.8, 0, 6.3); ctx.fill(); }
      const hot = b.tips.some((t) => st.found?.has(t.id));
      this.plate(ctx, b.x, b.y, b.w, b.h, 5); ctx.fillStyle = lit ? 'rgba(255,255,255,0.95)' : 'rgba(9,9,11,0.92)'; ctx.fill();
      ctx.strokeStyle = hot ? pal.accent : lit ? 'rgba(24,24,27,0.28)' : 'rgba(244,244,245,0.18)'; ctx.lineWidth = 1; ctx.stroke();
      const shown = b.tips.slice(0, MAX), more = b.tips.length - shown.length;
      shown.forEach((l, i) => {
        const t = byId.get(l.id), y = b.y + PAD + i * LH + LH / 2, sel = st.selTicket === l.id;
        this.plate(ctx, b.x + PAD, y - 4, 8, 8, 2); ctx.fillStyle = TYPE_COLORS[t?.info?.type ?? ''] ?? '#8b949e'; ctx.fill();
        if (t?.info?.favorite) { ctx.fillStyle = STAR; ctx.beginPath(); ctx.arc(b.x + PAD + 8, y - 4, 2.2, 0, 6.3); ctx.fill(); }
        ctx.font = `${sel ? 700 : 500} ${NS}px ${this.fonts.sans}`; ctx.fillStyle = lit ? (sel || st.found?.has(l.id) ? '#09090b' : 'rgba(24,24,27,0.86)') : sel || st.found?.has(l.id) ? '#ffffff' : 'rgba(244,244,245,0.86)';
        ctx.fillText(fitText(l.text, b.w - PAD * 2 - 13), b.x + PAD + 13, y + 0.5);
      });
      if (more > 0) { ctx.font = `500 ${NS}px ${this.fonts.sans}`; ctx.fillStyle = lit ? 'rgba(24,24,27,0.6)' : 'rgba(244,244,245,0.55)'; ctx.fillText(`+${more} more`, b.x + PAD + 13, b.y + PAD + shown.length * LH + LH / 2 + 0.5); }
    }
    ctx.restore();
  }

  /** A ticket that carries its name: over its crate. */
  protected override nameAt(id: string, x: number, y: number, lift: number): { x: number; y: number } {
    const B = this.B;
    if (!this.world || !B) return super.nameAt(id, x, y, lift);
    const s = this.world.seat(id), q = s ? project(B, s.x, s.y, s.h) : project(B, x, y, 0);
    return { x: q.x, y: q.y };
  }
  /** A machine on the screen: round the corners of its top. */
  protected override rectOnScreen(b: { x: number; y: number; w: number; h: number }, m: MachineSpec): { x: number; y: number; w: number; h: number } {
    const B = this.B;
    if (!this.world || !B) return super.rectOnScreen(b, m);
    const hh = this.world.heightOf(m), pts = [[b.x, b.y, 0], [b.x + b.w, b.y, 0], [b.x, b.y + b.h, 0], [b.x + b.w, b.y + b.h, 0], [b.x, b.y, hh], [b.x + b.w, b.y, hh], [b.x, b.y + b.h, hh], [b.x + b.w, b.y + b.h, hh]].map(([x, y, z]) => project(B, x!, y!, z!));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys);
    return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  }

  /** On the minimap: the part of the floor the camera sees, its four corners where the edges of the view fall. */
  protected override viewFrame(c: CanvasRenderingContext2D, s: number, ox: number, oy: number, pal: Palette): void {
    if (!this.world || !this.B) { super.viewFrame(c, s, ox, oy, pal); return; }
    const B = basis(this.camOf(this.on), this.w, this.h), pts = [[0, 0], [this.w, 0], [this.w, this.h], [0, this.h]].map(([x, y]) => onPlane(B, x!, y!));
    c.strokeStyle = pal.text; c.lineWidth = 1; c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(ox + p.x * s, oy + p.y * s) : c.moveTo(ox + p.x * s, oy + p.y * s)));
    c.closePath(); c.stroke();
  }

  /**
   * The marks of the tickets, over their crates: the one selected ringed, those a filter keeps ringed in the accent,
   * those a frame would take in its blue; a question or a failure in a bubble over the crate; a run turning.
   */
  private marks(S: Scene, st: ViewState): void {
    const B = this.B, world = this.world;
    if (!B || !world) return;
    const pal = this.palette(), ctx = this.ctx, all: Placed[] = [];
    for (const b of S.belts) { all.push(...b.riders); if (b.toll?.carried) all.push(b.toll.carried); }
    for (const b of S.bridges) all.push(...b.riders);
    for (const a of S.arms) if (a.carried) all.push(a.carried);
    all.push(...S.loose);
    for (const v of S.boxes) {
      if (v.kind === 'station') { for (const p of v.places) if (p.t) all.push(p.t); all.push(...v.deciding, ...v.stuck, ...v.aside); for (const q of v.quays) all.push(...q.line); }
      else if (v.kind === 'status') { for (const p of v.slots) if (p.t) all.push(p.t); all.push(...v.out); for (const q of v.quays) all.push(...q.line); }
      else if (v.kind === 'zone' || v.kind === 'dock') { all.push(...v.held); for (const q of v.quays) all.push(...q.line); }
      else if (v.kind === 'port' && v.held) all.push(v.held);
    }
    ctx.save(); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const t = this.clock;
    for (const p of all) {
      if (p.dim && !p.selected) continue;
      const s = world.seat(p.t.ticketId); if (!s) continue;
      const q = project(B, s.x, s.y, s.h), k = scaleAt(B, s.x, s.y, s.h);
      if (q.d <= 0 || q.x < -40 || q.y < -40 || q.x > this.w + 40 || q.y > this.h + 40) continue;
      const r = Math.max(7, k * 0.4);
      const ring = (color: string, width: number, rr: number) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.ellipse(q.x, q.y + r * 0.35, rr, rr * 0.62, 0, 0, Math.PI * 2); ctx.stroke(); };
      if (p.picked) ring(PICK, 2, r * 1.1);
      if (p.found) ring(pal.accent, 2.5, r * 1.2);
      if (p.selected) { ring(pal.light ? '#18181b' : '#ffffff', 3, r * 1.3); ring(pal.accent, 1.5, r * 1.3); }
      if (p.t.info?.favorite) { ctx.fillStyle = '#facc15'; this.star(ctx, q.x + r * 0.9, q.y - r * 0.5, Math.max(3, r * 0.28)); }
      /* a question, a failure: a bubble over the crate; a run: an arc that turns */
      const say = p.call ? (p.mark === 'fail' ? '!' : '?') : p.mark === 'fail' ? '!' : null;
      if (say) {
        const bx = q.x, by = q.y - Math.max(16, k * 0.55), br = Math.max(7, Math.min(14, k * 0.22));
        ctx.fillStyle = say === '!' ? pal.danger : '#f5a524'; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(bx - br * 0.35, by + br * 0.8); ctx.lineTo(bx, by + br * 1.5); ctx.lineTo(bx + br * 0.35, by + br * 0.8); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.font = `800 ${Math.round(br * 1.3)}px ${this.fonts.sans}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(say, bx, by + br * 0.05);
      } else if (p.mark === 'run') {
        const a = (t * 3) % (Math.PI * 2), rr = Math.max(5, Math.min(10, k * 0.16)), by = q.y - Math.max(12, k * 0.42);
        ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(q.x, by, rr, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#8ff7d4'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(q.x, by, rr, a, a + Math.PI * 1.2); ctx.stroke(); ctx.lineCap = 'butt';
      }
    }
    ctx.restore();
  }
  private star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    ctx.closePath(); ctx.fill();
  }
}
