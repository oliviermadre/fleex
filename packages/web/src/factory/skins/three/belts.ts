/**
 * The belts of the 3D floor: a band on a steel frame, a rail on each side where nothing comes in or goes on, a quarter
 * circle where a belt turns (`BeltView.bend`). The bands of every belt of a speed are one texture, moved with the
 * belts' clock (`Scene.turn`): the chevrons run as the 2D skins run theirs, at the pace the server gives.
 *
 * Straight tiles are drawn as instances (a floor holds hundreds of them); bends, bridges, gantries and tolls one by one.
 */
import type { BeltView, BridgeView } from '../../scene';
import { DX, DY } from '../../types';
import { CHEVRON_FAST, CHEVRON_PACE } from '../fleex';
import { THREE, M, P, PI, rbox, box, cyl, grp, mesh, tex, rnd, board, rr, F, font, fit, clamp } from './kit';
import { H, TOTE } from './parts';

/** How far a gantry's stamp comes down: from its pad's rest (1.1 - 0.18) to the top of the biggest crate a belt carries. */
/** How long a blow's ring and flash last, in milliseconds. */
const STAMP_FX_MS = 450;
const STAMP_DROP = 1.1 - 0.18 - (H.belt + TOTE.h * 0.95) - 0.005;

/** The angle a belt's direction turns the x axis to, round the vertical (three.js's y), the floor's y being z. */
export const dirAng = (d: number): number => [0, -PI / 2, PI, PI / 2][((d % 4) + 4) % 4]!;

function bandTex(fast: boolean): THREE.CanvasTexture {
  /* two chevrons a tile, as the flat skins draw them: one every half tile */
  const t = tex(128, 128, (g, w, h) => {
    g.fillStyle = fast ? '#253247' : '#30353d'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) { g.fillStyle = `rgba(255,255,255,${0.02 + rnd() * 0.03})`; g.fillRect(0, y, w, 1); }
    g.strokeStyle = fast ? 'rgba(120,190,255,.62)' : 'rgba(255,214,120,.45)'; g.lineWidth = 10; g.lineJoin = 'round'; g.lineCap = 'round';
    for (const x0 of [8, 72]) { g.beginPath(); g.moveTo(x0, 34); g.lineTo(x0 + 34, 64); g.lineTo(x0, 94); g.stroke(); }
  });
  return t;
}

