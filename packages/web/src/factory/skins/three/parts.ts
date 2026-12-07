/**
 * The parts the machines of the 3D floor are made of: the crate a ticket travels in, the plinth a machine stands on,
 * its head sign and stack light, the robots that work in its bays and the people at its desks, the jointed arm that
 * moves crates from one machine to the next.
 */
import { armColor } from '../../armRules';
import { EXEC, KIND_WORD } from './words';
import { TYPE_COLORS } from '../fleex';
import {
  THREE, M, G, P, PI, TAU, clamp, deep, darker, lighter, rnd, rbox, box, cyl, ball, cap, torus, grp, mesh, flat, tex, rr, F, font, fit, decal, screen, kindIcon, glyph,
  type Screen,
} from './kit';

/** A ticket's type, its crate's colour: the cartoon hues of the mock-up, the app's for what it does not name. */
export const TYPE: Record<string, string> = { build: '#3ecf6e', fix: '#f2574b', review: '#f5c330', ops: '#22c3b0', lead: '#b67ef5', think: '#4f9cf5' };
export const typeColor = (t: string): string => TYPE[t] ?? TYPE_COLORS[t] ?? '#9aa3ad';
/** A machine's kind, its accent and its word (`./words`, three-free). */
export { EXEC, KIND_WORD };

/** Heights things stand at, from the floor (the bottom of a crate put there). */
export const H = {
  plinth: 0.12, belt: 0.42, desk: 0.64, out: 0.34, aside: 0.19, quay: 0.2, rack: 0.56, press: 0.57, zone: 0.03, dock: 0.33, port: 0.16, exit: 0.33, floor: 0.01,
} as const;
/** A crate's height, and its footprint along and across. */
export const TOTE = { h: 0.27, l: 0.54, w: 0.4 } as const;

/* ---------- the crate ---------- */
const labels = new Map<string, THREE.CanvasTexture>();
function labelTex(type: string, num: string): THREE.CanvasTexture {
  const k = `${type}|${num}`;
  let t = labels.get(k);
  if (t) return t;
  const c = typeColor(type);
  t = tex(256, 176, (g, w, h) => {
    g.fillStyle = P.paper; rr(g, 4, 4, w - 8, h - 8, 22); g.fill();
    g.strokeStyle = 'rgba(27,36,48,.25)'; g.lineWidth = 4; rr(g, 12, 12, w - 24, h - 24, 16); g.stroke();
    g.fillStyle = deep(c, 0.14); g.beginPath(); g.arc(74, h / 2, 56, 0, TAU); g.fill();
    glyph(g, type, 74, h / 2, 78, '#ffffff', deep(c, 0.14));
    const f = fit(g, num, 120, 54, 26, F.sign); g.font = font(F.sign, f.s);
    g.fillStyle = P.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(f.text, 190, h / 2 + 3);
  });
  labels.set(k, t);
  return t;
}
const sides = new Map<string, THREE.MeshStandardMaterial>();
function sideMat(type: string): THREE.MeshStandardMaterial {
  let m = sides.get(type);
  if (!m) { const t = tex(128, 128, (g) => glyph(g, type, 64, 64, 104, '#ffffff', typeColor(type))); m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); sides.set(type, m); }
  return m;
}
const labelGeo = new THREE.PlaneGeometry(0.42, 0.29), sideGeo = new THREE.PlaneGeometry(0.17, 0.17);
/** A crate: its type's colour and number, faded or not, and the light on top (null: none, the close level). */
export interface Tote { g: THREE.Group; set(type: string, num: string, faded: boolean, light?: string | null): void }
export function tote(p: THREE.Object3D): Tote {
  const g = grp(0, 0, 0, p);
  const bodyM = M(TYPE.build!, { roughness: 0.5 }).clone(), lipM = bodyM.clone(), labelM = new THREE.MeshStandardMaterial({ roughness: 0.6 });
  rbox(TOTE.l, 0.24, TOTE.w, 0.06, bodyM, 0, 0.12, 0, g);
  rbox(TOTE.l + 0.04, 0.05, TOTE.w + 0.04, 0.02, lipM, 0, 0.245, 0, g);
  flat(mesh(labelGeo, labelM, 0, 0.272, 0, g, false));
  const ends: THREE.Mesh[] = [];
  for (const s of [-1, 1]) { const d = mesh(sideGeo, sideMat('build'), 0.12, 0.12, s * 0.2015, g, false); if (s < 0) d.rotation.y = PI; ends.push(d); }
  const lightM = new THREE.MeshStandardMaterial({ color: '#9ca3af', emissive: '#9ca3af', emissiveIntensity: 1.6, roughness: 0.3 });
  const bulb = ball(0.11, lightM, 0, 0.36, 0, g, 14, 10, false); bulb.visible = false;
  let was = '';
  return {
    g,
    set(type, num, faded, light = null) {
      bulb.visible = !!light;
      if (light && !lightM.color.equals(new THREE.Color(light))) { lightM.color.set(light); lightM.emissive.set(light); }
      const k = `${type}|${num}|${faded}`;
      if (k === was) return;
      was = k;
      const c = typeColor(type);
      bodyM.color.set(c); lipM.color.set(deep(c, 0.16));
      labelM.map = labelTex(type, num); labelM.needsUpdate = true;
      for (const d of ends) d.material = sideMat(type);
      for (const m of [bodyM, lipM, labelM]) { m.transparent = faded; m.opacity = faded ? 0.28 : 1; m.depthWrite = !faded; }
    },
  };
}

