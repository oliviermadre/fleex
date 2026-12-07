import { describe, expect, it } from 'vitest';
import { armHeight, CLOSE_Z, fades, levelOf, restHeight } from './zoomLevel';

describe('levelOf', () => {
  it('close when zoomed in', () => {
    expect(levelOf(80, false, 'working')).toBe('close');
  });
  it('working when zoomed out', () => {
    expect(levelOf(20, false, 'close')).toBe('working');
  });
  it('no flicker round the threshold', () => {
    expect(levelOf(CLOSE_Z * 0.97, false, 'close')).toBe('close');
    expect(levelOf(CLOSE_Z * 1.03, false, 'working')).toBe('working');
    expect(levelOf(CLOSE_Z * 0.94, false, 'close')).toBe('working');
    expect(levelOf(CLOSE_Z * 1.06, false, 'working')).toBe('close');
  });
  it('build mode is always close', () => {
    expect(levelOf(10, true, 'working')).toBe('close');
  });
});

describe('first frame and fade', () => {
  it('the first frame takes its level from the zoom alone', () => {
    expect(levelOf(30, false, null)).toBe('working');
    expect(levelOf(CLOSE_Z * 0.97, false, null)).toBe('working');
    expect(levelOf(80, false, null)).toBe('close');
  });
  it('fades only from a level that was shown', () => {
    expect(fades(null, 'working')).toBe(false);
    expect(fades('close', 'close')).toBe(false);
    expect(fades('close', 'working')).toBe(true);
  });
});

describe('heights at the working level', () => {
  it('a crate an arm takes or drops sits on the block, not at the close height', () => {
    expect(restHeight('working', 0.2, 0.5)).toBe(0.5);
    expect(restHeight('close', 0.2, 0.5)).toBe(0.2);
    expect(restHeight('working', 0.2, undefined)).toBe(0.2);
  });
  it('an arm is only as tall as its base: it does not catch clicks meant for what stands behind it', () => {
    expect(armHeight('working')).toBeLessThanOrEqual(0.35);
    expect(armHeight('close')).toBe(1.3);
  });
});
