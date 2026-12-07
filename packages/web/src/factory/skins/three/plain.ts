/**
 * The boxes of the floor at the working level (`../../zoomLevel.ts`): no desks, robots or painted plates, a plain volume
 * in its kind's colour and a standing sign that always faces the camera (its kind's icon, its name, a zone's count). A
 * station keeps its light. What the sign says is decided by `../../signs.ts`; this only builds it.
 */
import type { BoxView, StationView } from '../../scene';
import { drawLogo } from '../../logos';
import { logoOf, signBg, signOf, type Sign } from '../../signs';
import { Lru } from '../../lru';
import { THREE, M, F, box, rbox, grp, tex, rr, fit, font, kindIcon, lighter, made } from './kit';
import type { Model } from './machines';
import { stackLight } from './parts';

/** How high the block of each kind stands: the crates of the box sit on it. */
const TOP: Record<string, number> = { station: 0.5, status: 0.5, dock: 0.36, exit: 0.36, port: 0.16, zone: 0.03 };
/** The sign's height on the floor, in tiles, and how far it stands over the block. */
const SIGN_H = 0.8, SIGN_LIFT = 0.35;

/** The painted signs, the last ones used kept: a zone's count changes its sign, and a page stays open for days. */
const signs = new Lru<string, { t: THREE.CanvasTexture; aspect: number }>(96, ({ t }) => { const i = made.indexOf(t); if (i >= 0) made.splice(i, 1); t.dispose(); });
function signTex(s: Sign): { t: THREE.CanvasTexture; aspect: number } {
  const k = JSON.stringify(s);
  let got = signs.get(k);
  if (got) return got;
  const Hh = 128, pad = 26, icon = s.kind in ICON_KINDS ? 72 : 0, pill = s.count != null ? 30 + String(s.count).length * 30 : 0;
  const probe = document.createElement('canvas').getContext('2d')!;
  const f = fit(probe, s.text, 900, 70, 40, F.sign);
  probe.font = font(F.sign, f.s);
  const W = Math.round(pad * 2 + (icon ? icon + 18 : 0) + probe.measureText(f.text).width + (pill ? pill + 18 : 0));
  const t = tex(W, Hh, (g) => {
    g.fillStyle = s.kind === 'zone' ? '#ffffff' : signBg(s.color); rr(g, 3, 3, W - 6, Hh - 6, 22); g.fill();
    if (s.kind === 'zone') { g.fillStyle = s.color; rr(g, 3, 3, 18, Hh - 6, 9); g.fill(); }
    let x = pad + (s.kind === 'zone' ? 10 : 0);
    if (icon) { kindIcon(g, s.kind, x + icon / 2, Hh / 2, icon, '#ffffff', 2.6); x += icon + 18; }
    g.fillStyle = s.kind === 'zone' ? '#18181b' : '#ffffff'; g.font = font(F.sign, f.s); g.textBaseline = 'middle'; g.fillText(f.text, x, Hh / 2 + 4);
    if (pill) {
      x += probe.measureText(f.text).width + 18;
      g.fillStyle = '#18181b'; rr(g, x, Hh / 2 - 34, pill, 68, 34); g.fill();
      g.fillStyle = '#ffffff'; g.font = font(F.mono, 50); g.textAlign = 'center'; g.fillText(String(s.count), x + pill / 2, Hh / 2 + 3);
    }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  got = { t, aspect: W / Hh };
  signs.set(k, got);
  return got;
}
/** The logos plastered on the blocks (`../../logos.ts`), one a logo and an ink: a light disc, the logo stroked over it. */
const logos = new Lru<string, THREE.CanvasTexture>(48, (t) => { const i = made.indexOf(t); if (i >= 0) made.splice(i, 1); t.dispose(); });
function logoTex(key: string, ink: string): THREE.CanvasTexture {
  const k = `${key}|${ink}`;
  let got = logos.get(k);
  if (got) return got;
  const S = 256;
  got = tex(S, S, (g) => {
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2); g.fill();
    drawLogo(g, key, S / 2, S / 2, S * 0.62, ink, 2.1);
  });
  logos.set(k, got);
  return got;
}
/** The logo on the top of a block, as large as it allows. */
function plaster(v: BoxView, s: Sign, w: number, d: number, top: number, g: THREE.Object3D): void {
  const key = logoOf(v); if (!key) return;
  const side = Math.min(2.2, Math.min(w, d) * 0.62); if (side < 0.3) return;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(side, side), new THREE.MeshBasicMaterial({ map: logoTex(key, signBg(s.color)), transparent: true, toneMapped: false, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(0, top + 0.004, 0); g.add(mesh);
}

/** The kinds whose icon `kindIcon` draws: the stations that run something. */
const ICON_KINDS: Record<string, true> = { agent: true, skill: true, panel: true, script: true, jev: true, split: true, human_gate: true, dispatch: true, native: true, chief: true };

/** The key of a box at the working level: built again when its sign or its place changes. */
export function plainKey(v: BoxView): string | null {
  const s = signOf(v); if (!s) return null;
  const m = v.m;
  return ['plain', v.kind, m.x, m.y, m.w, m.h, JSON.stringify(s)].join('|');
}

/**
 * A box at the working level: a plain volume, its sign, and for a station its light. At the map (`flat`), only its
 * footprint in its colour: its name and its tickets are painted over it at a fixed size on the screen.
 */
export function plain(v: BoxView, root: THREE.Object3D, flat = false): Model | null {
  const s = signOf(v), key = plainKey(v);
  if (!s || !key) return null;
  const m = v.m, w = m.w, d = m.h, top = flat ? 0.04 : TOP[v.kind] ?? 0.36, g = grp(m.x + w / 2, 0, m.y + d / 2, root);
  if (v.kind === 'zone') {
    box(w - 0.1, 0.02, d - 0.1, M(s.color, { transparent: true, opacity: 0.16, depthWrite: false }), 0, 0.012, 0, g, false);
    const rim = M(s.color), t = 0.08, rh = 0.08;
    box(w - 0.1, rh, t, rim, 0, rh / 2, -d / 2 + 0.05 + t / 2, g); box(w - 0.1, rh, t, rim, 0, rh / 2, d / 2 - 0.05 - t / 2, g);
    box(t, rh, d - 0.1, rim, -w / 2 + 0.05 + t / 2, rh / 2, 0, g); box(t, rh, d - 0.1, rim, w / 2 - 0.05 - t / 2, rh / 2, 0, g);
  } else if (flat) {
    box(w - 0.08, top, d - 0.08, M(s.color, { roughness: 0.8 }), 0, top / 2, 0, g);
  } else {
    box(w - 0.08, 0.08, d - 0.08, M(s.color), 0, 0.04, 0, g);
    rbox(w - 0.16, top - 0.06, d - 0.16, 0.05, M(lighter(s.color, 0.3), { roughness: 0.7 }), 0, 0.06 + (top - 0.06) / 2, 0, g);
  }
  plaster(v, s, w, d, top, g);
  if (flat) return { g, key, height: top };
  const { t, aspect } = signTex(s), sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, toneMapped: false }));
  const sh = Math.min(SIGN_H, 0.5 + d * 0.2), sw = Math.min(sh * aspect, Math.max(w, 2.2) * 1.3);
  sp.scale.set(sw, sw / aspect, 1); sp.center.set(0.5, 0); sp.position.set(0, Math.max(top, 0.1) + SIGN_LIFT, -d / 2 + 0.2); g.add(sp);
  if (v.kind === 'station') {
    const lx = w / 2 - 0.3, lz = -d / 2 + 0.3, light = stackLight(lx, top, lz, g, 0.95);
    return {
      g, key, height: top,
      lamp: { x: m.x + w / 2 + lx, y: m.y + d / 2 + lz, h: top + 0.4 },
      sync(vv, tt) { light.set((vv as StationView).lamp); light.tick(tt); },
    };
  }
  return { g, key, height: top };
}