/* ---------- the plinth, and its warning stripe along the front ---------- */
const stripes = new Map<string, THREE.CanvasTexture>();
function stripeTex(a: string, b: string): THREE.CanvasTexture {
  const k = a + b;
  let t = stripes.get(k);
  if (!t) {
    t = tex(128, 32, (c, W, Hh) => { c.fillStyle = b; c.fillRect(0, 0, W, Hh); c.fillStyle = a; const s = 16; for (let x = -Hh; x < W + Hh; x += s * 2) { c.beginPath(); c.moveTo(x, Hh); c.lineTo(x + s, Hh); c.lineTo(x + s + Hh, 0); c.lineTo(x + Hh, 0); c.fill(); } });
    stripes.set(k, t);
  }
  return t;
}
export function plinth(w: number, d: number, accent: string, p: THREE.Object3D): THREE.Group {
  const g = grp(0, 0, 0, p);
  rbox(w - 0.08, 0.12, d - 0.08, 0.05, M('#3b4655', { roughness: 0.7 }), 0, 0.06, 0, g);
  rbox(w - 0.24, 0.02, d - 0.24, 0.01, M(lighter(accent, 0.82), { roughness: 0.8 }), 0, 0.125, 0, g, false);
  const t = stripeTex(P.brass, P.ink).clone(); t.needsUpdate = true; t.repeat.set(Math.max(1, Math.round((w - 0.1) * 2)), 1);
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
  const s = mesh(new THREE.PlaneGeometry(w - 0.1, 0.1), m, 0, 0.06, d / 2 - 0.035, g, false); s.renderOrder = 1;
  return g;
}

