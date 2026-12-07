/**
 * The hall the floor stands in: a slab cut like a diorama, a painted concrete floor, brick walls with tall windows and
 * the sky behind them, lamps on the walls and a few things standing in the corners. Every wall always stands: they are
 * built round what is built with room kept, far enough from the machines to never hide them.
 */
import { THREE, M, P, PI, TAU, rbox, box, cyl, ball, grp, mesh, flat, tex, rr, grain, rnd, reseed, board, F, font, G, lighter, deep } from './kit';
import { pool, type Night } from './lot';

export interface Bounds { x0: number; y0: number; x1: number; y1: number }
const WALL_H = 4.4, WIN_Y0 = 1.15, WIN_Y1 = 3.35, THICK = 0.3;

let T: { floor: THREE.CanvasTexture; brick: THREE.CanvasTexture; pale: THREE.CanvasTexture; sky: THREE.CanvasTexture } | null = null;
function textures() {
  if (T) return T;
  reseed(11);
  const floor = tex(512, 512, (g, w, h) => {
    g.fillStyle = '#c4b49b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { const x = rnd() * w, y = rnd() * h, r = 30 + rnd() * 120, gr = g.createRadialGradient(x, y, 0, x, y, r), v = rnd() < 0.5 ? '90,70,50' : '255,245,225'; gr.addColorStop(0, `rgba(${v},${0.05 + rnd() * 0.05})`); gr.addColorStop(1, `rgba(${v},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    grain(g, w, h, 10);
    g.strokeStyle = 'rgba(80,62,44,.28)'; g.lineWidth = 3; for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo((i * w) / 2, 0); g.lineTo((i * w) / 2, h); g.stroke(); g.beginPath(); g.moveTo(0, (i * h) / 2); g.lineTo(w, (i * h) / 2); g.stroke(); }
    g.strokeStyle = 'rgba(255,250,235,.25)'; g.lineWidth = 1.5; for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo((i * w) / 2 + 3, 0); g.lineTo((i * w) / 2 + 3, h); g.stroke(); g.beginPath(); g.moveTo(0, (i * h) / 2 + 3); g.lineTo(w, (i * h) / 2 + 3); g.stroke(); }
  });
  const brick = tex(512, 512, (g, w, h) => {
    g.fillStyle = '#e6d6bd'; g.fillRect(0, 0, w, h); const bh = 32, bw = 96;
    for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
      const x = c * bw + (r % 2) * bw / 2, y = r * bh, k = rnd();
      g.fillStyle = k < 0.15 ? '#9c4632' : k < 0.3 ? '#c4644a' : k < 0.5 ? '#b9583f' : '#b04f38'; rr(g, x + 3, y + 3, bw - 6, bh - 6, 5); g.fill();
      g.fillStyle = 'rgba(255,220,190,.14)'; g.fillRect(x + 6, y + 5, bw - 14, 4); g.fillStyle = 'rgba(60,20,10,.16)'; g.fillRect(x + 4, y + bh - 9, bw - 8, 4);
    }
    grain(g, w, h, 14);
  });
  /* the same bricks, pale: painted in the colour of the floor */
  const pale = tex(512, 512, (g, w, h) => {
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h); const bh = 32, bw = 96;
    for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
      const x = c * bw + (r % 2) * bw / 2, y = r * bh, k = rnd();
      g.fillStyle = k < 0.15 ? '#c9c4bb' : k < 0.3 ? '#e2ddd4' : k < 0.5 ? '#d8d3ca' : '#d0cbc2'; rr(g, x + 3, y + 3, bw - 6, bh - 6, 5); g.fill();
      g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 6, y + 5, bw - 14, 4); g.fillStyle = 'rgba(40,30,20,.12)'; g.fillRect(x + 4, y + bh - 9, bw - 8, 4);
    }
    grain(g, w, h, 12);
  });
  const sky = tex(512, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#6f86c9'); gr.addColorStop(0.45, '#f3a86b'); gr.addColorStop(0.75, '#ffd48a'); gr.addColorStop(1, '#ffe6b0'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,240,200,.85)'; g.beginPath(); g.arc(w * 0.2, h * 0.66, 26, 0, TAU); g.fill();
    g.fillStyle = '#5a4a63'; let x = 0;
    while (x < w) { const bw = 20 + rnd() * 40, bh = 10 + rnd() * 26; g.fillRect(x, h - bh, bw, bh); if (rnd() < 0.35) g.fillRect(x + bw * 0.3, h - bh - 24 - rnd() * 16, 5, 40); x += bw + 4; }
  });
  sky.wrapS = THREE.RepeatWrapping;
  T = { floor, brick, pale, sky };
  return T;
}

