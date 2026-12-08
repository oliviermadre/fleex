/** The floor's totals count up when they show (a touch of delight), but never for who asked for less motion. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCountUp } from './useCountUp';

let frames: FrameRequestCallback[] = [], clock = 0;
const motion = (reduce: boolean) => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduce') }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
};
const tick = (ms: number) => act(() => { clock += ms; const run = frames; frames = []; for (const f of run) f(clock); });

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); frames = []; clock = 0; });

describe('useCountUp', () => {
  it('counts from 0 up to the value in 400 ms, then from what it shows to a new value', () => {
    motion(false);
    const { result, rerender } = renderHook(({ v }) => useCountUp(v), { initialProps: { v: 100 as number | null } });
    expect(result.current).toBe(0);
    tick(200);
    expect(result.current).toBeGreaterThan(50);
    expect(result.current).toBeLessThan(100);
    tick(200);
    expect(result.current).toBe(100);
    rerender({ v: 200 });
    tick(0);
    expect(result.current).toBe(100);
    tick(400);
    expect(result.current).toBe(200);
  });

  it('shows the value at once when motion is reduced, and a missing value as missing', () => {
    motion(true);
    expect(renderHook(() => useCountUp(100)).result.current).toBe(100);
    motion(false);
    expect(renderHook(() => useCountUp(null)).result.current).toBeNull();
  });
});
