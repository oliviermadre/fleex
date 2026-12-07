/**
 * The kit the 3D floor is built with (the cartoon art direction of the 3D mock-up, `docs/factory/`): its palette,
 * matte materials cached by colour, rounded boxes, signs and screens painted on canvases, the pictograms of the kinds
 * of machine and the glyphs of the types of ticket.
 *
 * Units: a tile of the floor is one. Space is three.js's: x the floor's x, y up, z the floor's y.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export { THREE };
export const PI = Math.PI, TAU = Math.PI * 2;
export const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (t: number): number => { const u = clamp(t); return u * u * (3 - 2 * u); };

/** A pseudo-random sequence that starts again where it is told: the decor is the same at every build. */
let seed = 7;
export const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const reseed = (s: number): void => { seed = Math.max(1, Math.floor(s) % 2147483646); };

/** The world's colours (the meanings, a ticket's type or a machine's kind, are the app's: see `models.ts`). */
export const P = {
  ink: '#1b2430', navy: '#22303f', steel: '#3a4b5c', steelHi: '#5d7287', cream: '#f6ecd6', paper: '#fff8e8',
  brass: '#e9b23c', brassDk: '#a8761c', orange: '#f26b38', red: '#d9473b', teal: '#2fb5a3', mint: '#8fe3c8',
  brick: '#b5563e', brickDk: '#7c3526', wood: '#c98a4b', woodDk: '#8c5a2b', rubber: '#2b2f36', dark: '#2b3340', leg: '#2a3542', roller: '#8a96a3',
  skin: ['#f3c9a5', '#e0a77e', '#b97a52', '#8a5536', '#f7d9bd'], hair: ['#5a3420', '#2b1d16', '#d9a24a', '#a8452a', '#e8e0d0', '#3b2a4a'],
} as const;

/** The fonts of the signs: the app's own, heavy for what is painted on a plate. */
export const F = { sign: '800 {s}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif', ui: '600 {s}px ui-sans-serif, system-ui, sans-serif', mono: '700 {s}px ui-monospace, "SF Mono", Menlo, Consolas, monospace' };
export const font = (f: string, s: number): string => f.replace('{s}', s.toFixed(0));

/* ---------- materials: matte, saturated, cached by colour ---------- */
const mats = new Map<string, THREE.MeshStandardMaterial>();
export function M(color: string, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const k = color + JSON.stringify(o);
  let m = mats.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, ...o }); mats.set(k, m); }
  return m;
}
/** What glows: its own light, as strong as `base`. */
export function G(color: string, base = 1.4): THREE.MeshStandardMaterial {
  const k = `g${color}${base}`;
  let m = mats.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: base, roughness: 0.4 }); m.userData.base = base; mats.set(k, m); }
  return m;
}
export const glass = (tint = '#bfe3ff', op = 0.28): THREE.MeshStandardMaterial => M(tint, { transparent: true, opacity: op, roughness: 0.05, metalness: 0.1, depthWrite: false });
export const darker = (c: string, k = 0.12): string => `#${new THREE.Color(c).offsetHSL(0, 0, -k).getHexString()}`;
export const lighter = (c: string, k = 0.8): string => `#${new THREE.Color(c).lerp(new THREE.Color('#ffffff'), k).getHexString()}`;
export const deep = (c: string, k: number): string => `#${new THREE.Color(c).offsetHSL(0, 0.04, -k).getHexString()}`;

/* ---------- shapes, cached by size; each one is put in the group given ---------- */
const geos = new Map<string, THREE.BufferGeometry>();
const geo = <T extends THREE.BufferGeometry>(k: string, f: () => T): T => { let g = geos.get(k); if (!g) { g = f(); geos.set(k, g); } return g as T; };
export function mesh(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, shadow = true): THREE.Mesh {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; p.add(o); return o;
}
export const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, shadow = true): THREE.Mesh =>
  mesh(geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), m, x, y, z, p, shadow);
export function rbox(w: number, h: number, d: number, r: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, shadow = true): THREE.Mesh {
  const q = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
  return mesh(geo(`r${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${q.toFixed(3)}`, () => new RoundedBoxGeometry(w, h, d, 2, q)), m, x, y, z, p, shadow);
}
export const cyl = (r1: number, r2: number, h: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, seg = 20, shadow = true): THREE.Mesh =>
  mesh(geo(`c${r1},${r2},${h},${seg}`, () => new THREE.CylinderGeometry(r1, r2, h, seg)), m, x, y, z, p, shadow);
