import { describe, expect, it } from 'vitest';
import { TimerPulse } from '../../src/infrastructure/services/timer-pulse.js';

describe('TimerPulse', () => {
  const beatEvery = (p: TimerPulse, at: { t: number }, ms: number, step = 1000) => { for (let i = 0; i < ms; i += step) { at.t += step; p.beat(); } };
  it('is not frozen while it beats, nor before it could be told', () => {
    const at = { t: 0 }, p = new TimerPulse(() => at.t);
    expect(p.frozen()).toBe(false);
    beatEvery(p, at, 30_000);
    expect(p.frozen()).toBe(false);
  });
  it('is frozen when its timers stop, or only run now and then, when something wakes the process', () => {
    const at = { t: 0 }, p = new TimerPulse(() => at.t);
    beatEvery(p, at, 30_000);
    at.t += 11_000;
    expect(p.frozen()).toBe(true);
    beatEvery(p, at, 40_000, 4000);
    expect(p.frozen()).toBe(true);
  });
  it('is well again a few seconds after the machine woke up', () => {
    const at = { t: 0 }, p = new TimerPulse(() => at.t);
    beatEvery(p, at, 30_000);
    at.t += 3_600_000;
    beatEvery(p, at, 6000);
    expect(p.frozen()).toBe(false);
  });
});
