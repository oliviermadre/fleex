/**
 * The machines of the 3D floor, each built from what the scene says of it (`../../scene.ts`): its tiles, its kind, its
 * name, and where the scene puts what it holds. A station's robots work in its places, its out tray and its bay of
 * what is set aside are where the scene lays those tickets; so a crate is always where the scene says, and the
 * furniture is built round it.
 *
 * A model is built again when what it is built from changes (`key`); at each frame it is only told what moves (`sync`).
 */
import type { BoxView, DockView, ExitView, PortView, Quay, StationView, StatusView, ZoneView } from '../../scene';
import type { Rect } from '../../machineArt';
import { dockColor } from '../../signs';
import type { Level } from '../../zoomLevel';
import { plain, plainKey } from './plain';
import { exitStatus, type ExitSpec, type MachineSpec } from '../../types';
import {
  THREE, M, G, P, PI, TAU, ease, rbox, box, cyl, ball, torus, grp, mesh, flat, tex, rr, F, font, fit, decal, board, frameBoard, flaps, fmt, sign, lighter, kindIcon, glass,
} from './kit';
import { EXEC, H, KIND_WORD, floorWord, hazardMat, headSign, wallTop, person, plinth, robot, stackLight, tray, type Face, type Person, type Robot, type StackLight } from './parts';

export interface Model {
  g: THREE.Group;
  key: string;
  /** The parts that move with what the scene says (a bay at work, the light). */
  sync?(v: BoxView, t: number): void;
  /** Where its light is: its switch, for the pointer. */
  lamp?: { x: number; y: number; h: number };
  /** How high it stands, for the pointer. */
  height: number;
}

const rect = (r: Rect | null | undefined): string => (r ? `${r.x.toFixed(2)},${r.y.toFixed(2)},${r.w.toFixed(2)},${r.h.toFixed(2)}` : '-');
const quaysKey = (q: Quay[]): string => q.map((x) => rect(x.q)).join(';');
const nameOf = (m: MachineSpec): string => ('name' in m && typeof m.name === 'string' ? m.name : '') || '';

/** The group of a machine: its middle, on the floor; `at` turns a point of the floor into the group's own. */
function base(m: MachineSpec, root: THREE.Object3D): { g: THREE.Group; at: (x: number, y: number) => [number, number] } {
  const cx = m.x + m.w / 2, cy = m.y + m.h / 2, g = grp(cx, 0, cy, root);
  return { g, at: (x, y) => [x - cx, y - cy] };
}

/** The lanes along a box's edge where its tickets wait for the arm that takes them. */
function quayMats(qs: Quay[], at: (x: number, y: number) => [number, number], g: THREE.Group, accent: string): void {
  for (const q of qs) {
    const [x, z] = at(q.q.x + q.q.w / 2, q.q.y + q.q.h / 2);
    rbox(Math.max(0.3, q.q.w), 0.06, Math.max(0.3, q.q.h), 0.02, M('#5b6675', { roughness: 0.6 }), x, H.plinth + 0.03, z, g);
    box(Math.max(0.3, q.q.w) + 0.02, 0.02, Math.max(0.3, q.q.h) + 0.02, M(accent), x, H.plinth + 0.005, z, g, false);
  }
}

/* ---------- a station that runs something: its bays, each with a robot at a desk ---------- */
const PLATES: Record<string, [string, string]> = { RUNNING: ['#2fbf65', '#ffffff'], WAITING: ['#f5a524', '#ffffff'], FREE: ['#5d6b7a', '#ffffff'], OFF: ['#d9473b', '#ffffff'] };
const plateTex = new Map<string, THREE.CanvasTexture>();
function plate(word: string): THREE.CanvasTexture {
  let t = plateTex.get(word);
  if (!t) { const [bg, fg] = PLATES[word]!; t = tex(256, 58, (g, W, Hh) => { g.fillStyle = bg; rr(g, 2, 2, W - 4, Hh - 4, 12); g.fill(); g.fillStyle = fg; g.font = font(F.sign, 34); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, W / 2, Hh / 2 + 2); }); plateTex.set(word, t); }
  return t;
}

