/**
 * What lies round the hall, outside its walls: a forecourt and a street in front, a car park on the right, a park with
 * a pond on the left, a row of trees and a fence behind, copses further out. Drawn from the walls' own rectangle, so a
 * floor of any size gets a lot its size. Nothing of it can be clicked, and nothing of it says anything of the floor.
 *
 * Its materials are its own (not the shared ones of `kit.ts`): at night they are dimmed together (`dim`), while what
 * glows (the street lamps, the cars' lights, the pools of light on the ground) is faded in (`night`).
 */
import { THREE, PI, lerp, reseed, rnd, tex, mesh, grp, flat } from './kit';

export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Unit shapes, scaled to each use: a lot has hundreds of trees. */
const BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 14), BALL = new THREE.IcosahedronGeometry(1, 1);

/** The glow of a lamp: white at the heart, nothing at the rim, tinted by its material. */
let GLOW: THREE.CanvasTexture | null = null;
export function glowTex(): THREE.CanvasTexture {
  if (GLOW) return GLOW;
  const t = tex(128, 128, (g, w, h) => { const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return (GLOW = t);
}

/** What fades in with the night: pools of light on the ground, halos round the bulbs, the bulbs themselves, the windows lit. */
export interface Night { pools: THREE.Mesh[]; halos: THREE.Sprite[]; bulbs: THREE.MeshStandardMaterial[]; lit?: THREE.MeshStandardMaterial[] }

/** How high a storey of the building is: its slab and its walls (the hall's own walls are as high). */
export const SLAB = 0.6, STOREY = 5;
/** A pool of light on the ground, `k` its strength. */
export function pool(p: THREE.Object3D, x: number, y: number, z: number, r: number, night: Night, k = 0.55, color = '#ffcf8a'): THREE.Mesh {
  const m = flat(mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: glowTex(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), x, y, z, p, false));
  m.receiveShadow = false; m.renderOrder = 2; m.userData.k = k; m.visible = false; night.pools.push(m);
  return m;
}
function halo(p: THREE.Object3D, x: number, y: number, z: number, s: number, night: Night, color = '#ffd9a0', k = 1): THREE.Sprite {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  sp.scale.set(s, s, 1); sp.position.set(x, y, z); sp.userData.k = k; sp.visible = false; p.add(sp); night.halos.push(sp);
  return sp;
}

type Tex = 'grass' | 'asphalt' | 'concrete' | 'brick';
let TX: Record<Tex, THREE.CanvasTexture> | null = null;
function textures(): Record<Tex, THREE.CanvasTexture> {
  if (TX) return TX;
  reseed(3);
  const noise = (g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * a})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); } };
  TX = {
    grass: tex(256, 256, (g, w, h) => { g.fillStyle = '#5f8f45'; g.fillRect(0, 0, w, h); for (let i = 0; i < 3000; i++) { g.fillStyle = `hsla(${90 + rnd() * 30},40%,${28 + rnd() * 18}%,.5)`; g.fillRect(rnd() * w, rnd() * h, 2, 3); } }),
    asphalt: tex(256, 256, (g, w, h) => { g.fillStyle = '#3a3d42'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 0.09); }),
    brick: tex(256, 128, (g, w, h) => { g.fillStyle = '#7d3527'; g.fillRect(0, 0, w, h); for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) { const x = c * 64 + (r % 2) * 32; g.fillStyle = `hsl(${10 + rnd() * 8},${45 + rnd() * 15}%,${33 + rnd() * 9}%)`; g.fillRect(x + 2, r * 16 + 2, 60, 12); } noise(g, w, h, 900, 0.08); }),
    concrete: tex(256, 256, (g, w, h) => { g.fillStyle = '#cfccc4'; g.fillRect(0, 0, w, h); noise(g, w, h, 4000, 0.05); g.strokeStyle = 'rgba(0,0,0,.10)'; g.lineWidth = 2; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); } }),
  };
  return TX;
}

const CAR = ['#d8dbe0', '#2b2f36', '#a3271f', '#2d5fa8', '#e8b931', '#f4f4f2', '#3e7d5a'];
/** A car driving along the street: it comes back in at one end when it leaves at the other. */
interface Car { g: THREE.Group; dir: number; speed: number; x0: number; x1: number; from: number }

