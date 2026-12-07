/**
 * The floor in three.js, for the 3D skin (`../fleex3d.ts`): the hall, the belts, the machines, the arms and the
 * crates, seen through the view's camera (`../../eye.ts`). Loaded the first time that skin paints, with three.js.
 *
 * It decides no time and no place. A machine is built from what the scene says of it, and built again only when that
 * changes; at each frame it is told what the scene says moves: a crate is where the scene puts its ticket, an arm's
 * claw where the scene puts its cup, the bands of the belts run with the belts' clock (`Scene.turn`), a station's light
 * says what the scene's lamp says. What it moves by itself (a robot typing, a pad's swirl) waits for nothing and holds
 * nothing up, and follows the floor's clock (`Scene.clock`), which stops when the floor does.
 *
 * It answers the view where it shows things (`seat`, `heightOf`, `lampAt`, `cupHeight`), so that what the pointer is
 * on is what is seen there.
 */
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { hallOf } from '../../decor';
import { basis, FOV, type EyeCam } from '../../eye';
import type { ArmView, BoxView, Placed, Scene } from '../../scene';
import { LIGHT_COLOR, lightOf } from '../../ticketLight';
import { DX, DY, type FactoryLayout, type MachineSpec } from '../../types';
import { armColor } from '../../armRules';
import { armHeight, restHeight, type Level } from '../../zoomLevel';
import { WAY } from '../fleex';
import { Belts, dirAng } from './belts';
import { Hall } from './hall';
import { THREE, PI, clamp, lerp, decal, rr, fit, F, font } from './kit';
import { Lot, STOREY, type Night } from './lot';
import { keyOf, modelOf, type Model } from './machines';
import { armHue, armRig, floorWord, H, reach, TOTE, tote, type ArmRig, type Tote } from './parts';

/** What the view looks with: its size in CSS pixels, its pixel ratio and its camera; the hour it is lit at (0 to 24) and whether the hall's lights are on. */
export interface Look { w: number; h: number; dpr: number; cam: EyeCam; hour: number; lights: boolean }
/** What the world is told at each frame, besides the scene: the floor's rectangle, whether it is being built, its grid shown, the lot round the hall drawn. */
export interface Frame { /** How much is shown (`../../zoomLevel.ts`); close when not said. */ level?: Level; floor: { x: number; y: number; w: number; h: number }; edit: boolean; grid: boolean; lot: boolean; storey?: { at: number; w: number; d: number } | null; /** The floor's colour, when it has one among others: its walls are painted in it. */ tint?: string | null }
/** How long the camera takes to rise or come down to another floor of the building, in milliseconds. */
const LIFT_MS = 900;
/** The most pixels a picture is painted at: past it, it is painted smaller and stretched. */
const MAX_PIXELS = 2560 * 1600;

/** One renderer for every 3D skin of the page: a browser keeps only a few WebGL contexts (the picker shows a skin each). */
let shared: THREE.WebGLRenderer | null | false = null;
let env: THREE.Texture | null = null;
function renderer(): THREE.WebGLRenderer | null {
  if (shared === false) return null;
  if (shared) return shared;
  try {
    const cv = document.createElement('canvas');
    const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    r.setPixelRatio(1);
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    cv.addEventListener('webglcontextlost', () => { shared = null; env = null; });
    shared = r;
  } catch { shared = false; }
  return shared || null;
}
/** Whether this browser paints in WebGL at all: without it, the skin stays flat. */
export function canPaint(): boolean { return renderer() !== null; }

/** How bright the ring of an arm glows, a fast one brighter. */
const RING = 1.2, RING_FAST = 2.2;

/** How strong the shadows are: a hint of where the light comes from, never a mark over the floor. */
const SHADOW = 0.2;
const C = (h: string): THREE.Color => new THREE.Color(h);
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Where a crate is shown: on what the scene says carries it, `h` its top. */
interface Seat { x: number; y: number; h: number; box?: { r: number; d: number } }

