import { describe, expect, it } from 'vitest';
import { KEY_PAN_MAX, KEY_PAN_MIN, KEY_PAN_RAMP_MS, isArrow, keyPanDir, keyPanSpeed } from './keyPan';

describe('gliding the view with the arrows', () => {
  it('starts at the floor speed, reaches the ceiling at the end of the ramp, and stays there', () => {
    expect(keyPanSpeed(0)).toBe(KEY_PAN_MIN);
    expect(keyPanSpeed(KEY_PAN_RAMP_MS)).toBe(KEY_PAN_MAX);
    expect(keyPanSpeed(KEY_PAN_RAMP_MS * 10)).toBe(KEY_PAN_MAX);
    expect(keyPanSpeed(-50)).toBe(KEY_PAN_MIN);
  });

  it('rises along the curve: a power of 2 is slow at first, 0.5 quick at first, 1 a straight line', () => {
    const half = (curve: number) => keyPanSpeed(500, 0, 1000, 1000, curve);
    expect(half(1)).toBe(500);
    expect(half(2)).toBe(250);
    expect(half(0.5)).toBeCloseTo(707.1, 1);
    for (let t = 0; t < 1000; t += 100) expect(keyPanSpeed(t + 100, 0, 1000, 1000, 2)).toBeGreaterThan(keyPanSpeed(t, 0, 1000, 1000, 2));
  });

  it('goes diagonally with two arrows, no faster than with one; two that cancel out go nowhere', () => {
    expect(keyPanDir(['ArrowRight'])).toEqual({ x: 1, y: 0 });
    const d = keyPanDir(['ArrowUp', 'ArrowLeft']);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
    expect(d.x).toBeLessThan(0); expect(d.y).toBeLessThan(0);
    expect(keyPanDir(['ArrowLeft', 'ArrowRight'])).toEqual({ x: 0, y: 0 });
    expect(keyPanDir([])).toEqual({ x: 0, y: 0 });
  });

  it('knows the arrows from the other keys', () => {
    expect(isArrow('ArrowDown')).toBe(true);
    expect(isArrow('a')).toBe(false);
  });
});