/* ---------- the head sign of a station: kind block, kind word, name ---------- */
export function headSign(exec: string, word: string, name: string, w: number, off: boolean, p: THREE.Object3D, model: string | null = null, color?: string): { mesh: THREE.Mesh; h: number } {
  const Wp = 1024, Hp = 200, c = color ?? EXEC[exec] ?? EXEC.agent!;
  const t = tex(Wp, Hp, (g) => {
    g.fillStyle = off ? '#4b525c' : P.navy; rr(g, 3, 3, Wp - 6, Hp - 6, 28); g.fill();
    g.strokeStyle = P.brass; g.lineWidth = 6; rr(g, 14, 14, Wp - 28, Hp - 28, 20); g.stroke();
    for (const [bx, by] of [[30, 30], [Wp - 30, 30], [30, Hp - 30], [Wp - 30, Hp - 30]] as const) { g.fillStyle = P.brassDk; g.beginPath(); g.arc(bx, by, 7, 0, TAU); g.fill(); }
    const b = Hp - 64; g.fillStyle = off ? '#6b727c' : c; rr(g, 34, 32, b, b, 18); g.fill();
    kindIcon(g, exec, 34 + b / 2, 32 + b / 2, b * 0.66, '#ffffff', 2.4);
    const x0 = 34 + b + 26, mw = Wp - x0 - 40;
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = off ? '#aab1ba' : c; g.font = font(F.sign, Hp * 0.19);
    g.fillText(word, x0, 32 + Hp * 0.2);
    /* the model it runs on, on the same line, at the right */
    if (model) {
      const room = mw - g.measureText(word).width - 30, mf = fit(g, model, room, Math.round(Hp * 0.17), Math.round(Hp * 0.11), F.mono);
      if (room > 60) { g.textAlign = 'right'; g.fillStyle = off ? '#9aa3ad' : '#c9ced4'; g.font = font(F.mono, mf.s); g.fillText(mf.text, Wp - 40, 32 + Hp * 0.2); g.textAlign = 'left'; }
    }
    const f = fit(g, name, mw, Math.round(Hp * 0.4), Math.round(Hp * 0.2));
    g.fillStyle = off ? '#c9ced4' : P.cream; g.font = font(F.sign, f.s); g.fillText(f.text, x0, Hp - 42);
  });
  const hh = (w * Hp) / Wp, m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
  return { mesh: mesh(new THREE.PlaneGeometry(w, hh), m, 0, 0, 0, p, false), h: hh };
}

/**
 * The top of a station's back wall, seen from above: what it is, its name and the model it runs on, written along it
 * (read from the front of the floor). Lies flat, `w` by `d`; its last `keep` on the right is left bare, for the light.
 */
export function wallTop(exec: string, word: string, name: string, model: string | null, w: number, d: number, off: boolean, p: THREE.Object3D, keep = 0, color?: string): THREE.Mesh {
  const Hp = 128, Wp = Math.max(256, Math.min(2048, Math.round((w / d) * Hp))), c = color ?? EXEC[exec] ?? EXEC.agent!, R = Wp - Math.round((keep / w) * Wp);
  const t = tex(Wp, Hp, (g) => {
    g.fillStyle = off ? '#4b525c' : P.navy; g.fillRect(0, 0, Wp, Hp);
    g.fillStyle = off ? '#6b727c' : c; g.fillRect(0, Hp - 10, Wp, 10);
    const b = Hp - 34; g.fillStyle = off ? '#6b727c' : c; rr(g, 12, 10, b, b, 12); g.fill();
    kindIcon(g, exec, 12 + b / 2, 10 + b / 2, b * 0.66, '#ffffff', 2);
    let x = 12 + b + 16;
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.font = font(F.sign, Hp * 0.3); g.fillStyle = off ? '#aab1ba' : c; g.fillText(word, x, Hp * 0.44); x += g.measureText(word).width + 18;
    const mw = model ? Math.min(R * 0.38, 40 + model.length * Hp * 0.2) : 0;
    const f = fit(g, name, R - x - mw - 24, Math.round(Hp * 0.5), Math.round(Hp * 0.26));
    g.font = font(F.sign, f.s); g.fillStyle = off ? '#c9ced4' : P.cream; g.fillText(f.text, x, Hp * 0.46);
    if (model) { const mf = fit(g, model, mw, Math.round(Hp * 0.3), Math.round(Hp * 0.18), F.mono); g.textAlign = 'right'; g.font = font(F.mono, mf.s); g.fillStyle = off ? '#9aa3ad' : '#c9ced4'; g.fillText(mf.text, R - 16, Hp * 0.46); }
  });
  return flat(mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }), 0, 0, 0, p, false));
}