export class World {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1000);
  private readonly hemi = new THREE.HemisphereLight('#ffffff', '#888888', 1);
  private readonly sun = new THREE.DirectionalLight('#ffffff', 3);
  private readonly hall = new Hall(this.scene);
  private readonly lot = new Lot(this.scene);
  private lotShown = false;
  private readonly tint = new THREE.Color();
  private readonly t0 = performance.now();
  /** The floor of the building shown, and the camera's way from the one shown before (`from`: how high it starts, in metres). */
  private at: number | null = null;
  private lift: { from: number; t0: number } | null = null;
  private readonly belts = new Belts(this.scene);
  private readonly decor = new THREE.Group();
  private decorKey = '';
  private readonly models = new Map<string, Model>();
  private readonly arms = new Map<string, { rig: ArmRig; key: string; cup: number; /** Its arrow on the floor, which stands for it at the working level and the map. */ way: THREE.Mesh }>();
  private readonly crates = new THREE.Group();
  private readonly totes = new Map<string, Tote>();
  private readonly spare: Tote[] = [];
  private readonly seats = new Map<string, Seat>();
  private grid: THREE.LineSegments | null = null;
  private gridKey = '';
  private layout: FactoryLayout | null = null;
  /** The level of the last sync: what arms and the pointer go by. */
  private level: Level = 'close';

  constructor() {
    this.scene.add(this.hemi, this.sun, this.sun.target, this.decor, this.crates);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
  }

  /* ---------- what the view asks ---------- */
  seat(ticketId: string): Seat | null { return this.seats.get(ticketId) ?? null; }
  heightOf(m: MachineSpec): number {
    if (m.kind === 'belt' || m.kind === 'bridge') return H.belt;
    if (m.kind === 'arm') return armHeight(this.level);
    return this.models.get(m.id)?.height ?? 0.3;
  }
  lampAt(m: MachineSpec): Seat | null { return this.models.get(m.id)?.lamp ?? null; }
  cupHeight(a: { m: MachineSpec }): number { return this.arms.get(a.m.id)?.cup ?? 1; }

  /* ---------- at each frame: the scene, as it stands ---------- */
  sync(S: Scene, f: Frame): void {
    const t = S.clock, floor = f.floor, level = f.level ?? 'close', working = level !== 'close', map = level === 'map';
    this.level = level;
    this.layout = S.layout;
    /* the hall: built again when the floor or what is built changes */
    /* in a building, the walls of every floor stand on one envelope, and the storeys under this one are drawn; not while building */
    this.lotShown = f.lot && !f.edit;
    const st = this.lotShown ? f.storey ?? null : null, env = st ? { w: st.w, d: st.d } : null, below = st?.at ?? 0;
    const hall = hallOf(S.layout, floor, 'built'), hk = `${floor.x},${floor.y},${floor.w},${floor.h}|${hall.x},${hall.y},${hall.w},${hall.h}|${env ? `${env.w}x${env.d}` : ''}|${f.tint ?? ''}`;
    if (hk !== this.hall.key) { this.hall.build({ x0: floor.x, y0: floor.y, x1: floor.x + floor.w, y1: floor.y + floor.h }, { x0: hall.x, y0: hall.y, x1: hall.x + hall.w, y1: hall.y + hall.h }, env, f.tint ?? null); this.hall.key = hk; }
    const U = this.hall.box, lk = this.lotShown ? `${U.x0},${U.y0},${U.x1},${U.y1}|${below}` : this.lot.key;
    if (lk !== this.lot.key) { this.lot.build(U, below); this.lot.key = lk; }
    this.lot.g.visible = this.lotShown; this.lot.g.position.y = -below * STOREY; this.hall.lot(this.lotShown); this.hall.plain(working);
    /* another floor of the building: the camera rises or comes down to it from the one shown before */
    const at = f.storey?.at ?? null;
    if (at != null && this.at != null && at !== this.at && this.lotShown && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.lift = { from: (this.at - at) * STOREY, t0: performance.now() };
    this.at = at;
    /* the belts */
    const bk = Belts.keyOf(S.belts, S.bridges);
    if (bk !== this.belts.key) { this.belts.build(S.belts, S.bridges); this.belts.key = bk; }
    this.belts.sync(S.turn, S.belts);
    /* the areas and labels, painted on the floor */
    this.paintDecor(S);
    /* the machines */
    const seen = new Set<string>();
    for (const v of S.boxes) {
      const k = keyOf(v, level); if (k == null) continue;
      seen.add(v.m.id);
      let md = this.models.get(v.m.id);
      if (!md || md.key !== k) { if (md) this.drop(md.g); md = modelOf(v, this.scene, level) ?? undefined; if (!md) continue; this.models.set(v.m.id, md); }
      md.sync?.(v, t);
    }
    for (const [id, md] of this.models) if (!seen.has(id)) { this.drop(md.g); this.models.delete(id); }
    /* the arms */
    this.syncArms(S, working, map);
    /* the crates: one a ticket shown, where the scene puts it, on what carries it */
    this.seats.clear();
    const used = new Set<string>();
    const put = (p: Placed, h: number, yaw = 0) => {
      const id = p.t.ticketId; used.add(id);
      let tt = this.totes.get(id);
      if (!tt) { tt = this.spare.pop() ?? tote(this.crates); this.totes.set(id, tt); }
      /* at the working level a crate is the ticket's marker: half as big again, its light on top */
      const k = clamp(p.s * 1.75, 0.5, 0.95) * (working ? 1.5 : 1);
      /* at the map a ticket is a pin painted over the floor: its crate is not drawn, but it is still where it is */
      tt.g.visible = !map; tt.g.position.set(p.x, h, p.y); tt.g.rotation.set(0, yaw, 0); tt.g.scale.setScalar(k);
      tt.set(p.t.info?.type ?? (p.t.item ? `src:${p.t.item.source}` : ''), p.t.info ? String(p.t.info.displayId) : p.t.item ? p.t.item.source.toUpperCase() : '', p.dim || p.dragging, working ? LIGHT_COLOR[lightOf(p.t)] : null);
      this.seats.set(id, { x: p.x, y: p.y, h: h + TOTE.h * k, box: { r: (TOTE.l / 2) * k, d: TOTE.h * k } });
    };
    for (const b of S.belts) for (const r of b.riders) put(r, H.belt, dirAng(b.m.dir));
    for (const b of S.bridges) for (const r of b.riders) put(r, H.belt + 0.04, 0);
    /* at the working level a box is a plain block: its crates sit on its top, whatever part of it they are in */
    for (const v of S.boxes) this.boxCrates(v, working ? (p, _h, yaw) => put(p, this.models.get(v.m.id)?.height ?? H.floor, yaw) : put);
    for (const p of S.loose) put(p, H.floor);
    /* what a toll turns aside is pushed straight across onto the side tile, on the belt (the flat skins swing it on an arm) */
    for (const b of S.belts) if (b.toll?.carried) { const k = Belts.tollPush(b), o = b.m.toll!.out; put({ ...b.toll.carried, x: b.m.x + 0.5 + DX[o]! * k, y: b.m.y + 0.5 + DY[o]! * k }, H.belt, dirAng(b.m.dir)); }
    const w = new THREE.Vector3();
    for (const a of S.arms) {
      const r = a.carried && this.arms.get(a.m.id);
      if (!r || !a.carried) continue;
      r.rig.hold.updateWorldMatrix(true, false); r.rig.hold.getWorldPosition(w);
      put({ ...a.carried, x: w.x, y: w.z }, w.y, r.rig.turret.rotation.y + PI / 2);
    }
    for (const [id, tt] of this.totes) if (!used.has(id)) { tt.g.visible = false; this.totes.delete(id); this.spare.push(tt); }
    /* the grid of build mode, on the floor */
    this.paintGrid(f.edit && f.grid, floor);
  }

  private boxCrates(v: BoxView, put: (p: Placed, h: number, yaw?: number) => void): void {
    const quays = (qs: { line: Placed[] }[]) => { for (const q of qs) for (const p of q.line) put(p, H.quay); };
    switch (v.kind) {
      case 'station':
        for (const pl of v.places) if (pl.t) put(pl.t, H.desk);
        for (const p of v.deciding) put(p, H.rack);
        for (const p of v.stuck) put(p, H.out);
        for (const p of v.aside) put(p, H.aside, PI / 2);
        quays(v.quays); break;
      case 'status':
        for (const s of v.slots) if (s.t) put(s.t, H.press);
        for (const p of v.out) put(p, H.out);
        quays(v.quays); break;
      case 'zone': for (const p of v.held) put(p, H.zone); quays(v.quays); break;
      case 'dock': for (const p of v.held) put(p, H.dock); quays(v.quays); break;
      case 'port': if (v.held) put(v.held, H.port); break;
      default: break;
    }
  }

  /** How high a crate stands on what an arm takes from or drops on. */
  private restOn(x: number, y: number): number {
    const m = this.layout?.machines.find((q) => q.kind !== 'area' && q.kind !== 'label' && x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
    if (!m) return H.floor;
    if (m.kind === 'belt' || m.kind === 'bridge') return H.belt;
    const close = m.kind === 'teleporter' ? H.port : m.kind === 'exit' ? H.exit : m.kind === 'zone' ? H.zone : H.quay;
    /* at the working level a box is a plain block: what is taken from it or dropped on it sits on its top */
    return restHeight(this.level, close, this.models.get(m.id)?.height);
  }

  /** Each arm: its claw where the scene puts its cup, as high as what it takes from and drops on, higher in between. */
  /** At the working level and the map an arm is its arrow on the floor (its rig, hidden, still says where the crate is). */
  private syncArms(S: Scene, working = false, map = false): void {
    const seen = new Set<string>();
    for (const a of S.arms) {
      seen.add(a.m.id);
      const color = armHue(a.m), k = `${a.bx},${a.by},${a.dx},${a.dy},${color},${a.tag ?? ''}`;
      let r = this.arms.get(a.m.id);
      if (!r || r.key !== k) { if (r) { this.drop(r.rig.g); this.drop(r.way); } const rig = armRig(color, this.scene); rig.g.position.set(a.bx, 0, a.by); r = { rig, key: k, cup: 1, way: this.wayOf(a) }; this.arms.set(a.m.id, r); this.armTag(a, rig); }
      this.pose(a, r);
      r.rig.g.visible = !working; r.way.visible = working;
    }
    for (const [id, r] of this.arms) if (!seen.has(id)) { this.drop(r.rig.g); this.drop(r.way); this.arms.delete(id); }
  }
  private pose(a: ArmView, r: { rig: ArmRig; cup: number }): void {
    const hS = this.restOn(a.bx - a.dx, a.by - a.dy), hD = this.restOn(a.bx + a.dx, a.by + a.dy);
    const vx = a.hx - a.bx, vy = a.hy - a.by;
    /* how far through its swing: the angle from where it takes, over a half turn */
    const from = Math.atan2(-a.dy, -a.dx), at = Math.atan2(vy, vx);
    let turn = Math.abs(at - from); if (turn > PI) turn = 2 * PI - turn;
    const e = clamp(turn / PI), y = lerp(hS, hD, e) + 0.55 * Math.sin(PI * e) + 0.03;
    reach(r.rig, vx, y, vy, a.carried ? 0 : 1, null);
    r.cup = y + 0.2;
    /* a fast arm's ring glows brighter: a look, not a pace */
      r.rig.ring.emissiveIntensity = a.m.fast ? RING_FAST : RING;
  }
  /**
   * An arm as the flat skin draws it, an arrow on the floor from where it takes to where it drops: grey when it takes
   * whatever comes, amber when it sorts (or the colour it was given). What it takes is written over it by the skin.
   */
  private wayOf(a: ArmView): THREE.Mesh {
    const shape = new THREE.Shape(WAY.map(([u, v]) => new THREE.Vector2(a.bx + u * a.dx - v * a.dy, a.by + u * a.dy + v * a.dx)));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: armColor(a.m, { plain: '#9ca3af', sorts: '#e9b23c' }), side: THREE.DoubleSide, toneMapped: false }));
    mesh.rotation.x = PI / 2; mesh.position.y = 0.03; this.scene.add(mesh);
    return mesh;
  }
  /** What an arm takes, written on its base (when it takes only some). */
  private armTag(a: ArmView, rig: ArmRig): void {
    if (!a.tag) return;
    const c = armHue(a.m), tag = a.tag.toUpperCase();
    const d = decal((g, W, Hh) => { g.fillStyle = c; rr(g, 0, 0, W, Hh, Hh * 0.3); g.fill(); const f = fit(g, tag, W * 0.9, Hh * 0.62, Hh * 0.3); g.font = font(F.sign, f.s); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(f.text, W / 2, Hh / 2 + 2); }, 0.76, 0.2, 0, 0.3, 0.106, rig.g, 128);
    d.rotation.z = a.dx ? PI / 2 : 0;
  }

  private paintDecor(S: Scene): void {
    const labels = S.boxes.filter((v) => v.kind === 'label').map((v) => v.m);
    const k = JSON.stringify([S.areas.map((a) => [a.x, a.y, a.w, a.h, a.name, a.color]), labels.map((l) => [l.x, l.y, l.kind === 'label' ? l.text : '', l.kind === 'label' ? l.color : ''])]);
    if (k === this.decorKey) return;
    this.decorKey = k;
    for (const c of [...this.decor.children]) this.drop(c, this.decor);
    for (const a of S.areas) {
      const c = a.color || '#ffb020', side = Math.max(a.w, a.h), px = Math.max(64, Math.round(Math.min(1024, 24 * side) / Math.max(1, side / Math.max(0.5, Math.min(a.w, a.h)))));
      decal((g, w, h) => { g.fillStyle = c; g.globalAlpha = 0.07; g.fillRect(0, 0, w, h); g.globalAlpha = 0.9; g.strokeStyle = c; g.lineWidth = 6; g.setLineDash([22, 14]); g.strokeRect(4, 4, w - 8, h - 8); }, a.w, a.h, a.x + a.w / 2, a.y + a.h / 2, 0.003, this.decor, px);
      const name = (a.name || '').toUpperCase(); if (!name) continue;
      const tw = Math.min(a.w, Math.max(2.4, name.length * 0.42 + 1));
      decal((g, w, h) => { g.fillStyle = c; rr(g, 0, 0, w, h, h * 0.3); g.fill(); const f = fit(g, name, w * 0.9, h * 0.62, h * 0.3); g.font = font(F.sign, f.s); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(f.text, w / 2, h * 0.55); }, tw, 0.7, a.x + tw / 2, a.y + 0.45, 0.006, this.decor, 128);
    }
    for (const l of labels) {
      if (l.kind !== 'label') continue;
      const txt = (l.text ?? '').trim(); if (!txt) continue;
      const w = Math.max(1.8, txt.length * 0.56 + 0.5);
      floorWord(txt.toUpperCase(), w, 1, l.x + w / 2, l.y + 0.5, 0.007, l.color || '#f6ecd6', this.decor);
    }
  }

  private paintGrid(on: boolean, F0: { x: number; y: number; w: number; h: number }): void {
    const k = on ? `${F0.x},${F0.y},${F0.w},${F0.h}` : '';
    if (k === this.gridKey) return;
    this.gridKey = k;
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid = null; }
    if (!on) return;
    const pts: number[] = [];
    for (let x = F0.x; x <= F0.x + F0.w; x++) pts.push(x, 0.012, F0.y, x, 0.012, F0.y + F0.h);
    for (let y = F0.y; y <= F0.y + F0.h; y++) pts.push(F0.x, 0.012, y, F0.x + F0.w, 0.012, y);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#3b2f25', transparent: true, opacity: 0.25, depthWrite: false }));
    this.scene.add(this.grid);
  }

  /** How far the camera still is under (or over) the floor shown, rising or coming down to it: 0 once there. */
  private lifted(): number {
    if (!this.lift) return 0;
    const k = clamp((performance.now() - this.lift.t0) / LIFT_MS);
    if (k >= 1) { this.lift = null; return 0; }
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    return this.lift.from * (1 - e);
  }
  /** The camera is on its way to another floor: what is drawn over the picture waits for it. */
  get lifting(): boolean { return this.lift != null; }

  /**
   * The light of the hour. By day the sun, rising on the right and setting on the left, its shadows faint. At night,
   * lights on, the hall is lit from right above, as well as at noon, while the lot outside goes dark and blue and its
   * lamps light up; lights off, the night is the moon's, inside as outside. The shadows are kept round the point
   * looked at, as wide as what is seen.
   */
  private light(look: Look, d: number): void {
    const r = renderer()!, h = look.hour, on = look.lights, t = (h - 6) / 14, el = t > 0 && t < 1 ? Math.sin(PI * t) : 0, n = 1 - smooth(0, 0.22, el);
    const cx = look.cam.x, cz = look.cam.y, a = PI * clamp(t), R = 160;
    const dir = new THREE.Vector3(Math.cos(a) * R, 8 + el * R * 0.85, R * 0.55).lerp(new THREE.Vector3(8, R, 20), n).normalize();
    this.sun.position.set(cx + dir.x * 100, dir.y * 100, cz + dir.z * 100); this.sun.target.position.set(cx, 0, cz); this.sun.target.updateMatrixWorld();
    this.sun.color.copy(C('#ff9c5a').lerp(C('#ffd9a8'), smooth(0, 0.55, el)).lerp(C(on ? '#fff6ea' : '#9db4ff'), n));
    this.sun.intensity = 4.6 * (1 - n) + (on ? 3.6 : 0.45) * n;
    const S = clamp((Math.max(look.w, look.h) / look.cam.z) * 0.75, 8, 90);
    Object.assign(this.sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 260 }); this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.intensity = SHADOW;
    this.hemi.intensity = lerp(0.62, on ? 0.62 : 0.3, n);
    this.hemi.color.copy(C('#a9b6ff').lerp(C(on ? '#f4efe6' : '#5b6ea8'), n)); this.hemi.groundColor.copy(C('#7a5a44').lerp(C(on ? '#5a5048' : '#1a1824'), n));
    this.scene.environment = env; this.scene.environmentIntensity = lerp(0.16, on ? 0.14 : 0.05, n);
    this.hall.mood(n > 0.5);
    /* the sky; without the lot, the dark round the slab */
    const sky = C('#f3a06b').lerp(C('#9cc6ee'), smooth(0.08, 0.45, el)).lerp(C('#0a1022'), n);
    const bg = this.lotShown ? sky : C('#2a2019').lerp(C('#0d1018'), n);
    this.scene.fog = this.lotShown ? new THREE.Fog(sky, d + 150, d + 650) : null;
    r.setClearColor(bg, 1); r.toneMappingExposure = 1.05;
    /* outside, the dusk: all but what glows goes dark and blue; what glows comes on */
    const glow = smooth(0.35, 0.95, n), k = lerp(1, 0.07, glow);
    this.tint.setRGB(k, k * 1.1, Math.min(1, k * 1.7));
    for (const m of this.lot.dim) m.color.copy(m.userData.base as THREE.Color).multiply(this.tint);
    const fade = (N: Night, inside: boolean) => {
      for (const p of N.pools) { const m = p.material as THREE.MeshBasicMaterial; m.opacity = glow * (p.userData.k as number) * (inside ? (on ? 1 : 0) : 1); p.visible = m.opacity > 0.002; }
      for (const s of N.halos) { s.material.opacity = glow * (s.userData.k as number) * 0.9; s.visible = s.material.opacity > 0.002; }
      for (const m of N.bulbs) m.emissiveIntensity = glow * 3;
      for (const m of N.lit ?? []) m.emissiveIntensity = glow * 1.6;
    };
    fade(this.lot.night, false); fade(this.hall.night, true);
  }

  /** Take something out of the world. What it was made of is shared, cached by colour and size: it is kept. */
  private drop(o: THREE.Object3D, from: THREE.Object3D = this.scene): void { from.remove(o); }

  /* ---------- the picture ---------- */
  render(look: Look): HTMLCanvasElement | null {
    const r = renderer();
    if (!r) return null;
    const k = Math.min(look.dpr, Math.sqrt(MAX_PIXELS / Math.max(1, look.w * look.h))), pw = Math.max(1, Math.round(look.w * k)), ph = Math.max(1, Math.round(look.h * k));
    const cv = r.domElement;
    if (cv.width !== pw || cv.height !== ph) r.setSize(pw, ph, false);
    const B = basis(look.cam, look.w, look.h), c = this.camera;
    c.fov = FOV; c.aspect = look.w / Math.max(1, look.h);
    c.near = Math.max(0.05, B.d * 0.02); c.far = B.d * 6 + 400;
    const up = this.lifted();
    c.position.set(B.ex, B.eh + up, B.ey); c.up.set(0, 1, 0); c.lookAt(look.cam.x, up, look.cam.y);
    c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    this.light(look, B.d);
    if (this.lotShown) this.lot.drive((performance.now() - this.t0) / 1000);
    r.render(this.scene, c);
    return cv;
  }
}
