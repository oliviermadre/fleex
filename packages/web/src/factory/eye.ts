/**
 * The view seen through a camera: for a skin that shows the floor in perspective (`Skin.eye`), where the camera
 * stands, what pixel a point of the floor falls on, and what point of the floor a pixel shows.
 *
 * The view keeps its camera as it always has (`FactoryView.cam`): the point of the floor in the middle of the view, and
 * how close it is seen (pixels per tile, there). Seen through a camera, two more say where from: how far round the
 * floor it has turned (`yaw`) and how high over it it stands (`tilt`). Plain maths, no three.js: the view answers a
 * click with it before the skin that paints in 3D has loaded, and that skin's camera is made from it (`basis`).
 *
 * Space: the floor's x and y, and the height over it in tiles. Seen with no turn, the floor is the right way up: its x
 * to the right, its y down the screen, as every other skin shows it.
 */

/** How wide the camera sees, top to bottom, in degrees: narrow, so the floor keeps its proportions. */
export const FOV = 30;
/** How high over the floor the camera stands, as an angle from the floor, at first and at most and least. */
export const TILT = 52 * Math.PI / 180;
export const TILT_MIN = 24 * Math.PI / 180, TILT_MAX = 89 * Math.PI / 180;

export interface EyeCam { x: number; y: number; z: number; yaw: number; tilt: number }

/** The camera, worked out for a view of that size: where it stands and which way it looks, right and up. */
export interface Basis {
  /** Where it stands: floor x, height, floor y. */
  ex: number; eh: number; ey: number;
  /** Where it looks (f), what is right (r) and up (u) of what it sees, in the same order. */
  fx: number; fh: number; fy: number;
  rx: number; rh: number; ry: number;
  ux: number; uh: number; uy: number;
  /** Pixels per unit of the image plane at one unit away. */
  k: number;
  /** How far it is from the point it looks at, in tiles. */
  d: number;
  w: number; h: number;
}

export function basis(cam: EyeCam, w: number, h: number): Basis {
  const half = Math.tan((FOV / 2) * Math.PI / 180), k = (Math.max(1, h) / 2) / half, d = k / Math.max(1e-6, cam.z);
  const ct = Math.cos(cam.tilt), st = Math.sin(cam.tilt), sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
  /* from the point looked at to the camera: back down the floor's y, turned by the yaw, and up by the tilt */
  const bx = ct * sy, bh = st, by = ct * cy;
  const ex = cam.x + bx * d, eh = bh * d, ey = cam.y + by * d;
  const fx = -bx, fh = -bh, fy = -by;
  /* right: f × up, up being the height; then up of the picture: r × f */
  let rx = -fy, rh = 0, ry = fx;
  const rl = Math.hypot(rx, ry) || 1; rx /= rl; ry /= rl;
  /* seen from straight above the cross product has no length: right is then the floor's x turned by the yaw */
  if (Math.hypot(fx, fy) < 1e-6) { rx = cy; ry = -sy; rh = 0; }
  const ux = rh * fy - ry * fh, uh = ry * fx - rx * fy, uy = rx * fh - rh * fx;
  return { ex, eh, ey, fx, fh, fy, rx, rh, ry, ux, uh, uy, k, d, w, h };
}

/** The pixel a point (floor x, floor y, height) falls on, and how far ahead of the camera it is (≤ 0: behind it). */
export function project(B: Basis, x: number, y: number, hgt = 0): { x: number; y: number; d: number } {
  const px = x - B.ex, ph = hgt - B.eh, py = y - B.ey;
  const d = px * B.fx + ph * B.fh + py * B.fy, q = Math.max(1e-4, d);
  return { x: B.w / 2 + (B.k * (px * B.rx + ph * B.rh + py * B.ry)) / q, y: B.h / 2 - (B.k * (px * B.ux + ph * B.uh + py * B.uy)) / q, d };
}

/** The line of sight through a pixel: from the camera, which way (not of unit length). */
export function ray(B: Basis, sx: number, sy: number): { x: number; h: number; y: number } {
  const a = (sx - B.w / 2) / B.k, b = -(sy - B.h / 2) / B.k;
  return { x: B.fx + B.rx * a + B.ux * b, h: B.fh + B.rh * a + B.uh * b, y: B.fy + B.ry * a + B.uy * b };
}

/**
 * The point at that height (the floor: 0) seen at a pixel. A pixel above the horizon shows no point of the floor:
 * the farthest one in that direction is given, far out but never past it.
 */
export function onPlane(B: Basis, sx: number, sy: number, at = 0): { x: number; y: number } {
  const r = ray(B, sx, sy), down = Math.min(r.h, -0.02 * Math.hypot(r.x, r.y) - 1e-6), t = Math.min((at - B.eh) / down, B.d * 8);
  return { x: B.ex + r.x * t, y: B.ey + r.y * t };
}

/**
 * Where the line of sight through a pixel first meets a box standing on the floor (its tiles, as high as `hgt`): how
 * far along it (null: it does not).
 */
export function hitBox(B: Basis, sx: number, sy: number, x0: number, y0: number, x1: number, y1: number, hgt: number, h0 = 0): number | null {
  const r = ray(B, sx, sy), o = [B.ex, B.eh, B.ey], v = [r.x, r.h, r.y], lo = [x0, h0, y0], hi = [x1, hgt, y1];
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(v[i]!) < 1e-9) { if (o[i]! < lo[i]! || o[i]! > hi[i]!) return null; continue; }
    let a = (lo[i]! - o[i]!) / v[i]!, b = (hi[i]! - o[i]!) / v[i]!;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

/** Pixels per tile at that point of the floor, seen from that camera: how big something there looks. */
export function scaleAt(B: Basis, x: number, y: number, hgt = 0): number {
  const px = x - B.ex, ph = hgt - B.eh, py = y - B.ey, d = px * B.fx + ph * B.fh + py * B.fy;
  return B.k / Math.max(1e-4, d);
}