export function stationKey(v: StationView): string {
  const m = v.m;
  return ['station', m.exec, nameOf(m), m.x, m.y, m.w, m.h, !!m.off, v.parts.places.map(rect).join(';'), rect(v.parts.out), rect(v.parts.aside), rect(v.parts.lanes), rect(v.parts.lamp), quaysKey(v.quays), v.model ?? '', JSON.stringify(v.lanes ?? null)].join('|');
}
export function station(v: StationView, root: THREE.Object3D): Model {
  const m = v.m, { g, at } = base(m, root), w = m.w, d = m.h, accent = EXEC[m.exec] ?? EXEC.agent!, off = !!m.off;
  plinth(w, d, accent, g);
  /* the back wall, its head sign and its light, along the top of the machine (where the flat skins write its name) */
  /* thick enough for its top to carry what it is, its name and its model: seen from above, they read there */
  const wallH = 1.3, T = 0.5, wz = -d / 2 + 0.04 + T / 2, word = KIND_WORD[m.exec] ?? m.exec.toUpperCase(), name = nameOf(m) || (KIND_WORD[m.exec] ?? '');
  rbox(w - 0.3, wallH, T, 0.08, M(P.navy, { roughness: 0.55 }), 0, H.plinth + wallH / 2, wz, g);
  rbox(w - 0.3, 0.12, T + 0.04, 0.05, M(accent), 0, H.plinth + 0.08, wz, g);
  /* its light stands on that top, in the back right corner, past the model: seen from anywhere, a beacon when it calls */
  const keep = 0.42, topW = w - 0.46, lampX = topW / 2 - keep / 2 + 0.04;
  wallTop(m.exec, word, name, v.model ?? null, topW, T - 0.12, off, g, keep).position.set(0, H.plinth + wallH + 0.004, wz);
  const signW = Math.max(1, Math.min(3.8, w - 1.25));
  for (const back of [false, true]) {
    const hs = headSign(m.exec, word, name, signW, off, g, v.model ?? null);
    const y = H.plinth + wallH - hs.h / 2 - 0.06;
    if (back) { hs.mesh.position.set(0.1, y, wz - T / 2 - 0.005); hs.mesh.rotation.y = PI; }
    else { hs.mesh.position.set(-w / 2 + 0.2 + signW / 2, y, wz + T / 2 + 0.005); }
  }
  const light: StackLight = stackLight(lampX, H.plinth + wallH, wz, g, 0.95);
  /* the bays: a desk under the place's ticket, a robot behind it, a terminal and a plate that says how it stands */
  const bays: { bot: Robot; plate: THREE.MeshStandardMaterial }[] = [];
  for (const pl of v.places) {
    const c = pl.c, s = Math.max(0.42, Math.min(1, c.w / 1.25, (c.h + 0.1) / 1.5)), [x, z] = at(pl.cx, pl.cy), bay = grp(x, H.plinth, z, g);
    const dw = Math.min(1.05, c.w - 0.1);
    rbox(dw, 0.46, 0.46 * s, 0.05, M(P.cream), 0, 0.23, 0, bay);
    rbox(dw + 0.06, 0.05, 0.52 * s, 0.02, M(lighter(accent, 0.45)), 0, 0.485, 0, bay);
    const term = grp(-dw / 2 + 0.2 * s, 0.51, -0.06 * s, bay); term.scale.setScalar(s);
    rbox(0.3, 0.22, 0.2, 0.05, M('#e7dcc5'), 0, 0.13, 0, term);
    const bot = robot(accent, bay); bot.root.position.set(0, 0, -0.5 * s); bot.root.scale.setScalar(s * 0.95);
    const pm = new THREE.MeshStandardMaterial({ map: plate('FREE'), roughness: 0.5 });
    mesh(new THREE.PlaneGeometry(Math.min(0.62, dw * 0.8), 0.14), pm, 0, 0.25, 0.235 * s + 0.002, bay, false);
    bays.push({ bot, plate: pm });
  }
  /* a dispatch: a turning table under what it sorts */
  let table: THREE.Group | null = null;
  if (m.exec === 'dispatch') {
    const wk = v.parts.work, [x, z] = at(wk.x + wk.w / 2, wk.y + wk.h / 2), r = Math.max(0.4, Math.min(wk.w, wk.h) / 2 - 0.05);
    const t = grp(x, H.plinth, z, g); cyl(r, r + 0.08, 0.3, M(P.steel), 0, 0.15, 0, t);
    table = grp(0, 0.3, 0, t); cyl(r - 0.06, r - 0.06, 0.05, M('#d9d1c0'), 0, 0.02, 0, table);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; box(r * 0.9, 0.012, 0.03, M('#b8ae9a'), Math.cos(a) * r * 0.48, 0.05, Math.sin(a) * r * 0.48, table).rotation.y = -a; }
    const hub = grp(0, 0.3, 0, t); cyl(0.22, 0.28, 0.32, M(accent), 0, 0.16, 0, hub); ball(0.22, glass('#bfe9ff', 0.35), 0, 0.34, 0, hub);
    ball(0.12, G('#ff8fd0', 1.3), 0, 0.34, 0, hub, 12, 8, false);
  }
  /* a gate: a table where what is to decide waits, and someone behind it */
  let op: Person | null = null;
  if (v.gate) {
    const wk = v.parts.work, [x, z] = at(wk.x + wk.w / 2, wk.y + wk.h / 2), tw = Math.max(0.6, wk.w - 0.1), td = Math.max(0.5, wk.h - 0.1);
    const t = grp(x, H.plinth, z, g);
    rbox(tw, H.rack - H.plinth - 0.02, td, 0.05, M(P.cream), 0, (H.rack - H.plinth) / 2 - 0.01, 0, t);
    rbox(tw + 0.06, 0.04, td + 0.06, 0.02, M('#f5c330'), 0, H.rack - H.plinth - 0.01, 0, t);
    op = person({ shirt: '#2fb5a3', skin: P.skin[1], hair: P.hair[3], headset: true }, g);
    op.root.position.set(at(wk.x + wk.w / 2, 0)[0], H.plinth, wz + 0.45); op.root.scale.setScalar(0.85);
  }
  /* what is done and no arm takes: a tray on the right */
  if (v.parts.out) { const o = v.parts.out, [x, z] = at(o.x + o.w / 2, o.y + o.h / 2), tr = tray(o.w, o.h, g); tr.position.set(x, 0, z); floorWord('OUT', Math.min(0.6, o.w), 0.16, x, z - o.h / 2 + 0.12, H.plinth + 0.205, '#ffffff', g); }
  /* what is set aside: the hazard bay along the front, its name on its left */
  if (v.parts.aside) {
    const a = v.parts.aside, [x, z] = at(a.x + a.w / 2, a.y + a.h / 2), hm = hazardMat(a.w, a.h, g); hm.position.set(x, 0, z);
    floorWord('SET ASIDE', Math.min(1.1, a.w * 0.4), Math.min(0.3, a.h * 0.6), at(a.x + 0.7, 0)[0], z, H.plinth + 0.07, '#f5c330', g);
  }
  /* a Jev station's lanes: a board of their names and counts */
  if (v.parts.lanes && v.lanes) {
    const l = v.parts.lanes, [x, z] = at(l.x + l.w / 2, l.y + l.h / 2), rows = v.lanes;
    const bd = board(Math.max(0.6, l.w), Math.max(0.5, l.h * 0.7), (c, W, Hh) => {
      frameBoard(c, W, Hh, 'LANES', { edge: accent, ts: 28 });
      const lh = Math.min(44, (Hh - 70) / Math.max(1, rows.length));
      rows.forEach((r, i) => { const y = 66 + i * lh + lh / 2; c.font = font(F.ui, lh * 0.62); c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = r.armed ? P.cream : '#9aa3ad'; c.fillText(fit(c, r.name, W - 140, lh * 0.62, 12, F.ui).text, 28, y); c.textAlign = 'right'; c.fillStyle = accent; c.fillText(fmt(r.count), W - 28, y); });
    }, g, 512);
    bd.position.set(x, H.plinth + 0.4 + Math.max(0.5, l.h * 0.7) / 2, z); bd.rotation.x = -0.35;
    for (const s of [-1, 1]) cyl(0.025, 0.025, 0.5, M('#2a313b'), x + s * (Math.max(0.6, l.w) / 2 - 0.08), H.plinth + 0.25, z - 0.05, g);
  }
  quayMats(v.quays, at, g, accent);
  return {
    g, key: stationKey(v), height: H.plinth + wallH,
    lamp: { x: m.x + w / 2 + lampX, y: m.y + d / 2 + wz, h: H.plinth + wallH + 0.4 },
    sync(vv, t) {
      const s = vv as StationView;
      light.set(s.lamp); light.tick(t);
      s.places.forEach((pl, i) => {
        const b = bays[i]; if (!b) return;
        const f: Face = off && !pl.t ? 'off' : !pl.t ? 'sleep' : pl.t.call || pl.t.mark === 'wait' || pl.t.mark === 'human' ? 'think' : pl.t.mark === 'fail' ? 'error' : 'work';
        b.bot.set(f); b.bot.tick(t);
        const word = off && !pl.t ? 'OFF' : !pl.t ? 'FREE' : f === 'work' ? 'RUNNING' : 'WAITING';
        const tx = plate(word); if (b.plate.map !== tx) { b.plate.map = tx; b.plate.needsUpdate = true; }
      });
      if (table) table.rotation.y = t * 0.5;
      if (op) op.work(t);
    },
  };
}