const ARC = 14;
/** A point of the quarter circle a bend follows, from the side it comes in by (di) to the side it leaves by (dO), at radius r round the corner, angle th. */
function arcPt(di: number, dO: number, r: number, th: number): [number, number] {
  return [(-Math.cos(th) * DX[dO]! + Math.sin(th) * DX[di]!) * r + (DX[dO]! - DX[di]!) * 0.5, (-Math.cos(th) * DY[dO]! + Math.sin(th) * DY[di]!) * r + (DY[dO]! - DY[di]!) * 0.5];
}
/** A slab of a quarter ring, from r0 to r1, its top at `top`, `depth` thick. */
function sector(di: number, dO: number, r0: number, r1: number, top: number, depth: number, mat: THREE.Material, g: THREE.Object3D): void {
  const pos: number[] = [], idx: number[] = [];
  const ring = (y: number) => { const at = pos.length / 3; for (let k = 0; k <= ARC; k++) for (const r of [r0, r1]) { const [x, z] = arcPt(di, dO, r, (k / ARC) * PI / 2); pos.push(x, y, z); } return at; };
  const a = ring(top), b = ring(top - depth);
  /* every face turned out: the top up, the bottom down, the rims out (a winding that faces up whichever way the bend turns) */
  const up = (p: number, q: number, r: number) => { const ax = pos[q * 3]! - pos[p * 3]!, az = pos[q * 3 + 2]! - pos[p * 3 + 2]!, bx = pos[r * 3]! - pos[p * 3]!, bz = pos[r * 3 + 2]! - pos[p * 3 + 2]!; return az * bx - ax * bz > 0; };
  for (let k = 0; k < ARC; k++) {
    const i = k * 2, quad = (o: number, p: number, q: number, r: number, s: number, faceUp: boolean) => {
      const [A, B, C, D] = [o + p, o + q, o + r, o + s];
      if (up(A, B, C) === faceUp) idx.push(A, B, C, B, D, C); else idx.push(A, C, B, B, C, D);
    };
    quad(a, i, i + 1, i + 2, i + 3, true);
    quad(b, i, i + 1, i + 2, i + 3, false);
  }
  /* the rims: inner and outer */
  for (const side of [0, 1]) for (let k = 0; k < ARC; k++) { const p = a + k * 2 + side, q = a + (k + 1) * 2 + side, r = b + k * 2 + side, s = b + (k + 1) * 2 + side; idx.push(p, r, q, q, r, s); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true;
  (mat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  g.add(m);
}
/**
 * The band of a bend: its texture follows the arc, so the chevrons turn with it. The arc takes one whole tile of the
 * texture, as a straight tile does: the chevrons leave the bend where the next tile's begin, never half a step apart.
 */
function curveBand(di: number, dO: number, mat: THREE.Material, g: THREE.Object3D): void {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let k = 0; k <= ARC; k++) for (const [j, r] of [[0, 0.11], [1, 0.89]] as const) { const th = (k / ARC) * PI / 2, [x, z] = arcPt(di, dO, r, th); pos.push(x, H.belt, z); uv.push(th / (PI / 2), j); }
  for (let k = 0; k < ARC; k++) {
    const a = k * 2, ax = pos[(a + 1) * 3]! - pos[a * 3]!, az = pos[(a + 1) * 3 + 2]! - pos[a * 3 + 2]!, bx = pos[(a + 2) * 3]! - pos[a * 3]!, bz = pos[(a + 2) * 3 + 2]! - pos[a * 3 + 2]!;
    if (az * bx - ax * bz > 0) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m);
}

/** Instances of one shape, grown as needed. */
class Many {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, max: number, root: THREE.Object3D, shadow = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, max)); this.mesh.castShadow = shadow; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; root.add(this.mesh);
  }
  private static o = new THREE.Object3D();
  put(x: number, y: number, z: number, ry: number): void { const o = Many.o; o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.updateMatrix(); this.mesh.setMatrixAt(this.n++, o.matrix); }
  done(): void { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; }
}

export class Belts {
  readonly g = new THREE.Group();
  private readonly slow = bandTex(false);
  private readonly fast = bandTex(true);
  private readonly slowM = new THREE.MeshStandardMaterial({ map: this.slow, roughness: 0.8 });
  private readonly fastM = new THREE.MeshStandardMaterial({ map: this.fast, roughness: 0.8 });
  /** The same, on bends: their texture runs round the arc, its own copy. */
  private readonly slowC = this.slowM.clone();
  private readonly fastC = this.fastM.clone();
  key = '';
  /** Gantries: the stamp's head, that comes down on what passes under; at each blow, a ring of ink, a flash of its display. */
  private stamps = new Map<string, { head: THREE.Group; k: number; ring: THREE.Mesh; ink: THREE.MeshBasicMaterial; leds: THREE.MeshStandardMaterial[]; down: boolean; hit: number }>();
  /** Tolls: the boom that comes down while one is turned aside, the pusher's pad and its rod. */
  private tolls = new Map<string, { boom: THREE.Group; pad: THREE.Object3D; rod: THREE.Object3D; a: number }>();

  constructor(root: THREE.Object3D) {
    root.add(this.g);
    this.slowC.map = this.slow.clone(); this.slowC.map.needsUpdate = true; this.fastC.map = this.fast.clone(); this.fastC.map.needsUpdate = true;
  }

  static keyOf(belts: BeltView[], bridges: BridgeView[]): string {
    return belts.map((b) => `${b.m.x},${b.m.y},${b.m.dir},${b.m.fast ? 'f' : 's'},${b.bend},${b.rails.join('')},${b.gantry ? b.gantry.lines.join('/') + b.gantry.side + (b.gantry.failed ? '!' : '') : ''},${b.toll ? 't' : ''}`).join(';') + '#' + bridges.map((b) => `${b.m.x},${b.m.y}`).join(';');
  }

