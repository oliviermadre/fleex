import { describe, expect, it } from 'vitest';
import { AWAKE_MS, MAX_STEP_S, frameGap } from './frameRate';

const hz = (gap: number) => Math.round(1000 / gap);

describe('frameGap', () => {
  it('draws at 60 a second while someone is at it', () => {
    expect(hz(frameGap({ sinceWake: 0, focused: true, running: false, moving: false }))).toBeGreaterThanOrEqual(60);
    expect(hz(frameGap({ sinceWake: AWAKE_MS - 1, focused: true, running: true, moving: true }))).toBeGreaterThanOrEqual(60);
  });

  it('never waits more than a 60 Hz frame at full rate, so a 60 Hz screen loses none', () => {
    expect(frameGap({ sinceWake: 0, focused: true, running: true, moving: true })).toBeLessThan(1000 / 60);
  });

  it('skips every other frame of a 120 Hz screen at full rate', () => {
    expect(frameGap({ sinceWake: 0, focused: true, running: true, moving: true })).toBeGreaterThan(1000 / 120);
  });

  it('settles at 30 a second while the floor is not stopped, even with nothing on its belts: they turn', () => {
    expect(hz(frameGap({ sinceWake: AWAKE_MS, focused: true, running: true, moving: false }))).toBe(32);
    expect(hz(frameGap({ sinceWake: AWAKE_MS, focused: true, running: true, moving: true }))).toBe(32);
  });

  it('draws twice a second when the floor is stopped and nothing moves on it', () => {
    expect(frameGap({ sinceWake: AWAKE_MS, focused: true, running: false, moving: false })).toBeGreaterThan(400);
    expect(frameGap({ sinceWake: 0, focused: false, running: false, moving: false })).toBeGreaterThan(400);
    /* what is moved by hand on a stopped floor still slides to its place */
    expect(hz(frameGap({ sinceWake: AWAKE_MS, focused: true, running: false, moving: true }))).toBe(32);
  });

  it('keeps the belts turning when the window is not in front, at half the rate: it may be watched on another screen', () => {
    expect(hz(frameGap({ sinceWake: 0, focused: false, running: true, moving: false }))).toBe(15);
    expect(hz(frameGap({ sinceWake: 0, focused: false, running: true, moving: true }))).toBe(15);
  });

  it('draws at least 30 a second while a ping runs on the minimap, stopped or behind, and as before once it is over', () => {
    expect(hz(frameGap({ sinceWake: AWAKE_MS, focused: true, running: false, moving: false, pinging: true }))).toBe(32);
    expect(hz(frameGap({ sinceWake: 0, focused: false, running: false, moving: false, pinging: true }))).toBe(32);
    /* never slower than without it */
    expect(frameGap({ sinceWake: 0, focused: true, running: true, moving: false, pinging: true })).toBe(frameGap({ sinceWake: 0, focused: true, running: true, moving: false }));
    expect(frameGap({ sinceWake: AWAKE_MS, focused: true, running: false, moving: false, pinging: false })).toBeGreaterThan(400);
  });

  it('never waits longer than the floor\'s clock may step, while it runs', () => {
    expect(frameGap({ sinceWake: 0, focused: false, running: true, moving: false })).toBeLessThan(MAX_STEP_S * 1000);
  });
});