/* ---------- a status station: a press that stamps the status on what it lets through ---------- */
export function statusKey(v: StatusView): string { const m = v.m; return ['status', nameOf(m), m.x, m.y, m.w, m.h, v.slots.map((s) => `${s.x.toFixed(2)},${s.y.toFixed(2)},${s.size}`).join(';'), rect(v.outBox), quaysKey(v.quays), m.sets ?? ''].join('|'); }
export function statusStation(v: StatusView, root: THREE.Object3D): Model {
  const m = v.m, { g, at } = base(m, root), accent = EXEC.native!;
  plinth(m.w, m.h, accent, g);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of v.slots) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + s.size); y1 = Math.max(y1, s.y + s.size); }
  const [tx, tz] = at((x0 + x1) / 2, (y0 + y1) / 2), tw = x1 - x0 + 0.24, td = y1 - y0 + 0.24;
  rbox(tw, H.press - H.plinth - 0.04, td, 0.06, M(P.steel), tx, (H.press + H.plinth) / 2 - 0.02, tz, g);
  rbox(tw + 0.06, 0.05, td + 0.06, 0.03, M(accent), tx, H.press - 0.03, tz, g);
  const pz = at(0, m.y + 0.3)[1];
  for (const s of [-1, 1]) rbox(0.12, 1.25, 0.12, 0.04, M(P.navy), s * (m.w / 2 - 0.25), H.plinth + 0.62, pz, g);
  rbox(m.w - 0.4, 0.26, 0.3, 0.06, M(P.navy), 0, H.plinth + 1.3, pz, g);
  const word = m.sets ? `SET ${String(m.sets).toUpperCase().replace(/_/g, ' ')}` : 'SET STATUS';
  for (const back of [false, true]) { const s1 = sign(word, Math.min(2.4, m.w - 0.5), 0.22, { bg: accent, fg: '#ffffff', size: 70, min: 26 }, 0, H.plinth + 1.3, pz + (back ? -0.16 : 0.16), g); if (back) s1.rotation.y = PI; }
  const head = grp(tx, H.plinth + 1.05, tz, g); cyl(0.05, 0.05, 0.4, M(P.roller, { metalness: 0.6 }), 0, 0.15, 0, head);
  rbox(Math.min(0.9, tw * 0.4), 0.12, Math.min(0.5, td * 0.6), 0.04, M(accent), 0, -0.07, 0, head);
  if (v.outBox) { const o = v.outBox, [x, z] = at(o.x + o.w / 2, o.y + o.h / 2), tr = tray(o.w, o.h, g); tr.position.set(x, 0, z); }
  quayMats(v.quays, at, g, accent);
  return { g, key: statusKey(v), height: H.plinth + 1.45, sync(_v, t) { const u = (t % 2.4) / 2.4; head.position.y = H.plinth + 1.05 - (u < 0.25 ? ease(u / 0.25) * 0.25 : u < 0.35 ? 0.25 : 0.25 * (1 - ease((u - 0.35) / 0.5))); } };
}

