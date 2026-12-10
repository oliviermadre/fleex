/**
 * Moving the view with the arrow keys, as a strategy game does: held, an arrow glides the view that way, slowly at
 * first, then faster and faster up to a ceiling; let go, it slows down for a moment instead of stopping dead. Two
 * arrows held together go diagonally, no faster than one. The key's own repeat is not what moves it: one glide per
 * frame of the screen, so nothing jumps. Pure helpers and one hook; the page says how to move the view.
 */
import { useEffect, useMemo, useRef } from 'react';

/* ---- the knobs, to be tuned by hand ---- */
/** The glide's speed as an arrow goes down, in pixels of screen per second (whatever the zoom). */
export const KEY_PAN_MIN = 300;
/** Its ceiling, reached after `KEY_PAN_RAMP_MS` held, in pixels of screen per second. */
export const KEY_PAN_MAX = 1800;
/** How long an arrow is held before the glide reaches its ceiling, in milliseconds. */
export const KEY_PAN_RAMP_MS = 700;
/**
 * The shape of the ramp from `KEY_PAN_MIN` to `KEY_PAN_MAX`, as a power of the time held: 1 a straight line, 2 slow
 * at first then quicker (ease-in), 0.5 quick at first then levelling off (ease-out).
 */
export const KEY_PAN_CURVE = 2;
/** How long the glide takes to come to a stop once every arrow is let go, in milliseconds; 0 stops it dead. */
export const KEY_PAN_STOP_MS = 150;

export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';
const STEP: Record<ArrowKey, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
export const isArrow = (key: string): key is ArrowKey => key in STEP;

/** The glide's speed after an arrow was held `heldMs`, in pixels per second: from the floor to the ceiling along the curve. */
export function keyPanSpeed(heldMs: number, min = KEY_PAN_MIN, max = KEY_PAN_MAX, rampMs = KEY_PAN_RAMP_MS, curve = KEY_PAN_CURVE): number {
  const k = rampMs <= 0 ? 1 : Math.min(1, Math.max(0, heldMs / rampMs));
  return min + (max - min) * k ** curve;
}

/** Where the arrows held point, as a direction of length 1 (or 0, 0 for none, or for two that cancel out). */
export function keyPanDir(held: Iterable<ArrowKey>): { x: number; y: number } {
  let x = 0, y = 0;
  for (const k of held) { x += STEP[k][0]; y += STEP[k][1]; }
  const n = Math.hypot(x, y);
  return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
}

export interface KeyPan {
  /** An arrow went down (its repeats change nothing). */
  press(key: ArrowKey): void;
  /** An arrow came up. */
  release(key: ArrowKey): void;
  /** Every arrow let go at once, with no glide out (the window lost the keyboard). */
  stop(): void;
}

/**
 * Glide `move(dx, dy)` (pixels of screen, the way the view goes) while arrows are held. Nothing glides while
 * `paused()` says so (the view is being dragged).
 */
export function useKeyPan(move: (dx: number, dy: number) => void, paused: () => boolean): KeyPan {
  const fns = useRef({ move, paused }); fns.current = { move, paused };
  const st = useRef({ held: new Set<ArrowKey>(), since: 0, last: 0, raf: 0, vx: 0, vy: 0, out: 0, outSpeed: 0, ox: 0, oy: 0 });

  const pan = useMemo<KeyPan>(() => {
    const s = st.current;
    const frame = (ts: number) => {
      s.raf = 0;
      const dt = Math.min(0.05, Math.max(0, (ts - s.last) / 1000));
      s.last = ts;
      if (s.held.size) {
        const d = keyPanDir(s.held), v = keyPanSpeed(ts - s.since);
        s.vx = d.x * v; s.vy = d.y * v;
      } else {
        /* let go: the speed it had falls to nothing over KEY_PAN_STOP_MS, the same way */
        const left = KEY_PAN_STOP_MS > 0 ? 1 - (ts - s.out) / KEY_PAN_STOP_MS : 0;
        if (left <= 0 || !s.outSpeed) { s.vx = 0; s.vy = 0; return; }
        s.vx = s.ox * s.outSpeed * left; s.vy = s.oy * s.outSpeed * left;
      }
      if ((s.vx || s.vy) && !fns.current.paused()) fns.current.move(s.vx * dt, s.vy * dt);
      s.raf = requestAnimationFrame(frame);
    };
    const run = () => { if (!s.raf) { s.last = performance.now(); s.raf = requestAnimationFrame(frame); } };
    return {
      press(key) {
        if (s.held.has(key)) return;
        /* from rest (or a glide out), the ramp starts over; another arrow joining one held keeps the speed reached */
        if (!s.held.size) s.since = performance.now();
        s.held.add(key); run();
      },
      release(key) {
        if (!s.held.delete(key) || s.held.size) return;
        s.out = performance.now(); s.outSpeed = Math.hypot(s.vx, s.vy);
        if (s.outSpeed) { s.ox = s.vx / s.outSpeed; s.oy = s.vy / s.outSpeed; }
      },
      stop() { s.held.clear(); s.vx = 0; s.vy = 0; s.outSpeed = 0; if (s.raf) { cancelAnimationFrame(s.raf); s.raf = 0; } },
    };
  }, []);

  useEffect(() => () => pan.stop(), [pan]);
  return pan;
}
