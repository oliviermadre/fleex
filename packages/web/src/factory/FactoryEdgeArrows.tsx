import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Tooltip } from '../components/ui/Tooltip';
import type { EdgeArrow } from './edgeArrows';
import { ARROW_SIZE } from './edgeArrows';
import { lessMotion } from './flight';

/** An arrow as the page shows it: where it is, which way it points, what it says, and the same key while it points at the same things. */
export interface ShownArrow extends EdgeArrow { key: string; label: string }
export interface EdgeArrowsHandle {
  /** The arrows of the frame just drawn: nothing is rendered again while they stay where they were. */
  show(arrows: ShownArrow[]): void;
}
/** How long an arrow takes to fade out (`fx-edge-arrow-out` in index.css). */
const FADE_MS = 120;

const sameSpot = (a: ShownArrow[], b: ShownArrow[]) =>
  a.length === b.length && a.every((x, i) => { const y = b[i]!; return x.key === y.key && Math.round(x.x) === Math.round(y.x) && Math.round(x.y) === Math.round(y.y) && Math.abs(x.angle - y.angle) < 0.01 && x.label === y.label; });

/**
 * The arrows at the edge of the floor's view, one for each thing selected that is out of it (`edgeArrows.ts`): a
 * neutral disc whose chevron points at it, a count when it stands for several. Clicked, the camera goes there.
 * The draw loop hands them over at each frame it draws (`show`), so they follow the camera and the tickets; they
 * fade in and out, at once for whoever asked for less motion.
 */
export const FactoryEdgeArrows = forwardRef<EdgeArrowsHandle, { onGo: (ids: string[]) => void }>(function FactoryEdgeArrows({ onGo }, ref) {
  const [shown, setShown] = useState<ShownArrow[]>([]);
  const [leaving, setLeaving] = useState<ShownArrow[]>([]);
  const last = useRef<ShownArrow[]>([]);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = useCallback((next: ShownArrow[]) => {
    const was = last.current;
    if (sameSpot(was, next)) return;
    last.current = next;
    setShown(next);
    const keys = new Set(next.map((a) => a.key)), gone = was.filter((a) => !keys.has(a.key));
    if (!gone.length || lessMotion()) return;
    setLeaving((l) => [...l.filter((a) => !keys.has(a.key) && !gone.some((g) => g.key === a.key)), ...gone]);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLeaving([]), FADE_MS);
  }, []);
  useImperativeHandle(ref, () => ({ show }), [show]);

  const disc = (a: ShownArrow, out: boolean) => {
    const n = a.ids.length;
    const body = (
      <button key={`${out ? 'out' : 'in'}:${a.key}`} type="button" aria-label={a.label} data-edge-arrow={n} data-leaving={out ? '' : undefined} tabIndex={out ? -1 : undefined}
        onClick={out ? undefined : () => onGo(a.ids)}
        className="fx-edge-arrow pointer-events-auto absolute grid place-items-center rounded-full border-[1.5px] border-[var(--theme-text-primary)] bg-[var(--theme-bg-surface)] text-[var(--theme-text-primary)] shadow-md hover:brightness-110"
        style={{ left: a.x - ARROW_SIZE / 2, top: a.y - ARROW_SIZE / 2, width: ARROW_SIZE, height: ARROW_SIZE }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: `rotate(${a.angle}rad)` }}>
          <path d="M9 5l7 7-7 7" />
        </svg>
        {n > 1 && <span aria-hidden className="absolute -right-1.5 -top-1.5 min-w-[16px] rounded-full bg-[var(--theme-text-primary)] px-[4px] text-center font-mono text-[10px] font-bold leading-4 tabular-nums text-[var(--theme-bg-base)]">{n}</span>}
      </button>
    );
    return out ? body : <Tooltip key={`in:${a.key}`} placement="top" label={a.label}>{body}</Tooltip>;
  };
  if (!shown.length && !leaving.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[5]" aria-label="Selected, off screen" role="group">
      {leaving.map((a) => disc(a, true))}
      {shown.map((a) => disc(a, false))}
    </div>
  );
});