/* ---------- a zone: paint on the floor, its tabs, its name, and the board of its stock ---------- */
const RELEASE: Record<string, string> = { manual: '#d9473b', auto: '#2fbf65', batch: '#f5a524' };
export function zoneKey(v: ZoneView): string { const m = v.m; return ['zone', nameOf(m), m.x, m.y, m.w, m.h, v.stock, m.release, !!m.inbound, !!m.needsYou, v.lot?.text ?? '', quaysKey(v.quays)].join('|'); }
export function zone(v: ZoneView, root: THREE.Object3D): Model {
  const m = v.m, { g, at } = base(m, root), w = m.w, d = m.h, color = m.inbound ? '#2fbf65' : m.needsYou ? '#f5a524' : '#4f9cf5';
  decal((c, W, Hh) => { c.fillStyle = color; c.globalAlpha = 0.16; c.fillRect(0, 0, W, Hh); c.globalAlpha = 1; c.strokeStyle = color; c.lineWidth = 8; c.setLineDash([30, 18]); c.strokeRect(6, 6, W - 12, Hh - 12); }, w, d, 0, 0, 0.006, g, Math.round(Math.min(512, 64 * Math.min(w, d))));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { box(Math.min(0.5, w / 3), 0.01, 0.08, M(color), sx * (w / 2 - Math.min(0.25, w / 6)), 0.012, sz * (d / 2 - 0.04), g, false); box(0.08, 0.01, Math.min(0.5, d / 3), M(color), sx * (w / 2 - 0.04), 0.012, sz * (d / 2 - Math.min(0.25, d / 6)), g, false); }
  const name = nameOf(m).toUpperCase();
  if (name && d >= 1.5) floorWord(name, Math.min(w - 0.4, name.length * 0.36 + 0.4), Math.min(0.5, d * 0.25), 0, d / 2 - Math.min(0.5, d * 0.25) / 2 - 0.12, 0.009, lighter(color, 0.1), g);
  /* its board, standing at its back right corner */
  if (w >= 2 && d >= 1.5) {
    const lock = RELEASE[m.release] ?? RELEASE.manual!, bw = Math.min(1.3, w * 0.4), bh = bw * 0.6, st = grp(w / 2 - bw / 2 - 0.15, 0, -d / 2 + 0.3, g);
    /* two posts and a bar between them, and on them a case with some depth, its face on both sides */
    for (const s of [-1, 1]) cyl(0.03, 0.03, 0.95, M('#2a313b'), s * (bw / 2 - 0.08), 0.47, 0, st);
    cyl(0.018, 0.018, bw - 0.16, M('#2a313b'), 0, 0.3, 0, st).rotation.z = PI / 2;
    const pan = grp(0, 0.95 + bh / 2 - 0.1, 0, st); pan.rotation.x = -0.3;
    const D = 0.08;
    rbox(bw + 0.06, bh + 0.06, D, 0.035, M('#1c2129', { roughness: 0.5 }), 0, 0, 0, pan);
    rbox(bw + 0.07, 0.035, D + 0.01, 0.015, M(color), 0, bh / 2 + 0.03, 0, pan, false);
    const b = board(bw, bh, (c, W, Hh) => {
      frameBoard(c, W, Hh, 'STOCK', { edge: color, ts: 34 });
      const s = fmt(v.stock); c.font = font(F.mono, s.length > 4 ? 92 : 120); c.fillStyle = P.cream; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(s, 28, 190);
      c.fillStyle = lock; c.beginPath(); c.roundRect(W - 120, 40, 90, 62, 12); c.fill(); c.strokeStyle = lock; c.lineWidth = 12; c.beginPath(); c.arc(W - 75, 44, 24, PI, 0); c.stroke();
      c.font = font(F.sign, 24); c.textAlign = 'right'; c.fillText(m.release.toUpperCase(), W - 28, 134);
      if (v.lot) { c.font = font(F.ui, 26); c.fillStyle = v.lot.tone === 'bad' ? '#f2574b' : P.cream; c.textAlign = 'left'; c.fillText(fit(c, v.lot.text, W - 56, 26, 14, F.ui).text, 28, Hh - 30); }
    }, pan, 512);
    b.position.z = D / 2 + 0.002;
    const back = b.clone(); back.position.z = -D / 2 - 0.002; back.rotation.y = PI; pan.add(back);
  }
  quayMats(v.quays, at, g, color);
  return { g, key: zoneKey(v), height: 0.05 };
}