/** The reserve of a floor in a building: what it does not use of the envelope, hatched. */
let HATCH: THREE.CanvasTexture | null = null;
function hatch(): THREE.CanvasTexture {
  return (HATCH ??= tex(64, 64, (g, w, h) => { g.fillStyle = '#b9b5ab'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(60,55,45,.35)'; g.lineWidth = 5; for (let i = -1; i < 3; i++) { g.beginPath(); g.moveTo(i * 32, h); g.lineTo(i * 32 + h, 0); g.stroke(); } }));
}

/** A wall along x from -len/2 to len/2, its windows where `wins` says (centre, width); red brick, or painted in `tint`, the floor's colour. */
function wall(len: number, wins: [number, number][], p: THREE.Object3D, skies: THREE.MeshBasicMaterial[], tint: string | null): THREE.Group {
  const g = grp(0, 0, 0, p), t = textures();
  const seg = (a: number, b: number, ya: number, yb: number) => {
    if (b - a < 0.01 || yb - ya < 0.01) return;
    const map = (tint ? t.pale : t.brick).clone(); map.needsUpdate = true; map.repeat.set((b - a) / 2.2, (yb - ya) / 1.4);
    box(b - a, yb - ya, THICK, new THREE.MeshStandardMaterial({ map, roughness: 0.85, color: tint ? lighter(tint, 0.22) : '#ffffff' }), (a + b) / 2, (ya + yb) / 2, 0, g);
  };
  const frame = M('#2b3a4a', { roughness: 0.5 }), sill = M('#e8dcc4');
  let x = -len / 2;
  for (const [c, w] of wins) {
    seg(x, c - w / 2, 0, WALL_H); seg(c - w / 2, c + w / 2, 0, WIN_Y0); seg(c - w / 2, c + w / 2, WIN_Y1, WALL_H); x = c + w / 2;
    for (const s of [-1, 1]) box(0.08, WIN_Y1 - WIN_Y0, THICK + 0.04, frame, c + s * (w / 2 - 0.04), (WIN_Y0 + WIN_Y1) / 2, 0, g);
    box(w, 0.08, THICK + 0.04, frame, c, WIN_Y1 - 0.04, 0, g); box(w + 0.2, 0.08, THICK + 0.2, sill, c, WIN_Y0 - 0.02, 0.05, g);
    for (let k = 1; k < 3; k++) { box(0.05, WIN_Y1 - WIN_Y0, 0.06, frame, c - w / 2 + (k * w) / 3, (WIN_Y0 + WIN_Y1) / 2, 0, g); box(w, 0.05, 0.06, frame, c, WIN_Y0 + (k * (WIN_Y1 - WIN_Y0)) / 3, 0, g); }
    mesh(new THREE.PlaneGeometry(w - 0.1, WIN_Y1 - WIN_Y0 - 0.1), M('#ffe7b8', { transparent: true, opacity: 0.14, roughness: 0.05, depthWrite: false }), c, (WIN_Y0 + WIN_Y1) / 2, 0, g, false);
  }
  seg(x, len / 2, 0, WALL_H);
  box(len + 0.2, 0.22, THICK + 0.16, M(tint ? deep(tint, 0.18) : '#7a3526'), 0, WALL_H + 0.02, 0, g);
  /* the sky, behind the windows */
  const sky = t.sky.clone(); sky.needsUpdate = true; sky.repeat.set(Math.max(1, len / 24), 1);
  const skyM = new THREE.MeshBasicMaterial({ map: sky }); skies.push(skyM);
  const s = mesh(new THREE.PlaneGeometry(len, WALL_H), skyM, 0, WALL_H / 2, -0.8, g, false); s.receiveShadow = false;
  /* lamps on the inner side, every eight tiles */
  for (let xx = -len / 2 + 3; xx < len / 2 - 1; xx += 8) { const l = grp(xx, 3.45, THICK / 2 + 0.02, g); cyl(0.04, 0.04, 0.4, M(P.ink), 0, 0.05, 0.18, l).rotation.x = PI / 2; const shade = mesh(new THREE.ConeGeometry(0.22, 0.2, 16, 1, true), M('#2e5d5a', { side: THREE.DoubleSide }), 0, 0, 0.38, l); shade.rotation.x = PI; ball(0.08, G('#ffd28a', 2), 0, -0.06, 0.38, l, 10, 8, false); }
  return g;
}

/** Something standing in a corner: a pallet of crates, barrels, a plant. */
function prop(x: number, z: number, p: THREE.Object3D): void {
  const r = rnd(), g = grp(x, 0, z, p);
  if (r < 0.4) {
    rbox(1.0, 0.12, 0.9, 0.02, M(P.wood), 0, 0.06, 0, g);
    const cols = ['#3ecf6e', '#f2574b', '#f5c330', '#22c3b0', '#b67ef5', '#4f9cf5'];
    for (let k = 0; k < 4 + Math.floor(rnd() * 5); k++) { const l = Math.floor(k / 4), q = k % 4; rbox(0.44, 0.22, 0.38, 0.05, M(cols[(k * 7) % 6]!, { roughness: 0.5 }), ((q % 2) - 0.5) * 0.48, 0.24 + l * 0.24, (Math.floor(q / 2) - 0.5) * 0.4, g); }
  } else if (r < 0.7) {
    for (const [dx, dz, c] of [[0, 0, '#2fa9f0'], [0.6, 0.2, '#f5c330']] as const) { cyl(0.26, 0.26, 0.8, M(c, { roughness: 0.45 }), dx, 0.4, dz, g); for (const y of [0.15, 0.65]) cyl(0.27, 0.27, 0.04, M(P.ink), dx, y, dz, g, 20, false); }
  } else {
    cyl(0.28, 0.22, 0.45, M(P.brick), 0, 0.22, 0, g);
    for (let k = 0; k < 7; k++) { const a = (k / 7) * TAU, b = ball(0.22, M('#3f9b4a', { roughness: 0.7 }), Math.cos(a) * 0.15, 0.6 + (k % 3) * 0.12, Math.sin(a) * 0.15, g, 10, 8); b.scale.set(1, 1.3, 1); }
  }
}

export class Hall {
  readonly g = new THREE.Group();
  key = '';
  /** Each wall: the back one carries the name of the place. */
  private walls: THREE.Group[] = [];
  /** The skies behind the windows: dimmed at night. */
  private skies: THREE.MeshBasicMaterial[] = [];
  private dark = false;
  /** The slab cut like a diorama and the floor painted over the whole of it: what the hall stands on when it has no lot round it. */
  private slab = new THREE.Group();
  /** The floor painted inside the walls only: what it stands on in its lot. */
  private inner: THREE.Group | null = null;
  /** The outer edges of the walls, for the lot round them. */
  box = { x0: 0, y0: 0, x1: 0, y1: 0 };
  /** The pools the lights of the ceiling lay on the floor, at night: the lights themselves are not drawn. */
  readonly night: Night = { pools: [], halos: [], bulbs: [] };

  /** The floor's paint, inside and round the walls: dimmed to a neutral tint at the working level. */
  private paints: THREE.MeshStandardMaterial[] = [];
  private plainOn = false;

  constructor(root: THREE.Object3D) { root.add(this.g); }

  /**
   * The floor (`floor`: its whole rectangle) and the walls round what is built (`built`, the room kept round it
   * included). In a building (`env`: the envelope every floor shares, in tiles), the walls stand on the envelope,
   * centred on what is built and flush with its back: what this floor does not use of it is a reserve, hatched, its
   * own plan outlined in yellow. `tint`: the floor's colour, its walls painted in it (red brick without).
   */
  build(floor: Bounds, built: Bounds, env: { w: number; d: number } | null = null, tint: string | null = null): void {
    for (const c of [...this.g.children]) this.g.remove(c);
    this.walls = []; this.skies = []; this.night.pools.length = 0;
    reseed(17);
    const t = textures(), W = floor.x1 - floor.x0, D = floor.y1 - floor.y0, cx = (floor.x0 + floor.x1) / 2, cz = (floor.y0 + floor.y1) / 2;
    this.slab = grp(0, 0, 0, this.g);
    rbox(W + 0.6, 0.7, D + 0.6, 0.08, M('#3b3330', { roughness: 0.8 }), cx, -0.36, cz, this.slab, false);
    box(W + 0.62, 0.1, D + 0.62, M(P.brass), cx, -0.7, cz, this.slab, false);
    const map = t.floor.clone(); map.needsUpdate = true; map.repeat.set(W / 8, D / 8);
    const paint = new THREE.MeshStandardMaterial({ map, roughness: 0.55 });
    this.paints = [paint];
    flat(mesh(new THREE.PlaneGeometry(W, D), paint, cx, 0, cz, this.slab, false));
    /* what is built and the room round it, inside the floor; the envelope round it in a building */
    const own = { x0: Math.max(floor.x0, built.x0), y0: Math.max(floor.y0, built.y0), x1: Math.min(floor.x1, built.x1), y1: Math.min(floor.y1, built.y1) };
    const ow = own.x1 - own.x0, od = own.y1 - own.y0, ew = Math.max(ow, env?.w ?? 0), ed = Math.max(od, env?.d ?? 0), ocx = (own.x0 + own.x1) / 2;
    const b = { x0: ocx - ew / 2, x1: ocx + ew / 2, y0: own.y0, y1: own.y0 + ed };
    this.box = { x0: b.x0 - THICK, y0: b.y0 - THICK, x1: b.x1 + THICK, y1: b.y1 + THICK };
    this.inner = grp(0, 0, 0, this.g); this.inner.visible = false;
    const imap = t.floor.clone(); imap.needsUpdate = true; imap.repeat.set(ew / 8, ed / 8);
    const ipaint = new THREE.MeshStandardMaterial({ map: imap, roughness: 0.55 }); this.paints.push(ipaint);
    flat(mesh(new THREE.PlaneGeometry(ew + THICK, ed + THICK), ipaint, (b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2, this.inner, false));
    const spare: [number, number, number, number][] = [[b.x0, b.y0, own.x0, b.y1], [own.x1, b.y0, b.x1, b.y1], [own.x0, own.y1, own.x1, b.y1]];
    for (const [x0, y0, x1, y1] of spare) {
      if (x1 - x0 < 0.1 || y1 - y0 < 0.1) continue;
      const hm = hatch().clone(); hm.needsUpdate = true; hm.repeat.set((x1 - x0) / 2, (y1 - y0) / 2);
      flat(mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), new THREE.MeshStandardMaterial({ map: hm, roughness: 0.9 }), (x0 + x1) / 2, 0.004, (y0 + y1) / 2, this.inner, false));
    }
    if (ew > ow + 0.1 || ed > od + 0.1) {
      const line = M('#f5c330', { emissive: '#f5c330', emissiveIntensity: 0.2 });
      if (ed > od + 0.1) box(ow, 0.03, 0.16, line, ocx, 0.015, own.y1, this.inner, false);
      if (ew > ow + 0.1) for (const x of [own.x0, own.x1]) box(0.16, 0.03, od, line, x, 0.015, (own.y0 + own.y1) / 2, this.inner, false);
    }
    /* the lights of the ceiling, one every six tiles: only the pool each lays on the floor is drawn */
    const nx = Math.max(1, Math.round(ew / 6)), ny = Math.max(1, Math.round(ed / 6));
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) pool(this.g, b.x0 + ((i + 0.5) * ew) / nx, 0.02, b.y0 + ((j + 0.5) * ed) / ny, 3.6, this.night, 0.35, '#fff1d6');
    const wins = (len: number): [number, number][] => { const n = Math.max(1, Math.floor(len / 6)); return Array.from({ length: n }, (_, k) => [-len / 2 + ((k + 0.5) * len) / n, Math.min(2.2, len / n - 1)] as [number, number]); };
    const put = (x: number, z: number, ry: number, len: number) => { const g = grp(x, 0, z, this.g); g.rotation.y = ry; wall(len, wins(len), g, this.skies, tint); this.walls.push(g); };
    const bw = b.x1 - b.x0, bd = b.y1 - b.y0;
    put((b.x0 + b.x1) / 2, b.y0 - THICK / 2, 0, bw + THICK * 2);           // the back wall: its inside faces +y
    put((b.x0 + b.x1) / 2, b.y1 + THICK / 2, PI, bw + THICK * 2);          // the front: inside faces -y
    put(b.x0 - THICK / 2, (b.y0 + b.y1) / 2, PI / 2, bd);                 // the left: inside faces +x
    put(b.x1 + THICK / 2, (b.y0 + b.y1) / 2, -PI / 2, bd);                // the right: inside faces -x
    /* the name of the place, on the back wall, and a few things in the corners */
    const back = this.walls[0]!;
    const nm = board(Math.min(9, bw * 0.5), 1.1, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(246,236,214,.92)'; g.font = font(F.sign, h * 0.6); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FLEEX FACTORY', w / 2, h * 0.54); }, back, 1024);
    nm.position.set(0, 3.85, THICK / 2 + 0.02);
    for (const [x, z] of [[b.x0 + 1, b.y0 + 1], [b.x1 - 1.2, b.y0 + 1], [b.x0 + 1, b.y1 - 1.2], [b.x1 - 1.2, b.y1 - 1.2]] as const) prop(x, z, this.g);
  }

  /** Standing in its lot (`on`): the floor inside the walls only, no slab. Without, or while building, the slab and the whole floor. */
  /** The working level: the floor recedes to a neutral tint, so the belts and the trays stand out on it. */
  plain(on: boolean): void {
    if (on === this.plainOn && this.paints.every((m) => m.userData.plain === on)) return;
    this.plainOn = on;
    for (const m of this.paints) { m.color.set(on ? '#c4c2bd' : '#ffffff'); m.userData.plain = on; }
  }
  lot(on: boolean): void { this.slab.visible = !on; if (this.inner) this.inner.visible = on; }
  /** Day or night behind the windows. */
  mood(night: boolean): void {
    if (night === this.dark && this.skies.every((m) => m.userData.night === night)) return;
    this.dark = night;
    for (const m of this.skies) { m.color.set(night ? '#1b2540' : '#ffffff'); m.userData.night = night; }
  }
}
