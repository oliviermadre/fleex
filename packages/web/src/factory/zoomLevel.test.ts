import { describe, expect, it } from 'vitest';
import { CLOSE_Z, levelOf } from './zoomLevel';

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