  build(belts: BeltView[], bridges: BridgeView[]): void {
    for (const c of [...this.g.children]) { this.g.remove(c); c.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); }); }
    this.tolls.clear(); this.stamps.clear();
    const frame = M(P.steel, { roughness: 0.45, metalness: 0.2 }), trim = M(P.brass, { roughness: 0.4 }), leg = M(P.leg);
    const straight = belts.filter((b) => b.bend < 0), n = straight.length + bridges.length;
    const bandS = new Many(new THREE.BoxGeometry(1, 0.04, 0.78), this.slowM, n, this.g, false);
    const bandF = new Many(new THREE.BoxGeometry(1, 0.04, 0.78), this.fastM, n, this.g, false);
    const rail = new Many(new THREE.BoxGeometry(1.02, 0.16, 0.09), frame, n * 2, this.g);
    const rim = new Many(new THREE.BoxGeometry(1.04, 0.04, 0.11), trim, n * 2, this.g, false);
    const legs = new Many(new THREE.BoxGeometry(0.08, 0.3, 0.7), leg, n, this.g, false);
    const under = new Many(new THREE.BoxGeometry(1, 0.1, 0.82), frame, n, this.g);
    for (const b of straight) {
      const x = b.m.x + 0.5, z = b.m.y + 0.5, a = dirAng(b.m.dir);
      (b.m.fast ? bandF : bandS).put(x, H.belt - 0.02, z, a);
      under.put(x, H.belt - 0.09, z, a);
      legs.put(x, 0.15, z, a);
      /* a rail on each side that has one: the side's direction, turned from the belt's own */
      for (const sd of b.rails) {
        const ox = DX[sd]! * 0.43, oz = DY[sd]! * 0.43, ra = dirAng(sd) + PI / 2;
        rail.put(x + ox, H.belt - 0.06, z + oz, ra); rim.put(x + ox, H.belt + 0.03, z + oz, ra);
      }
    }
    for (const br of bridges) {
      /* where two belts cross: a band each way, the crossing one raised over the other */
      const x = br.m.x + 0.5, z = br.m.y + 0.5;
      bandS.put(x, H.belt - 0.02, z, 0); under.put(x, H.belt - 0.09, z, 0); legs.put(x, 0.15, z, 0);
      const hump = grp(x, 0, z, this.g); rbox(0.5, 0.14, 0.95, 0.04, frame, 0, H.belt + 0.1, 0, hump); box(0.52, 0.02, 0.97, trim, 0, H.belt + 0.18, 0, hump, false);
    }
    for (const m of [bandS, bandF, rail, rim, legs, under]) m.done();
    for (const b of belts) {
      if (b.bend < 0) continue;
      const g = grp(b.m.x + 0.5, 0, b.m.y + 0.5, this.g), di = b.bend, dO = b.m.dir;
      sector(di, dO, 0.1, 0.9, H.belt - 0.02, 0.1, frame.clone(), g);
      curveBand(di, dO, b.m.fast ? this.fastC : this.slowC, g);
      sector(di, dO, 0.89, 0.98, H.belt + 0.02, 0.16, frame.clone(), g); sector(di, dO, 0.87, 1.0, H.belt + 0.04, 0.03, trim.clone(), g);
      sector(di, dO, 0.02, 0.12, H.belt + 0.02, 0.16, frame.clone(), g); sector(di, dO, 0, 0.13, H.belt + 0.04, 0.03, trim.clone(), g);
      box(0.3, 0.3, 0.3, leg, (DX[dO]! - DX[di]!) * 0.18, 0.15, (DY[dO]! - DY[di]!) * 0.18, g, false);
    }
    for (const b of belts) {
      if (b.gantry && (!b.toll || b.gantry.set > 0)) this.gantry(b);
      if (b.toll) this.toll(b);
    }
  }

  /**
   * A gantry over its belt, as the bestiary drew it: two pink posts on steel feet, a beam, an LED display on it that says
   * what it writes, and under it an inked stamp that comes down on every crate that passes.
   */
  private gantry(b: BeltView): void {
    const v = b.gantry!, x = b.m.x + 0.5, z = b.m.y + 0.5, g = grp(x, 0, z, this.g); g.rotation.y = dirAng(b.m.dir) + PI / 2;
    const col = v.failed ? '#d9473b' : '#f472b6', pk = M(col, { roughness: 0.45 }), dk = M('#3a3f47', { roughness: 0.4, metalness: 0.5 });
    for (const s of [-1, 1]) { rbox(0.12, 1.25, 0.12, 0.03, pk, s * 0.55, 0.62, 0, g); box(0.28, 0.03, 0.28, dk, s * 0.55, 0.015, 0, g, false); }
    rbox(1.3, 0.2, 0.2, 0.04, pk, 0, 1.3, 0, g);
    /* the stamp: a rod, a block, its pad of ink */
    const head = grp(0, 1.1, 0, g);
    cyl(0.045, 0.045, 0.3, M(P.roller, { metalness: 0.6 }), 0, 0.05, 0, head, 12);
    rbox(0.28, 0.08, 0.26, 0.02, dk, 0, -0.12, 0, head);
    box(0.24, 0.02, 0.22, M(v.failed ? '#7f1d1d' : '#9d174d', { roughness: 0.9 }), 0, -0.17, 0, head, false);
    /* the ring of ink a blow leaves, flat on the crate's lid, hidden until then */
    const ink = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const ring = mesh(new THREE.RingGeometry(0.13, 0.17, 32), ink, 0, H.belt + TOTE.h * 0.95 + 0.012, 0, g, false); ring.rotation.x = -PI / 2; ring.visible = false;
    const leds: THREE.MeshStandardMaterial[] = [];
    /* the display, on the beam, read from both sides: what it sets */
    const lines = (v.lines.length ? v.lines : ['SET']).slice(0, Math.max(1, v.set)).slice(0, 3), h = 0.1 + 0.1 * lines.length;
    rbox(1.3, h + 0.04, 0.07, 0.02, M('#0a0a0c'), 0, 1.4 + h / 2, 0, g);
    for (const back of [false, true]) {
      const bd = board(1.24, h, (c, W, Hh) => {
        c.fillStyle = '#0a0a0c'; c.fillRect(0, 0, W, Hh);
        const lh = (Hh - 16) / lines.length;
        lines.forEach((l, i) => { const f = fit(c, l, W - 30, lh * 0.72, 12, F.mono); c.font = font(F.mono, f.s); c.fillStyle = v.failed ? '#f87171' : '#f472b6'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(f.text, W / 2, 8 + lh * (i + 0.5)); });
      }, g, 512, 0.9);
      bd.position.set(0, 1.4 + h / 2, back ? -0.04 : 0.04); if (back) bd.rotation.y = PI;
      leds.push(bd.material as THREE.MeshStandardMaterial);
    }
    this.stamps.set(b.m.id, { head, k: 0, ring, ink, leds, down: false, hit: -1 });
  }
  /**
   * A toll, as the bestiary drew it: past the junction a red and white boom that comes down while a crate is turned
   * aside, a pneumatic pusher on the far side whose pad pushes it off, and a plate on a post that says its rule.
   */
  private toll(b: BeltView): void {
    const v = b.gantry, out = b.m.toll!.out, ox = DX[out]!, oy = DY[out]!;
    /* a frame whose z points to the side it rejects to, its x along the belt; `along`: which way the belt runs in it */
    const g = grp(b.m.x + 0.5, 0, b.m.y + 0.5, this.g); g.rotation.y = Math.atan2(ox, oy);
    const along = DX[b.m.dir]! * oy - DY[b.m.dir]! * ox >= 0 ? 1 : -1;
    const red = M('#ef4444', { roughness: 0.5 }), white = M('#f5f5f4', { roughness: 0.5 }), dk = M('#3a3f47', { roughness: 0.4, metalness: 0.5 });
    /* the boom, past the junction on the far side; down, it stops what goes straight on */
    const post = grp(along * 0.42, 0, -0.62, g);
    rbox(0.16, 0.8, 0.16, 0.03, white, 0, 0.4, 0, post); box(0.2, 0.08, 0.2, red, 0, 0.66, 0, post);
    const boom = grp(0, 0.74, 0, post);
    for (let i = 0; i < 6; i++) box(0.06, 0.06, 0.2, i % 2 ? red : white, 0, 0, 0.1 + i * 0.2, boom, false);
    boom.rotation.x = -1.2;
    /* the pusher: its cylinder outside the far rail, its rod, its red pad */
    const pu = grp(0, 0, -0.66, g);
    rbox(0.46, 0.28, 0.26, 0.04, dk, 0, H.belt + 0.12, 0, pu); box(0.3, H.belt, 0.18, dk, 0, H.belt / 2, 0, pu);
    const rod = cyl(0.03, 0.03, 1, M(P.roller, { metalness: 0.7 }), 0, H.belt + 0.12, 0.13, pu, 10); rod.rotation.x = PI / 2;
    const pad = rbox(0.42, 0.18, 0.04, 0.02, red, 0, H.belt + 0.12, 0.15, pu, false);
    /* the plate of its rule, on a post at the far side, before the junction */
    const rules = (v?.lines ?? []).slice(v?.set ?? 0).slice(0, 3);
    if (rules.length) {
      const sp = grp(-along * 0.42, 0, -0.66, g);
      cyl(0.025, 0.025, 1.15, M(P.roller, { metalness: 0.6 }), 0, 0.58, 0, sp, 8);
      const h = 0.1 + 0.11 * rules.length, ink = v?.pass ? '#15803d' : '#18181b';
      for (const back of [false, true]) {
        const pl = board(1.0, h, (c, W, Hh) => {
          c.fillStyle = '#f5f5f4'; rr(c, 2, 2, W - 4, Hh - 4, 10); c.fill(); c.strokeStyle = v?.pass ? '#2fbf65' : '#ef4444'; c.lineWidth = 12; rr(c, 8, 8, W - 16, Hh - 16, 8); c.stroke();
          const lh = (Hh - 28) / rules.length;
          rules.forEach((l, i) => { const f = fit(c, l, W - 50, lh * 0.7, 12, F.mono); c.font = font(F.mono, f.s); c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(f.text, W / 2, 14 + lh * (i + 0.5)); });
        }, sp, 384);
        pl.position.set(0, 1.15 + h / 2, back ? -0.012 : 0.012); if (back) pl.rotation.y = PI;
      }
    }
    this.tolls.set(b.m.id, { boom, pad, rod, a: 0 });
  }

  /** Where a crate a toll turns aside is: pushed straight across, as far into the side tile as the scene has it. */
  static tollPush(b: BeltView): number {
    const t = b.toll!, out = b.m.toll!.out;
    return clamp((t.hx - (b.m.x + 0.5)) * DX[out]! + (t.hy - (b.m.y + 0.5)) * DY[out]!);
  }

  /** At each frame: the bands run with the belts' clock, a toll's arm points at its cup. */
  sync(turn: number, belts: BeltView[]): void {
    /* a band texture is a tile long, two chevrons on it: it moves as many tiles as the chevrons do */
    this.slow.offset.x = -(turn * CHEVRON_PACE) % 1; this.fast.offset.x = -(turn * CHEVRON_FAST) % 1;
    this.slowC.map!.offset.x = this.slow.offset.x; this.fastC.map!.offset.x = this.fast.offset.x;
    const now = performance.now();
    for (const b of belts) {
      const st = b.gantry && this.stamps.get(b.m.id);
      if (st) {
        st.k += ((b.gantry!.under ? 1 : 0) - st.k) * 0.25; st.head.position.y = 1.1 - STAMP_DROP * st.k;
        /* the blow: once per crate, when the head reaches it */
        if (!st.down && st.k > 0.92) { st.down = true; st.hit = now; } else if (st.down && st.k < 0.5) st.down = false;
        const u = st.hit < 0 ? 1 : (now - st.hit) / STAMP_FX_MS;
        st.head.scale.y = u < 0.3 ? 1 - 0.22 * Math.sin(PI * (u / 0.3)) : 1;
        st.ring.visible = u < 1;
        if (u < 1) { st.ring.scale.setScalar(1 + 1.6 * u); st.ink.opacity = 0.9 * (1 - u) * (1 - u); }
        for (const m of st.leds) m.emissiveIntensity = 0.9 + (u < 1 ? 2.6 * (1 - u) * (1 - u) : 0);
      }
      if (!b.toll) continue;
      const k = this.tolls.get(b.m.id); if (!k) continue;
      /* the boom comes down while one is turned aside; the pad stays behind the crate, the rod stretched to it */
      const busy = !!b.toll.carried, push = busy ? Belts.tollPush(b) : 0;
      k.a += ((busy ? 1 : 0) - k.a) * 0.2; k.boom.rotation.x = -1.2 * (1 - k.a);
      const z = busy ? Math.max(0.15, push + 0.66 - 0.22) : 0.15; /* the pusher stands 0.66 behind the belt's middle; a crate is 0.22 deep to its middle */
      k.pad.position.z = z; k.rod.scale.y = Math.max(0.01, z - 0.13); k.rod.position.z = 0.13 + (z - 0.13) / 2;
    }
  }
}