export class Lot {
  readonly g = new THREE.Group();
  key = '';
  /** Every material of the lot but what glows: dimmed and turned blue at night. */
  readonly dim = new Set<THREE.MeshStandardMaterial>();
  readonly night: Night = { pools: [], halos: [], bulbs: [], lit: [] };
  private cars: Car[] = [];
  private readonly mats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly geos: THREE.BufferGeometry[] = [];

  constructor(root: THREE.Object3D) { root.add(this.g); }

  /** A material of the lot's own, by colour, dimmed with the rest of it at night. */
  private M(color: string, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const k = color + JSON.stringify(o);
    let m = this.mats.get(k);
    if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o }); m.userData.base = m.color.clone(); this.mats.set(k, m); this.dim.add(m); }
    return m;
  }
  private textured(t: Tex, sx: number, sy: number, roughness = 0.9): THREE.MeshStandardMaterial {
    const map = textures()[t].clone(); map.needsUpdate = true; map.repeat.set(sx, sy);
    const m = new THREE.MeshStandardMaterial({ map, roughness }); m.userData.base = m.color.clone(); this.dim.add(m);
    return m;
  }
  private geo<T extends THREE.BufferGeometry>(g: T): T { this.geos.push(g); return g; }
  private ground(w: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const o = flat(mesh(this.geo(new THREE.PlaneGeometry(w, d)), m, x, y, z, this.g, false)); o.receiveShadow = true; return o;
  }
  private box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D = this.g, shadow = true): THREE.Mesh {
    const o = new THREE.Mesh(BOX, m); o.scale.set(w, h, d); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; p.add(o); return o;
  }
  private cyl(r: number, h: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D = this.g): THREE.Mesh {
    const o = new THREE.Mesh(CYL, m); o.scale.set(r, h, r); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o;
  }

  /**
   * Everything again, round walls whose outer edges are `U`; `below` storeys of the building under the floor shown,
   * as wide and deep as its walls. The lot's own ground is at 0: the world lowers it under them.
   */
  build(U: Rect, below = 0): void {
    for (const c of [...this.g.children]) this.g.remove(c);
    for (const g of this.geos) g.dispose();
    for (const m of this.dim) { m.map?.dispose(); m.dispose(); }
    for (const o of [...this.night.pools, ...this.night.halos]) (o.material as THREE.Material).dispose();
    this.geos.length = 0; this.mats.clear(); this.dim.clear(); this.cars = [];
    this.night.pools.length = this.night.halos.length = this.night.bulbs.length = 0; this.night.lit!.length = 0;
    const W = U.x1 - U.x0, D = U.y1 - U.y0, PW = D > 40 ? 30 : 18;
    reseed(Math.round(W * 131 + D * 7) + 1);
    const front = U.y1 + 7, roadZ = front + 2.5 + 5, X0 = U.x0 - PW - 14, X1 = U.x1 + PW + 14, cx = (U.x0 + U.x1) / 2;
    const far = Math.max(900, (W + D) * 6);
    this.ground(far, far, this.textured('grass', far / 10, far / 10, 1), cx, -0.03, (U.y0 + U.y1) / 2);
    /* the forecourt, the pavements, the street */
    const pave = this.textured('concrete', (X1 - X0) / 8, 2, 0.8);
    this.ground(W + 6, front - U.y1, pave, cx, -0.01, (U.y1 + front) / 2);
    this.ground(X1 - X0 + 60, 2.5, pave, (X0 + X1) / 2, -0.005, front + 1.25);
    this.ground(X1 - X0 + 60, 10, this.textured('asphalt', 40, 4), (X0 + X1) / 2, -0.008, roadZ);
    for (let x = X0 - 28; x < X1 + 28; x += 4) this.box(2, 0.02, 0.18, this.M('#f1efe6'), x, 0.005, roadZ, this.g, false);
    this.ground(X1 - X0 + 60, 2.5, pave, (X0 + X1) / 2, -0.005, roadZ + 6.25);
    /* street lamps along the street: they light up at night */
    for (let x = X0 - 20; x < X1 + 20; x += 14) for (const side of [-1, 1]) {
      const z = roadZ + side * 5.6;
      this.cyl(0.1, 5.2, this.M('#2f3338'), x, 2.6, z);
      this.box(0.2, 0.12, 1.4, this.M('#2f3338'), x, 5.2, z - side * 0.6);
      const bulb = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffd9a0', emissiveIntensity: 0 });
      const b = new THREE.Mesh(BALL, bulb); b.scale.setScalar(0.2); b.position.set(x, 5.05, z - side * 1.2); this.g.add(b); this.night.bulbs.push(bulb);
      halo(this.g, x, 5, z - side * 1.2, 3.2, this.night); pool(this.g, x, 0.02, z - side * 1.5, 4.5, this.night, 0.6);
    }
    /* the car park on the right, along the depth of the hall */
    const PX0 = U.x1 + 6, PX1 = PX0 + PW;
    this.ground(PW + 2, D + 6, this.textured('asphalt', PW / 6, D / 6), (PX0 + PX1) / 2, -0.008, (U.y0 + front) / 2);
    const bays = PW > 20 ? [PX0 + 2.5, PX1 - 2.5, PX0 + 13.5] : [PX0 + 2.5, PX1 - 2.5];
    for (const bx of bays) for (let z = U.y0 + 1; z < front - 4; z += 2.8) {
      this.box(5, 0.02, 0.12, this.M('#f1efe6'), bx, 0.005, z, this.g, false);
      if (rnd() < 0.62) this.car(bx, z + 1.4, rnd() < 0.5 ? 0 : PI, CAR[Math.floor(rnd() * CAR.length)]!);
    }
    /* the park on the left: a path round a pond, benches under lamps, trees */
    const KX1 = U.x0 - 6, KX0 = KX1 - PW, kx = (KX0 + KX1) / 2, kz = (U.y0 + front) / 2 - D * 0.1;
    const pond = mesh(this.geo(new THREE.CircleGeometry(1, 40)), this.M('#3f7fa6', { roughness: 0.1, metalness: 0.2 }), kx, 0.005, kz, this.g, false); flat(pond).scale.set(PW * 0.28, D * 0.18, 1);
    const path = mesh(this.geo(new THREE.RingGeometry(1, 1.12, 48)), this.M('#d9cfb8'), kx, 0.003, kz, this.g, false); flat(path).scale.set(PW * 0.38, D * 0.3, 1);
    for (let k = 0; k < 4; k++) {
      const a = (k * PI) / 2 + 0.6, bx = kx + Math.cos(a) * PW * 0.44, bz = kz + Math.sin(a) * D * 0.36;
      this.box(1.6, 0.45, 0.5, this.M('#8a5a36'), bx, 0.45, bz); this.cyl(0.07, 3.4, this.M('#2f3338'), bx, 1.7, bz + 1);
      halo(this.g, bx, 3.5, bz + 1, 2.4, this.night, '#ffe2b0', 0.7); pool(this.g, bx, 0.02, bz + 1, 3, this.night, 0.6);
    }
    for (let k = 0; k < Math.floor((PW * D) / 45); k++) {
      const x = lerp(KX0, KX1, rnd()), z = lerp(U.y0, front - 2, rnd());
      if (Math.hypot((x - kx) / (PW * 0.42), (z - kz) / (D * 0.34)) < 1) continue;
      this.tree(x, z, 0.8 + rnd() * 0.5);
    }
    /* behind: a row of trees and a fence; further out, copses */
    for (let x = X0; x < X1; x += 6) this.tree(x + rnd() * 2, U.y0 - 6 - rnd() * 2, 0.9 + rnd() * 0.4);
    this.box(X1 - X0, 1.2, 0.08, this.M('#55595f', { metalness: 0.4 }), (X0 + X1) / 2, 0.6, U.y0 - 3);
    for (let k = 0; k < 70; k++) { const x = lerp(X0 - 80, X1 + 80, rnd()), z = rnd() < 0.5 ? lerp(U.y0 - 70, U.y0 - 14, rnd()) : lerp(roadZ + 12, roadZ + 60, rnd()); this.tree(x, z, 0.8 + rnd() * 0.7); }
    for (let k = 0; k < below; k++) this.storey(U, k);
    /* cars on the street, their lights on at night */
    for (let k = 0; k < 6; k++) {
      const dir = k % 2 ? 1 : -1, g = this.car(lerp(X0, X1, rnd()), roadZ + dir * 2.4, dir > 0 ? 0 : PI, CAR[k % CAR.length]!);
      for (const s of [-0.65, 0.65]) { halo(g, 2.2, 0.75, s, 1.8, this.night, '#fff6d8', 1.2); halo(g, -2.15, 0.75, s, 1.1, this.night, '#ff3b2f', 1); }
      this.cars.push({ g, dir, speed: 7 + rnd() * 5, x0: X0 - 40, x1: X1 + 40, from: g.position.x });
    }
  }

  /** A storey of the building under the floor shown: its slab, brick walls with windows (some lit at night), a cornice. */
  private storey(U: Rect, k: number): void {
    /* its top stays a little under the next one's floor: the floor shown is never painted over by the storey under it */
    const w = U.x1 - U.x0, d = U.y1 - U.y0, cx = (U.x0 + U.x1) / 2, cz = (U.y0 + U.y1) / 2, y = k * STOREY, wall = STOREY - SLAB - 0.08;
    this.box(w + 0.3, SLAB, d + 0.3, this.M('#8d8a83'), cx, y + SLAB / 2, cz);
    this.box(w, wall, d, this.textured('brick', Math.max(w, d) / 2.4, wall / 1.3, 0.85), cx, y + SLAB + wall / 2, cz);
    this.box(w + 0.3, 0.25, d + 0.3, this.M('#6d3022'), cx, y + STOREY - 0.08 - 0.125, cz);
    const glass = this.M('#22303f', { roughness: 0.15, metalness: 0.3 });
    const lit = new THREE.MeshStandardMaterial({ color: '#2a3442', emissive: '#ffc977', emissiveIntensity: 0, roughness: 0.3 }); lit.userData.base = lit.color.clone(); this.dim.add(lit); this.night.lit!.push(lit);
    const sides: [number, number, number, number, number, number][] = [[U.x0, U.y1, U.x1, U.y1, 0, 1], [U.x0, U.y0, U.x1, U.y0, 0, -1], [U.x0, U.y0, U.x0, U.y1, -1, 0], [U.x1, U.y0, U.x1, U.y1, 1, 0]];
    for (const [ax, az, bx, bz, nx, nz] of sides) {
      const n = Math.max(1, Math.floor(Math.hypot(bx - ax, bz - az) / 5));
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, wx = lerp(ax, bx, t) + nx * 0.06, wz = lerp(az, bz, t) + nz * 0.06;
        this.box(nx ? 0.05 : 2.2, 1.9, nx ? 2.2 : 0.05, rnd() < 0.45 ? lit : glass, wx, y + SLAB + 1.9, wz, this.g, false).receiveShadow = false;
        this.box(nx ? 0.3 : 2.5, 0.1, nx ? 2.5 : 0.3, this.M('#e8dcc4'), wx + nx * 0.1, y + SLAB + 0.9, wz + nz * 0.1, this.g, false);
      }
    }
  }

  private car(x: number, z: number, rot: number, color: string): THREE.Group {
    const g = grp(x, 0, z, this.g); g.rotation.y = rot;
    this.box(4.2, 0.8, 1.9, this.M(color, { roughness: 0.35, metalness: 0.3 }), 0, 0.65, 0, g);
    this.box(2.3, 0.65, 1.7, this.M('#24303c', { roughness: 0.2 }), -0.2, 1.35, 0, g);
    for (const [wx, wz] of [[-1.35, -0.95], [1.35, -0.95], [-1.35, 0.95], [1.35, 0.95]] as const) this.cyl(0.38, 0.3, this.M('#16181b'), wx, 0.38, wz, g).rotation.x = PI / 2;
    return g;
  }
  private tree(x: number, z: number, s: number): void {
    this.cyl(0.22 * s, 2 * s, this.M('#6b4a2f'), x, s, z);
    const leaves = ['#3d7a3a', '#4f8f3f', '#2f6a35'];
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(BALL, this.M(leaves[k]!, { flatShading: true }));
      b.scale.setScalar((1.3 + rnd() * 0.5) * s); b.position.set(x + (rnd() - 0.5) * 1.2 * s, (2.4 + k * 0.7) * s, z + (rnd() - 0.5) * 1.2 * s); b.castShadow = true; b.receiveShadow = true; this.g.add(b);
    }
  }

  /** The cars drive by, `t` seconds of the page's own clock: decor, which waits for nothing of the floor. */
  drive(t: number): void {
    for (const c of this.cars) {
      const span = c.x1 - c.x0, x = c.from - c.x0 + c.dir * c.speed * t;
      c.g.position.x = c.x0 + (((x % span) + span) % span);
    }
  }
}