/* ---------- stack light: off red, on green; call amber, and then a beacon turns on its top ---------- */
export type LampState = 'off' | 'call' | 'on';
export interface StackLight { g: THREE.Group; set(l: LampState): void; tick(t: number): void; top: number }
const LAMP: [LampState, string][] = [['off', '#ff4d3d'], ['call', '#ffb020'], ['on', '#35d46a']];
/** The beams of a beacon: two cones of amber light, bright at the lamp and fading out; one shape and one paint for all. */
let beam: { geo: THREE.ConeGeometry; mat: THREE.MeshBasicMaterial } | null = null;
function beams(): { geo: THREE.ConeGeometry; mat: THREE.MeshBasicMaterial } {
  if (beam) return beam;
  const L = 1.5, geo = new THREE.ConeGeometry(0.42, L, 20, 1, true);
  geo.translate(0, -L / 2, 0); /* the apex at the lamp, the cone along -y; turned, it points out */
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d')!, gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, '#555555'); gr.addColorStop(1, '#000000');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  const mat = new THREE.MeshBasicMaterial({ color: '#ffb020', alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  return (beam = { geo, mat });
}
export function stackLight(x: number, y: number, z: number, p: THREE.Object3D, s = 1): StackLight {
  const g = grp(x, y, z, p); g.scale.setScalar(s);
  cyl(0.045, 0.06, 0.1, M('#2a313b'), 0, 0.05, 0, g); cyl(0.02, 0.02, 0.2, M('#8a96a3', { metalness: 0.6 }), 0, 0.2, 0, g);
  const parts = new Map<LampState, THREE.Mesh>();
  LAMP.forEach(([k], i) => { parts.set(k, cyl(0.07, 0.07, 0.11, M('#333333'), 0, 0.36 + (2 - i) * 0.12, 0, g, 16, false)); });
  cyl(0.075, 0.075, 0.02, M('#2a313b'), 0, 0.72, 0, g);
  /* the beacon on top: a dome, a mirror turning inside it, and its two beams sweeping round */
  const call = G('#ffb020', 2.2).clone(), dim = M('#7a5a1c', { roughness: 0.3 });
  const dome = mesh(new THREE.SphereGeometry(0.075, 16, 8, 0, TAU, 0, PI / 2), dim, 0, 0.73, 0, g, false);
  const spin = grp(0, 0.77, 0, g); spin.visible = false;
  box(0.012, 0.05, 0.1, M('#f2f2f2', { metalness: 0.8, roughness: 0.15 }), 0, 0, 0, spin, false);
  const b = beams();
  for (const k of [1, -1]) mesh(b.geo, b.mat, 0, 0, 0, spin, false).rotation.z = (k * PI) / 2;
  let lit: LampState | null = null;
  return {
    g, top: y + 0.81 * s,
    set(l) {
      if (l === lit) return;
      lit = l;
      for (const [k, c] of LAMP) parts.get(k)!.material = k === l ? (k === 'call' ? call : G(c, 2.2)) : M(`#${new THREE.Color(c).multiplyScalar(0.28).getHexString()}`, { roughness: 0.3 });
      dome.material = l === 'call' ? call : dim; spin.visible = l === 'call';
    },
    tick(t) { if (lit === 'call') { call.emissiveIntensity = 1.6 + Math.sin(t * 9) * 0.6; spin.rotation.y = t * 4.5; } },
  };
}

