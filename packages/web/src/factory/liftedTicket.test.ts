import { describe, it, expect } from 'vitest';
import { bounce, BOUNCE_MS, DUST_MS, easeVx, landingDust, LIFT, MAX_TILT, tilt } from './liftedTicket';

describe('a ticket in hand', () => {
  it('leans the way it goes, the faster the more, a big gesture up to 20°', () => {
    expect(tilt(0)).toBe(0);
    expect(tilt(300)).toBeGreaterThan(0);
    expect(tilt(-300)).toBeLessThan(0);
    expect(tilt(600)).toBeGreaterThan(tilt(300));
    expect(tilt(450) * 180 / Math.PI).toBeCloseTo(8, 0);
    expect(tilt(1000) * 180 / Math.PI).toBeGreaterThan(14);
    expect(tilt(1e6)).toBeCloseTo((20 * Math.PI) / 180);
    expect(tilt(1e6)).toBeLessThanOrEqual(MAX_TILT);
    expect(tilt(-1e6)).toBeCloseTo(-MAX_TILT);
    expect(tilt(Number.NaN)).toBe(0);
  });

  it('follows the pointer eased, and comes back upright once it stops', () => {
    const once = easeVx(0, 1000, 16);
    expect(once).toBeGreaterThan(0);
    expect(once).toBeLessThan(1000);
    let vx = 1000;
    for (let i = 0; i < 40; i++) vx = easeVx(vx, 0, 16);
    expect(Math.abs(tilt(vx))).toBeLessThan(0.001);
  });

  it('comes down from its size in hand with a small bounce, then is its own size', () => {
    expect(bounce(0)).toBeCloseTo(LIFT);
    const dip = Math.min(...Array.from({ length: 18 }, (_, i) => bounce(i * 10)));
    expect(dip).toBeLessThan(1);
    expect(dip).toBeGreaterThan(0.9);
    expect(bounce(BOUNCE_MS)).toBe(1);
    expect(bounce(-5)).toBe(1);
  });

  it('raises dust as it comes down, blown out on both sides, that spreads, fades and is gone', () => {
    const early = landingDust(20, 1), late = landingDust(400, 1);
    expect(early.some((q) => q.dx < 0) && early.some((q) => q.dx > 0)).toBe(true);
    const reach = (ps: typeof early) => Math.max(...ps.map((q) => Math.abs(q.dx)));
    expect(reach(late)).toBeGreaterThan(reach(early));
    expect(Math.max(...late.map((q) => q.alpha))).toBeLessThan(Math.max(...early.map((q) => q.alpha)));
    expect(landingDust(DUST_MS, 1)).toEqual([]);
    expect(landingDust(-1, 1)).toEqual([]);
  });
});
