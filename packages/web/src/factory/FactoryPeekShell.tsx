import { useEffect, useReducer, useRef, type CSSProperties, type ReactNode } from 'react';

/** How long the card takes to fold back into what it was about (`fx-peek-out` in index.css). */
export const PEEK_OUT_MS = 150;

/**
 * What ties the docked card to what was clicked: the card grows out of the ticket and folds back into it.
 *
 * `origin` is the ticket's place, counted from the card's own top left corner: the card scales from that point
 * (`.fx-peek` in index.css), so it is seen coming from the ticket to its dock on the right. When there is no card
 * any more, the last one stays for `PEEK_OUT_MS`, folding back to where the ticket now is, and takes no click
 * meanwhile. A card replaced by another one (another ticket picked) is not kept: the new one grows out of its own.
 */
export function PeekShell({ origin, color, children }: {
  origin: { x: number; y: number } | null;
  /** The colour of the floor shown, in a factory of several: the card's edge and its shadow take it (`--fx-floor`). */
  color?: string | null; children: ReactNode;
}) {
  const has = children != null && children !== false;
  const last = useRef<{ node: ReactNode; origin: { x: number; y: number } | null } | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  if (has) last.current = { node: children, origin: origin ?? last.current?.origin ?? null };
  else if (last.current && origin) last.current.origin = origin;
  useEffect(() => {
    if (has || !last.current) return;
    const t = window.setTimeout(() => { last.current = null; redraw(); }, PEEK_OUT_MS);
    return () => window.clearTimeout(t);
  }, [has]);
  const shown = last.current;
  if (!shown) return null;
  const o = shown.origin;
  return (
    <div className="contents" data-peek-leaving={has ? undefined : ''}
      style={{ ...(o ? { '--peek-ox': `${Math.round(o.x)}px`, '--peek-oy': `${Math.round(o.y)}px` } : null), ...(color ? { '--fx-floor': color } : null) } as CSSProperties}>
      {shown.node}
    </div>
  );
}