/* ---------- a robot, the agent at work in a bay ---------- */
export type Face = 'work' | 'think' | 'sleep' | 'off' | 'error';
function drawFace(g: CanvasRenderingContext2D, w: number, h: number, st: unknown): void {
  g.fillStyle = '#071318'; g.fillRect(0, 0, w, h);
  const eyes = (k: number, dx: number, dy: number, c = '#8ff7d4') => {
    g.fillStyle = c;
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(w / 2 + s * w * 0.2 + dx * w, h * (0.48 + dy), h * 0.1, h * 0.16 * Math.max(0.1, k), 0, 0, TAU); g.fill(); }
  };
  if (st === 'work') { eyes(0.55, 0, 0.12); g.fillStyle = 'rgba(143,247,212,.18)'; g.fillRect(w * 0.12, h * 0.7, w * 0.76, h * 0.05); }
  else if (st === 'think') { eyes(1, 0.08, -0.12, '#ffd27a'); g.fillStyle = '#ffd27a'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(w * (0.4 + i * 0.1), h * 0.84, h * 0.045, 0, TAU); g.fill(); } }
  else if (st === 'sleep') { g.strokeStyle = '#7fa6c8'; g.lineWidth = h * 0.07; g.lineCap = 'round'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(w / 2 + s * w * 0.2 - h * 0.12, h * 0.52); g.lineTo(w / 2 + s * w * 0.2 + h * 0.12, h * 0.52); g.stroke(); } g.fillStyle = '#7fa6c8'; g.font = font(F.ui, h * 0.24); g.fillText('z', w * 0.78, h * 0.3); }
  else if (st === 'error') { g.strokeStyle = '#ff6a5c'; g.lineWidth = h * 0.1; g.lineCap = 'round'; for (const s of [-1, 1]) { const x = w / 2 + s * w * 0.2, y = h * 0.48, r = h * 0.12; g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); g.stroke(); } }
}
export interface Robot { root: THREE.Group; set(f: Face): void; tick(t: number): void }
export function robot(accent: string, p: THREE.Object3D): Robot {
  const root = grp(0, 0, 0, p), mS = M('#f3ede0', { roughness: 0.4 }), mA = M(accent, { roughness: 0.45 }), mD = M(P.dark, { roughness: 0.4 });
  const body = grp(0, 0, 0, root);
  cyl(0.2, 0.24, 0.12, mD, 0, 0.1, 0, body);
  const ringM = G('#8ff7d4', 1.6).clone(), ring = torus(0.215, 0.022, ringM, 0, 0.05, 0, body); ring.rotation.x = PI / 2;
  rbox(0.44, 0.38, 0.34, 0.14, mS, 0, 0.36, 0, body);
  rbox(0.3, 0.2, 0.03, 0.05, mA, 0, 0.38, 0.165, body);
  cyl(0.06, 0.07, 0.08, mD, 0, 0.58, 0, body);
  const head = grp(0, 0.62, 0, body);
  rbox(0.52, 0.38, 0.4, 0.13, mS, 0, 0.19, 0, head); rbox(0.44, 0.29, 0.04, 0.09, mD, 0, 0.19, 0.19, head);
  const face: Screen = screen(0.38, 0.24, (g, W, Hh, st) => drawFace(g, W, Hh, st), 0, 0.19, 0.212, head, 96, 1.5);
  for (const s of [-1, 1]) { const e = cyl(0.08, 0.08, 0.06, mA, s * 0.27, 0.2, 0, head); e.rotation.z = PI / 2; }
  cyl(0.012, 0.012, 0.16, mD, 0.1, 0.42, -0.02, head); ball(0.04, G(accent, 1.4), 0.1, 0.52, -0.02, head, 10, 8, false);
  const arms: { sh: THREE.Group; el: THREE.Group }[] = [];
  for (const s of [-1, 1]) {
    const sh = grp(s * 0.25, 0.44, 0, body); ball(0.065, mA, 0, 0, 0, sh, 10, 8); cap(0.045, 0.12, mS, 0, -0.1, 0, sh);
    const el = grp(0, -0.19, 0, sh); cap(0.04, 0.08, mS, 0, -0.06, 0, el); rbox(0.09, 0.05, 0.07, 0.02, mD, 0, -0.14, 0, el);
    arms.push({ sh, el }); sh.rotation.z = s * 0.12;
  }
  const ph = rnd() * 10;
  let st: Face | null = null;
  return {
    root,
    set(f) { if (f === st) return; st = f; face.repaint(f); ringM.color.set(f === 'work' || f === 'think' ? (f === 'think' ? '#ffd27a' : '#8ff7d4') : '#566270'); ringM.emissive.copy(ringM.color); },
    tick(t) {
      body.position.y = st === 'off' ? 0 : 0.03 + Math.sin(t * 2.6 + ph) * 0.025;
      if (st === 'work') {
        arms.forEach((a, i) => { const s = i ? 1 : -1; a.sh.rotation.set(-1.05 + Math.sin(t * 11 + i * 1.9) * 0.1, 0, s * 0.2); a.el.rotation.set(-0.55, 0, 0); });
        head.rotation.set(0.14 + Math.sin(t * 3 + ph) * 0.03, Math.sin(t * 0.9 + ph) * 0.1, 0);
      } else {
        arms.forEach((a, i) => { a.sh.rotation.set(Math.sin(t + i) * 0.05, 0, (i ? 1 : -1) * 0.14); a.el.rotation.set(-0.15, 0, 0); });
        head.rotation.set(st === 'off' || st === 'sleep' ? 0.25 : 0, st === 'think' ? Math.sin(t * 0.8 + ph) * 0.35 : 0, 0);
      }
    },
  };
}