export const ball = (r: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, ws = 18, hs = 12, shadow = true): THREE.Mesh =>
  mesh(geo(`s${r},${ws},${hs}`, () => new THREE.SphereGeometry(r, ws, hs)), m, x, y, z, p, shadow);
export const cap = (r: number, l: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D): THREE.Mesh =>
  mesh(geo(`k${r},${l}`, () => new THREE.CapsuleGeometry(r, l, 4, 10)), m, x, y, z, p);
export const torus = (r: number, t: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, arc = TAU): THREE.Mesh =>
  mesh(geo(`t${r},${t},${arc}`, () => new THREE.TorusGeometry(r, t, 8, 32, arc)), m, x, y, z, p, false);
export function grp(x: number, y: number, z: number, p: THREE.Object3D): THREE.Group { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; }
export function flat<T extends THREE.Object3D>(o: T): T { o.rotation.x = -PI / 2; return o; }

/* ---------- textures painted by code ---------- */
type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void;
/** What is painted on canvases is let go with the world: every texture made is listed here. */
export const made: THREE.Texture[] = [];
export function tex(w: number, h: number, paint: Paint, rep: [number, number] = [1, 1]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  paint(c.getContext('2d')!, c.width, c.height);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; made.push(t);
  return t;
}
export const rr = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void => { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); };
export function grain(g: CanvasRenderingContext2D, w: number, h: number, amt: number): void {
  const id = g.getImageData(0, 0, w, h), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * amt; d[i] = d[i]! + n; d[i + 1] = d[i + 1]! + n; d[i + 2] = d[i + 2]! + n; }
  g.putImageData(id, 0, 0);
}
/** Text fitted in a width: smaller down to `min`, then cut with an ellipsis. */
export function fit(g: CanvasRenderingContext2D, text: string, maxW: number, size: number, min: number, f = F.sign): { text: string; s: number } {
  for (let s = size; s > min; s -= 1) { g.font = font(f, s); if (g.measureText(text).width <= maxW) return { text, s }; }
  g.font = font(f, min);
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return { text: t === text ? t : `${t.trimEnd()}…`, s: min };
}

