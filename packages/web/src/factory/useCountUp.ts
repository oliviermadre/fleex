import { useEffect, useRef, useState } from 'react';

/** Whether the reader asked for less motion (or there is no way to animate): figures and deltas then change at once. */
export const reduced = (): boolean =>
  typeof window === 'undefined' || typeof window.matchMedia !== 'function' || typeof requestAnimationFrame !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A figure that counts up to its value (ease-out, ~400 ms): from 0 when it first shows, from what it shows when the value
 * changes. Straight to the value when motion is reduced, or when there is no value.
 */
export function useCountUp(value: number | null, ms = 400): number | null {
  const [shown, setShown] = useState<number | null>(() => (value === null || reduced() ? value : 0));
  const at = useRef<number | null>(shown);
  useEffect(() => {
    if (value === null || reduced()) { at.current = value; setShown(value); return; }
    const from = at.current ?? 0, start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms), v = k === 1 ? value : from + (value - from) * (1 - (1 - k) ** 3);
      at.current = v; setShown(v);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);
  return shown;
}