/* ---------- a person: at a gate's table, at a desk ---------- */
export interface Person { root: THREE.Group; head: THREE.Group; arms: { sh: THREE.Group; el: THREE.Group }[]; sit(): void; work(t: number): void }
export function person(o: { shirt: string; skin?: string; hair?: string; headset?: boolean }, p: THREE.Object3D): Person {
  const skin = o.skin ?? P.skin[0], hair = o.hair ?? P.hair[0], root = grp(0, 0, 0, p), body = grp(0, 0, 0, root);
  const mS = M(skin), mH = M(hair, { roughness: 0.55 }), mSh = M(o.shirt), mP = M('#36414f'), mB = M('#5a3a26', { roughness: 0.5 });
  const legs: { hip: THREE.Group; knee: THREE.Group }[] = [];
  for (const s of [-1, 1]) {
    const hip = grp(s * 0.085, 0.32, 0, body); cap(0.072, 0.04, mP, 0, -0.06, 0, hip);
    const knee = grp(0, -0.13, 0, hip); cap(0.066, 0.03, mP, 0, -0.04, 0, knee); rbox(0.15, 0.1, 0.22, 0.045, mB, 0, -0.14, 0.025, knee);
    legs.push({ hip, knee });
  }
  const torso = grp(0, 0.32, 0, body);
  rbox(0.32, 0.13, 0.22, 0.06, mP, 0, 0.05, 0, torso); rbox(0.36, 0.3, 0.25, 0.1, mSh, 0, 0.24, 0, torso);
  const arms: { sh: THREE.Group; el: THREE.Group }[] = [];
  for (const s of [-1, 1]) {
    const sh = grp(s * 0.205, 0.34, 0, torso); ball(0.07, mSh, 0, 0, 0, sh, 10, 8); cap(0.058, 0.07, mSh, 0, -0.08, 0, sh);
    const el = grp(0, -0.16, 0, sh); cap(0.052, 0.05, mS, 0, -0.05, 0, el); ball(0.068, mS, 0, -0.13, 0, el, 10, 8);
    arms.push({ sh, el }); sh.rotation.z = s * 0.08;
  }
  const head = grp(0, 0.68, 0, body);
  ball(0.27, mS, 0, 0.25, 0, head, 20, 14).scale.set(1, 0.96, 0.96);
  for (const s of [-1, 1]) { const e = ball(0.046, M('#1a1414', { roughness: 0.25 }), s * 0.1, 0.255, 0.232, head, 10, 8, false); e.scale.set(0.72, 1.15, 0.45); }
  for (const s of [-1, 1]) { const b = ball(0.04, M('#f08a7a', { transparent: true, opacity: 0.38 }), s * 0.165, 0.15, 0.21, head, 8, 6, false); b.scale.set(1, 0.6, 0.3); }
  const top = mesh(new THREE.SphereGeometry(0.288, 20, 12, 0, TAU, 0, PI * 0.56), mH, 0, 0.27, -0.015, head); top.rotation.x = -0.42;
  rbox(0.42, 0.1, 0.14, 0.05, mH, 0, 0.44, 0.16, head).rotation.x = 0.5;
  if (o.headset) { const hm = M('#2a2f38'); torus(0.3, 0.02, hm, 0, 0.27, -0.02, head, PI); for (const s of [-1, 1]) cyl(0.075, 0.075, 0.05, hm, s * 0.29, 0.24, 0, head).rotation.z = PI / 2; }
  const ph = rnd() * 10;
  return {
    root, head, arms,
    sit() { for (const l of legs) { l.hip.rotation.x = -PI / 2; l.knee.rotation.x = PI / 2; } body.position.y = 0.1; },
    work(t) { arms.forEach((a, i) => { const s = i ? 1 : -1; a.sh.rotation.set(-0.95 + Math.sin(t * 9 + i * 2) * 0.06, 0, s * 0.28); a.el.rotation.set(-0.75, 0, 0); }); head.rotation.set(0.18, Math.sin(t * 0.5 + ph) * 0.18, 0); },
  };
}