export interface SignOpts { bg?: string; fg?: string; border?: string; bw?: number; r?: number; size?: number; min?: number; pad?: number; left?: boolean; font?: string; icon?: (g: CanvasRenderingContext2D, x: number, y: number, s: number) => void; glow?: number; both?: boolean }
export function signTex(text: string, W: number, H: number, o: SignOpts = {}): THREE.CanvasTexture {
  return tex(W, H, (g) => {
    const r = o.r ?? H * 0.22;
    if (o.bg) { g.fillStyle = o.bg; rr(g, 2, 2, W - 4, H - 4, r); g.fill(); }
    if (o.border) { g.strokeStyle = o.border; g.lineWidth = o.bw ?? 6; rr(g, 8, 8, W - 16, H - 16, r - 5); g.stroke(); }
    let x0 = o.pad ?? H * 0.28;
    if (o.icon) { o.icon(g, x0 + H * 0.3, H / 2, H * 0.62); x0 += H * 0.78; }
    const f = fit(g, text, W - x0 - (o.pad ?? H * 0.28), o.size ?? H * 0.56, o.min ?? H * 0.3, o.font ?? F.sign);
    g.font = font(o.font ?? F.sign, f.s); g.fillStyle = o.fg ?? P.ink; g.textBaseline = 'middle';
    const left = !!o.icon || !!o.left; g.textAlign = left ? 'left' : 'center';
    g.fillText(f.text, left ? x0 : W / 2, H / 2 + H * 0.04);
  });
}
/** A plate with a word on it, `w` by `h` tiles, standing (turn it flat with `flat`). */
export function sign(text: string, w: number, h: number, o: SignOpts, x: number, y: number, z: number, p: THREE.Object3D): THREE.Mesh {
  const t = signTex(text, 512, Math.max(16, Math.round((512 * h) / w)), o);
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, transparent: !o.bg, alphaTest: o.bg ? 0 : 0.05, side: o.both ? THREE.DoubleSide : THREE.FrontSide });
  if (o.glow) { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = t; m.emissiveIntensity = o.glow; }
  return mesh(geo(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h)), m, x, y, z, p, false);
}
/** Paint lying on the floor (or on what it is put on), `w` along x by `d` along z. */
export function decal(painter: Paint, w: number, d: number, x: number, z: number, y: number, p: THREE.Object3D, px = 256, op = 1): THREE.Mesh {
  const t = tex(Math.round(px * Math.max(1, w / d)), Math.round(px * Math.max(1, d / w)), painter);
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity: op, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return flat(mesh(new THREE.PlaneGeometry(w, d), m, x, y, z, p, false));
}
/** A board painted once: a counter, a plate of several lines. */
export function board(w: number, h: number, painter: Paint, p: THREE.Object3D, px = 512, glowK = 0): THREE.Mesh {
  const t = tex(px, Math.round((px * h) / w), painter);
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, transparent: true, alphaTest: 0.02 });
  if (glowK) { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = t; m.emissiveIntensity = glowK; }
  const s = mesh(new THREE.PlaneGeometry(w, h), m, 0, 0, 0, p, false); s.userData.tex = t; return s;
}
/** A screen: a canvas painted again when told (`repaint`). */
export interface Screen { mesh: THREE.Mesh; repaint: (...a: unknown[]) => void }
export function screen(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number, ...a: unknown[]) => void, x: number, y: number, z: number, p: THREE.Object3D, px = 128, bright = 1.2): Screen {
  const c = document.createElement('canvas'); c.width = px; c.height = Math.max(1, Math.round((px * h) / w));
  const g = c.getContext('2d')!, t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; made.push(t);
  const m = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: t, emissiveIntensity: bright, roughness: 0.25 });
  const o = mesh(geo(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h)), m, x, y, z, p, false);
  const repaint = (...a: unknown[]) => { draw(g, c.width, c.height, ...a); t.needsUpdate = true; };
  repaint();
  return { mesh: o, repaint };
}
export function frameBoard(g: CanvasRenderingContext2D, W: number, H: number, title: string | null, o: { bg?: string; edge?: string; ts?: number } = {}): void {
  g.fillStyle = o.bg ?? P.ink; rr(g, 2, 2, W - 4, H - 4, 18); g.fill();
  g.strokeStyle = o.edge ?? P.brass; g.lineWidth = 5; rr(g, 10, 10, W - 20, H - 20, 12); g.stroke();
  if (title) { g.fillStyle = o.edge ?? P.brass; g.font = font(F.sign, o.ts ?? 30); g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(title, 28, 24); }
}
/** A number in flap tiles. */
export function flaps(g: CanvasRenderingContext2D, text: string, x: number, y: number, cw: number, ch: number, o: { tile?: string; ink?: string } = {}): void {
  g.font = font(F.mono, ch * 0.78); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < text.length; i++) {
    const cx = x + i * (cw + 6);
    g.fillStyle = o.tile ?? '#26303c'; rr(g, cx, y, cw, ch, 8); g.fill();
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(cx, y + ch / 2 - 1.5, cw, 3);
    g.fillStyle = o.ink ?? P.cream; g.fillText(text[i]!, cx + cw / 2, y + ch / 2 + 2);
  }
}
export const fmt = (n: number): string => (n >= 10000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.0', '')}k` : String(n));

/* ---------- pictograms: the kinds of machine (as `machineArt.ts` draws them), the types of ticket ---------- */
const ICONS: Record<string, string[]> = {
  desk: ['M3 5h18v11H3z', 'M9 20h6', 'M12 16v4'],
  intake: ['M12 3v10', 'M8 9l4 4 4-4', 'M4 14v5h16v-5'],
  webhook: ['M13 2L4 14h7l-1 8 9-12h-7z'],
  scheduler: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M12 7v5l3 2'],
  jev: ['M5 4.500h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9.500L6 16.500V13.500H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z', 'M8.300 7.600a1.800 1.800 0 1 1 2.600 1.600c-.600.300-.900.700-.900 1.300', 'M10 12.300v.100', 'M17 17h4', 'M14.500 20.500h6.500'],
  split: ['M3 8.5h6.5v7H3z', 'M9.5 12h3', 'M12.5 5.500v13', 'M12.5 5.500h2.500', 'M12.5 12h2.500', 'M12.5 18.5h2.500', 'M15 3.500h6v4h-6z', 'M15 10h6v4h-6z', 'M15 16.5h6v4h-6z'],
  script: ['M4.500 5h15a1.500 1.500 0 0 1 1.500 1.500v11a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500v-11A1.500 1.500 0 0 1 4.500 5z', 'M7.500 9.500l3 2.500-3 2.500', 'M12.500 15h4'],
  agent: ['M7.5 8h9a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.500v-6A2.5 2.5 0 0 1 7.500 8z', 'M12 8V4.600', 'M11 3.600a1 1 0 1 0 2 0a1 1 0 1 0-2 0', 'M8.400 13a.9.9 0 1 0 1.800 0a.9.9 0 1 0-1.800 0', 'M13.800 13a.9.9 0 1 0 1.800 0a.9.9 0 1 0-1.800 0', 'M9.500 16.200h5', 'M2.500 12v3', 'M21.500 12v3'],
  skill: ['M14.700 6.300a4 4 0 0 0-5.200 5.200L4 17v3h3l5.500-5.500a4 4 0 0 0 5.200-5.200l-2.600 2.600-2.300-.7-.7-2.300z'],
  panel: ['M5 9a2.400 2.400 0 1 0 4.800 0A2.400 2.400 0 1 0 5 9', 'M14.200 9a2.400 2.400 0 1 0 4.800 0a2.400 2.400 0 1 0-4.800 0', 'M9.600 16a2.400 2.400 0 1 0 4.800 0a2.400 2.400 0 1 0-4.800 0'],
  dispatch: ['M3 12h7', 'M10 12l4-6h6', 'M10 12h10', 'M10 12l4 6h6'],
  human_gate: ['M12 3l7 3v5.200c0 4.300-2.900 7.300-7 8.800-4.100-1.500-7-4.500-7-8.800V6z', 'M8.800 12l2.300 2.300 4.200-4.400'],
  native: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M8 12.200l2.800 2.800 5.200-5.600'],
};
export function kindIcon(g: CanvasRenderingContext2D, exec: string, x: number, y: number, side: number, color: string, lw = 2.4): void {
  g.save(); g.translate(x - side / 2, y - side / 2); g.scale(side / 24, side / 24);
  g.strokeStyle = color; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round';
  g.stroke(new Path2D((ICONS[exec] ?? ICONS.agent!).join(' ')));
  g.restore();
}
/** A ticket type's glyph, centred on x, y in a box of side s. */
export function glyph(g: CanvasRenderingContext2D, type: string, x: number, y: number, s: number, ink: string, bg = '#000000'): void {
  g.save(); g.translate(x - s / 2, y - s / 2); g.scale(s / 100, s / 100);
  g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = 10; g.lineCap = 'round'; g.lineJoin = 'round';
  if (type === 'build') { g.save(); g.translate(50, 50); g.rotate(-0.7); g.fillRect(-7, -6, 14, 52); g.beginPath(); g.roundRect(-32, -36, 64, 28, 6); g.fill(); g.restore(); }
  else if (type === 'fix') { g.beginPath(); g.ellipse(50, 58, 20, 25, 0, 0, TAU); g.fill(); g.beginPath(); g.arc(50, 28, 13, 0, TAU); g.fill(); for (const s2 of [-1, 1]) for (const yy of [46, 60, 74]) { g.beginPath(); g.moveTo(50 + s2 * 18, yy); g.lineTo(50 + s2 * 38, yy - 8 + (yy - 60) * 0.4); g.stroke(); } }
  else if (type === 'review') { g.lineWidth = 11; g.beginPath(); g.moveTo(6, 50); g.quadraticCurveTo(50, 6, 94, 50); g.quadraticCurveTo(50, 94, 6, 50); g.stroke(); g.beginPath(); g.arc(50, 50, 15, 0, TAU); g.fill(); }
  else if (type === 'ops') { g.beginPath(); for (let i = 0; i < 16; i++) { const a = (i * TAU) / 16, r = i % 2 ? 42 : 31; g.lineTo(50 + Math.cos(a) * r, 50 + Math.sin(a) * r); } g.fill(); g.fillStyle = bg; g.beginPath(); g.arc(50, 50, 13, 0, TAU); g.fill(); }
  else if (type === 'lead') { g.fillRect(14, 12, 9, 80); g.beginPath(); g.moveTo(23, 14); g.lineTo(86, 28); g.lineTo(23, 52); g.fill(); }
  else if (type === 'think') { g.beginPath(); g.arc(50, 40, 27, PI * 0.8, PI * 2.2); g.lineTo(62, 74); g.lineTo(38, 74); g.closePath(); g.fill(); g.fillRect(38, 80, 24, 9); }
  else { g.beginPath(); g.roundRect(22, 22, 56, 56, 10); g.fill(); }
  g.restore();
}
