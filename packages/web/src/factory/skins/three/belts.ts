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
import { THREE, M, P, PI, rbox, box, cyl, grp, mesh, tex, rnd, board, frameBoard, F, font, fit } from './kit';
import { H } from './parts';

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
  /** Gantries and tolls: what is said on their plates, and the toll's little arm. */
  private tolls = new Map<string, { arm: THREE.Group; bx: number; by: number }>();

  constructor(root: THREE.Object3D) {
    root.add(this.g);
    this.slowC.map = this.slow.clone(); this.slowC.map.needsUpdate = true; this.fastC.map = this.fast.clone(); this.fastC.map.needsUpdate = true;
  }

  static keyOf(belts: BeltView[], bridges: BridgeView[]): string {
    return belts.map((b) => `${b.m.x},${b.m.y},${b.m.dir},${b.m.fast ? 'f' : 's'},${b.bend},${b.rails.join('')},${b.gantry ? b.gantry.lines.join('/') + b.gantry.side + (b.gantry.failed ? '!' : '') : ''},${b.toll ? 't' : ''}`).join(';') + '#' + bridges.map((b) => `${b.m.x},${b.m.y}`).join(';');
  }

  build(belts: BeltView[], bridges: BridgeView[]): void {
    for (const c of [...this.g.children]) { this.g.remove(c); c.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); }); }
    this.tolls.clear();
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
      if (b.gantry) this.gantry(b);
      if (b.toll) this.toll(b);
    }
  }

  /** A gantry over its belt: two posts, a beam, and its plate (what it sets, what it rejects). */
  private gantry(b: BeltView): void {
    const v = b.gantry!, x = b.m.x + 0.5, z = b.m.y + 0.5, g = grp(x, 0, z, this.g); g.rotation.y = dirAng(b.m.dir) + PI / 2;
    const col = v.failed ? '#d9473b' : '#f0619f', mP = M(P.navy);
    for (const s of [-1, 1]) rbox(0.1, 1.15, 0.1, 0.03, mP, s * 0.5, 0.58, 0, g);
    rbox(1.12, 0.12, 0.14, 0.04, M(col), 0, 1.15, 0, g);
    const lines = v.lines.length ? v.lines : ['SET'];
    for (const back of [false, true]) {
      const bd = board(1.05, 0.12 + 0.11 * Math.min(4, lines.length), (c, W, Hh) => {
        frameBoard(c, W, Hh, null, { edge: col });
        const lh = (Hh - 30) / Math.min(4, lines.length);
        lines.slice(0, 4).forEach((l, i) => { const f = fit(c, l, W - 50, lh * 0.7, 12, F.mono); c.font = font(F.mono, f.s); c.fillStyle = i < v.set ? (v.pass ? '#2fbf65' : P.cream) : '#f2574b'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(f.text, W / 2, 15 + lh * (i + 0.5)); });
      }, g, 384);
      bd.position.set(0, 1.4 + 0.05 * Math.min(4, lines.length), back ? -0.08 : 0.08); if (back) bd.rotation.y = PI;
    }
  }
  /** A toll: a little arm on the edge of its belt, that lifts a ticket off when it may not pass. */
  private toll(b: BeltView): void {
    const t = b.toll!, g = grp(t.ex, 0, t.ey, this.g);
    cyl(0.16, 0.2, 0.36, M(P.dark), 0, 0.18, 0, g); cyl(0.17, 0.17, 0.04, M('#f5c330'), 0, 0.38, 0, g, 16, false);
    const arm = grp(0, 0.45, 0, g); rbox(0.6, 0.08, 0.1, 0.03, M('#f5c330'), 0.28, 0, 0, arm); cyl(0.05, 0.05, 0.12, M(P.dark), 0.55, -0.06, 0, arm);
    this.tolls.set(b.m.id, { arm, bx: t.ex, by: t.ey });
  }

  /** At each frame: the bands run with the belts' clock, a toll's arm points at its cup. */
  sync(turn: number, belts: BeltView[]): void {
    /* a band texture is a tile long, two chevrons on it: it moves as many tiles as the chevrons do */
    this.slow.offset.x = -(turn * CHEVRON_PACE) % 1; this.fast.offset.x = -(turn * CHEVRON_FAST) % 1;
    this.slowC.map!.offset.x = this.slow.offset.x; this.fastC.map!.offset.x = this.fast.offset.x;
    for (const b of belts) {
      if (!b.toll) continue;
      const k = this.tolls.get(b.m.id); if (!k) continue;
      k.arm.rotation.y = -Math.atan2(b.toll.hy - k.by, b.toll.hx - k.bx);
    }
  }
}