/* ---------- the jointed arm: a turret, a shoulder, an elbow, a wrist that keeps the claw pointing down ---------- */
export interface ArmRig { g: THREE.Group; turret: THREE.Group; sh: THREE.Group; el: THREE.Group; wr: THREE.Group; claw: THREE.Group; spin: THREE.Group; fingers: THREE.Mesh[]; hold: THREE.Group; L1: number; L2: number; Lg: number; base: number; ring: THREE.MeshStandardMaterial }
export function armRig(color: string, p: THREE.Object3D): ArmRig {
  const g = grp(0, 0, 0, p), mC = M(color, { roughness: 0.42 }), mD = M(P.dark, { roughness: 0.4 }), mJ = M('#e7e1d3', { roughness: 0.4 });
  rbox(0.8, 0.1, 0.8, 0.08, M('#3b4655'), 0, 0.05, 0, g);
  cyl(0.3, 0.36, 0.16, mD, 0, 0.18, 0, g);
  const ring = G(color, 1.2).clone(); torus(0.31, 0.025, ring, 0, 0.27, 0, g).rotation.x = PI / 2;
  const turret = grp(0, 0.28, 0, g); cyl(0.24, 0.26, 0.2, mC, 0, 0.1, 0, turret);
  const sh = grp(0, 0.3, 0, turret); cyl(0.13, 0.13, 0.3, mJ, 0, 0, 0, sh).rotation.x = PI / 2;
  const L1 = 0.9, L2 = 0.82, Lg = 0.4;
  rbox(0.18, L1, 0.2, 0.08, mC, 0, L1 / 2, 0, sh);
  const el = grp(0, L1, 0, sh); cyl(0.11, 0.11, 0.26, mJ, 0, 0, 0, el).rotation.x = PI / 2;
  rbox(0.15, L2, 0.16, 0.07, mC, 0, L2 / 2, 0, el);
  const wr = grp(0, L2, 0, el); cyl(0.08, 0.08, 0.2, mJ, 0, 0, 0, wr).rotation.x = PI / 2;
  const claw = grp(0, 0.06, 0, wr), spin = grp(0, 0, 0, claw);
  cyl(0.12, 0.1, 0.08, mD, 0, -0.02, 0, spin); box(0.56, 0.04, 0.1, mD, 0, -0.07, 0, spin);
  const fingers = [-1, 1].map((s) => rbox(0.05, 0.22, 0.26, 0.02, mD, s * 0.23, -0.19, 0, spin));
  const hold = grp(0, -(Lg - 0.06), 0, spin);
  return { g, turret, sh, el, wr, claw, spin, fingers, hold, L1, L2, Lg, base: 0.58, ring };
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
/** Put the hold point (the bottom of a crate held) at (dx, y, dz) from the arm's base; open 0..1; cy: the crate's yaw. */
export function reach(r: ArmRig, dx: number, y: number, dz: number, open: number, cy: number | null): void {
  const yaw = Math.atan2(-dz, dx), rad = Math.hypot(dx, dz), h = y + r.Lg - r.base;
  const D = clamp(Math.hypot(rad, h), 0.2, r.L1 + r.L2 - 0.001);
  const alpha = Math.atan2(rad, h), beta = Math.acos(clamp((r.L1 * r.L1 + D * D - r.L2 * r.L2) / (2 * r.L1 * D), -1, 1));
  const phi = Math.acos(clamp((r.L1 * r.L1 + r.L2 * r.L2 - D * D) / (2 * r.L1 * r.L2), -1, 1));
  const t1 = alpha - beta, t2 = PI - phi, t3 = PI - t1 - t2;
  r.turret.rotation.y = yaw; r.sh.rotation.z = -t1; r.el.rotation.z = -t2; r.wr.rotation.z = -t3;
  const sp = 0.235 + open * 0.1; r.fingers[0]!.position.x = -sp; r.fingers[1]!.position.x = sp;
  r.claw.updateWorldMatrix(true, false); r.claw.getWorldQuaternion(_q).invert();
  _q2.setFromAxisAngle(_Y, (cy ?? yaw) - PI / 2); r.spin.quaternion.copy(_q.multiply(_q2));
}
export const armHue = (m: Parameters<typeof armColor>[0]): string => armColor(m, { plain: '#f26b38', sorts: '#e9b23c' });

/* ---------- small things ---------- */
/** A word painted flat on a plinth or the floor, outlined dark so that it reads on whatever it lies on. */
export function floorWord(text: string, w: number, h: number, x: number, z: number, y: number, color: string, p: THREE.Object3D): THREE.Mesh {
  return decal((g, W, Hh) => {
    const f = fit(g, text, W * 0.9, Hh * 0.72, Hh * 0.3), cx = W / 2, cy = Hh / 2 + Hh * 0.05;
    g.font = font(F.sign, f.s); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(28,22,18,.82)'; g.lineWidth = Math.max(4, f.s * 0.2); g.strokeText(f.text, cx, cy);
    g.fillStyle = color; g.fillText(f.text, cx, cy);
  }, w, h, x, z, y, p, 256);
}
/** A tray with rollers: what is done and waits, on a station's side. */
export function tray(w: number, d: number, p: THREE.Object3D): THREE.Group {
  const g = grp(0, 0, 0, p);
  rbox(w, 0.2, d, 0.05, M(P.steel), 0, H.plinth + 0.1, 0, g);
  const n = Math.max(2, Math.floor(d / 0.18));
  for (let k = 0; k < n; k++) cyl(0.035, 0.035, w - 0.08, M(P.roller, { metalness: 0.6, roughness: 0.3 }), 0, H.plinth + 0.22, -d / 2 + 0.09 + (k * (d - 0.18)) / Math.max(1, n - 1), g, 10, false).rotation.z = PI / 2;
  return g;
}
/** The hazard mat of what is set aside. */
export function hazardMat(w: number, d: number, p: THREE.Object3D): THREE.Group {
  const g = grp(0, 0, 0, p);
  rbox(w, 0.06, d, 0.03, M('#2b3138'), 0, H.plinth + 0.03, 0, g);
  decal((c, W, Hh) => { c.fillStyle = '#f5c330'; c.fillRect(0, 0, W, Hh); c.fillStyle = P.ink; const s = 18; for (let x = -Hh; x < W + Hh; x += s * 2) { c.beginPath(); c.moveTo(x, Hh); c.lineTo(x + s, Hh); c.lineTo(x + s + Hh, 0); c.lineTo(x + Hh, 0); c.fill(); } c.clearRect(10, 10, W - 20, Hh - 20); }, w, d, 0, 0, H.plinth + 0.065, g, 128);
  return g;
}
/** A darker shade, for what is switched off. */
export const dim = (c: string): string => darker(c, 0.2);