/* ---------- an exit: an archway with a roller door, and the board of what left by it ---------- */
export function exitKey(v: ExitView): string { const m = v.m; return ['exit', nameOf(m), m.x, m.y, m.w, m.h, v.count ?? '-', v.days, exitStatus(m as ExitSpec)].join('|'); }
export function exit(v: ExitView, root: THREE.Object3D): Model {
  const m = v.m, { g } = base(m, root), w = m.w, d = m.h, gone = exitStatus(m as ExitSpec) === 'cancelled', c = gone ? '#9aa3ad' : '#2fbf65', hgt = Math.min(2.1, 0.9 + w * 0.4);
  plinth(w, d, c, g);
  const zb = -d / 2 + 0.25;
  for (const s of [-1, 1]) rbox(0.22, hgt, 0.4, 0.05, M(P.navy), s * (w / 2 - 0.2), H.plinth + hgt / 2, zb, g);
  rbox(w - 0.1, 0.36, 0.48, 0.06, M(P.navy), 0, H.plinth + hgt + 0.1, zb, g);
  box(Math.max(0.2, w - 0.7), hgt - 0.1, 0.05, M('#0d1218'), 0, H.plinth + (hgt - 0.1) / 2, zb - 0.1, g, false);
  for (let i = 0; i < 5; i++) box(Math.max(0.2, w - 0.7), 0.08, 0.06, M('#9aa5b1', { metalness: 0.4 }), 0, H.plinth + hgt - 0.12 - i * 0.11, zb - 0.07, g, false);
  const n = v.count == null ? '–' : fmt(v.count), name = (nameOf(m) || (gone ? 'Cancelled' : 'Shipped')).toUpperCase();
  for (const back of [false, true]) {
    const b = board(w - 0.15, 0.34, (cv, W, Hh) => { frameBoard(cv, W, Hh, null, { edge: c }); const f = fit(cv, name, W * 0.5, 46, 22); cv.font = font(F.sign, f.s); cv.fillStyle = c; cv.textBaseline = 'middle'; cv.textAlign = 'left'; cv.fillText(f.text, 28, Hh / 2 + 2); flaps(cv, n, W - 28 - n.length * 44 - 70, 22, 38, Hh - 44); cv.font = font(F.ui, 26); cv.fillStyle = P.cream; cv.textAlign = 'right'; cv.fillText(`${v.days}d`, W - 24, Hh / 2 + 2); }, g, 768);
    b.position.set(0, H.plinth + hgt + 0.1, zb + (back ? -0.25 : 0.25)); if (back) b.rotation.y = PI;
  }
  const ro = grp(0, 0, 0.1, g); rbox(Math.min(1, w - 0.6), 0.2, Math.max(0.4, d - 0.8), 0.04, M(P.steel), 0, H.plinth + 0.1, 0, ro);
  return { g, key: exitKey(v), height: H.plinth + hgt + 0.3 };
}

/* ---------- a dock: a desk where tickets are born, an intake where items come in ---------- */
export function dockKey(v: DockView): string { const m = v.m; return ['dock', m.kind, nameOf(m), m.x, m.y, m.w, m.h, m.kind === 'intake' ? m.source : '', quaysKey(v.quays), !!v.hook?.paused, v.sched?.paused ?? ''].join('|'); }
export function dock(v: DockView, root: THREE.Object3D): Model {
  const m = v.m, { g, at } = base(m, root), w = m.w, d = m.h, c = dockColor(m);
  plinth(w, d, c, g);
  let who: Person | null = null, hand: THREE.Group | null = null;
  if (m.kind === 'desk') {
    const dk = grp(-w / 2 + 1, H.plinth, 0.25, g);
    rbox(1.3, 0.48, 0.55, 0.05, M(P.cream), 0, 0.24, 0, dk); rbox(1.38, 0.05, 0.62, 0.02, M(c), 0, 0.5, 0, dk);
    const term = grp(0, 0.52, -0.05, dk); rbox(0.5, 0.32, 0.06, 0.02, M(P.dark), 0, 0.22, 0, term); cyl(0.03, 0.03, 0.08, M(P.dark), 0, 0.04, 0, term);
    who = person({ shirt: c, skin: P.skin[0], hair: P.hair[0] }, dk); who.root.position.set(0, -0.05, -0.55); who.sit(); who.root.scale.setScalar(0.85);
  } else {
    /* a hopper, its badge on a post: the source's colour, or the clock of a scheduler */
    const hop = grp(-w / 2 + 0.9, H.plinth, 0.2, g);
    mesh(new THREE.CylinderGeometry(0.62, 0.32, 0.5, 4, 1, true), M(P.steel, { side: THREE.DoubleSide }), 0, 0.95, 0, hop).rotation.y = PI / 4;
    rbox(0.68, 0.7, 0.68, 0.08, M(P.navy), 0, 0.35, 0, hop); rbox(0.72, 0.08, 0.72, 0.04, M(c), 0, 0.71, 0, hop);
    const badge = board(0.46, 0.46, (cv, W, Hh) => { cv.fillStyle = c; cv.beginPath(); cv.arc(W / 2, Hh / 2, W / 2 - 4, 0, TAU); cv.fill(); cv.strokeStyle = '#ffffff'; cv.lineWidth = 10; cv.beginPath(); cv.arc(W / 2, Hh / 2, W / 2 - 14, 0, TAU); cv.stroke(); cv.fillStyle = '#ffffff'; cv.font = font(F.sign, 60); cv.textAlign = 'center'; cv.textBaseline = 'middle'; cv.fillText(m.kind === 'scheduler' ? '◷' : m.kind === 'webhook' ? '⚡' : m.kind === 'github' ? 'GH' : (m.source ?? '?').slice(0, 2).toUpperCase(), W / 2, Hh / 2 + 3); }, hop, 128);
    badge.position.set(0, 1.45, -0.1);
    cyl(0.025, 0.025, 0.3, M('#2a313b'), 0, 1.15, -0.1, hop);
    if (m.kind === 'scheduler') { hand = grp(0, 1.45, -0.08, hop); box(0.02, 0.14, 0.01, M('#ffffff'), 0, 0.06, 0, hand, false); }
  }
  /* its back wall, as a station's: what it is and its name, on its top and on both its faces */
  const nm = nameOf(m) || m.kind, off = !!v.hook?.paused || !!v.sched?.paused;
  const icon = m.kind === 'desk' || m.kind === 'webhook' || m.kind === 'scheduler' ? m.kind : 'intake';
  const word = m.kind === 'intake' ? (m.source ?? 'intake').toUpperCase() : m.kind.toUpperCase();
  const wallH = 1.3, T = 0.5, wz = -d / 2 + 0.04 + T / 2, signW = Math.max(1, Math.min(3.8, w - 0.6));
  rbox(w - 0.3, wallH, T, 0.08, M(P.navy, { roughness: 0.55 }), 0, H.plinth + wallH / 2, wz, g);
  rbox(w - 0.3, 0.12, T + 0.04, 0.05, M(c), 0, H.plinth + 0.08, wz, g);
  wallTop(icon, word, nm, null, w - 0.46, T - 0.12, off, g, 0, c).position.set(0, H.plinth + wallH + 0.004, wz);
  for (const back of [false, true]) {
    const hs = headSign(icon, word, nm, signW, off, g, null, c), y = H.plinth + wallH - hs.h / 2 - 0.06;
    hs.mesh.position.set(0, y, back ? wz - T / 2 - 0.005 : wz + T / 2 + 0.005); if (back) hs.mesh.rotation.y = PI;
  }
  /* its tray, where what is let out waits */
  for (const p of v.held.slice(0, 1)) { const [x, z] = at(p.x, p.y), tr = tray(0.86, 0.66, g); tr.position.set(x, -0.01, z); }
  quayMats(v.quays, at, g, c);
  return { g, key: dockKey(v) + (v.held.length ? `|tray:${v.held[0]!.x.toFixed(1)},${v.held[0]!.y.toFixed(1)}` : ''), height: m.kind === 'desk' ? H.plinth + 1.3 : 1.7, sync(_v, t) { who?.work(t); if (hand) hand.rotation.z = -t * 0.5; } };
}

/* ---------- a teleporter: a pad, a glowing ring, a swirl, an arrow up (it sends) or down (it receives) ---------- */
let swirlTex: THREE.CanvasTexture | null = null;
const swirl = () => (swirlTex ??= tex(256, 256, (g, w, h) => { g.translate(w / 2, h / 2); for (let i = 0; i < 6; i++) { g.rotate(TAU / 6); const gr = g.createLinearGradient(0, 0, w / 2, 0); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.strokeStyle = gr; g.lineWidth = 14; g.beginPath(); g.arc(w * 0.14, 0, w * 0.26, -1.2, 1.2); g.stroke(); } }));
export function portKey(v: PortView): string { const m = v.m; return ['port', m.x, m.y, m.w, m.h, v.color, v.dep, v.name, v.bad].join('|'); }
export function port(v: PortView, root: THREE.Object3D): Model {
  const { g } = base(v.m, root), col = v.bad ? '#d9473b' : v.color;
  cyl(0.46, 0.5, 0.14, M(P.dark), 0, 0.07, 0, g);
  const ringM = G(col, 1.8).clone(); torus(0.4, 0.05, ringM, 0, 0.16, 0, g).rotation.x = PI / 2;
  const disc = flat(mesh(new THREE.CircleGeometry(0.36, 32), new THREE.MeshBasicMaterial({ map: swirl(), color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0.15, 0, g, false));
  mesh(new THREE.CylinderGeometry(0.34, 0.38, 1.1, 24, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.12, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0.7, 0, g, false);
  const arrow = grp(0, 1.05, 0, g), cone = mesh(new THREE.ConeGeometry(0.12, 0.2, 12), G(col, 1.6), 0, 0, 0, arrow, false); if (!v.dep) cone.rotation.x = PI;
  if (v.name) { for (const back of [false, true]) { const s = sign(v.name, Math.min(2.2, Math.max(1, v.name.length * 0.1 + 0.4)), 0.24, { bg: P.ink, fg: P.cream, border: col, bw: 4, size: 60, min: 22 }, 0, 1.45, back ? -0.02 : 0.02, g); if (back) s.rotation.y = PI; } }
  return { g, key: portKey(v), height: 1.3, sync(vv, t) { const p = vv as PortView; disc.rotation.z = t * (p.dep ? 2 : -2); arrow.position.y = 1.05 + Math.sin(t * 2.5) * 0.06; ringM.emissiveIntensity = 1.4 + Math.sin(t * 4) * 0.5 + p.burst * 2; } };
}

/** The model of a box the scene shows, or null for one painted on the floor only (a label). */
export function modelOf(v: BoxView, root: THREE.Object3D, level: Level = 'close'): Model | null {
  if (level !== 'close') return plain(v, root, level === 'map');
  switch (v.kind) {
    case 'station': return station(v, root);
    case 'status': return statusStation(v, root);
    case 'zone': return zone(v, root);
    case 'exit': return exit(v, root);
    case 'dock': return dock(v, root);
    case 'port': return port(v, root);
    default: return null;
  }
}
/** The key of a box's model, at that level: a change of level builds it again. */
export function keyOf(v: BoxView, level: Level = 'close'): string | null {
  if (level === 'working') return plainKey(v);
  if (level === 'map') { const k = plainKey(v); return k == null ? null : `map|${k}`; }
  return closeKey(v);
}
function closeKey(v: BoxView): string | null {
  switch (v.kind) {
    case 'station': return stationKey(v);
    case 'status': return statusKey(v);
    case 'zone': return zoneKey(v);
    case 'exit': return exitKey(v);
    case 'dock': return dockKey(v) + (v.held.length ? `|tray:${v.held[0]!.x.toFixed(1)},${v.held[0]!.y.toFixed(1)}` : '');
    case 'port': return portKey(v);
    default: return null;
  }
}
