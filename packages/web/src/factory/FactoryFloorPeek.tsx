import { useEffect, useRef } from 'react';
import { useActiveTheme } from '../hooks/useActiveTheme';
import { cn } from '../lib/cn';
import type { Theme } from '../lib/themes';
import { floorThumb, THUMB_H, THUMB_W } from './floorThumb';
import type { FloorView } from './floors';
import { span } from './format';
import { NEED_LABEL, needsOf } from './needs';
import type { SkinId } from './skins';

/** How many of a floor's needs the card lists: the longest waits, as the Needs you list starts. */
const NEEDS_SHOWN = 2;
/* a custom theme keeps its id when its colours are edited: the picture is told apart by them too */
const themeKey = (t: Theme) => `${t.id}:${JSON.stringify(t.colors)}`;
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** The picture of the floor, kept (`floorThumb.ts`): laid on the card's canvas, never painted anew while it is open. */
function Thumb({ f, skin }: { f: FloorView; skin: SkinId }) {
  const ref = useRef<HTMLCanvasElement>(null), theme = themeKey(useActiveTheme()), layout = f.state?.floor.layout ?? null;
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !layout) return;
    const pic = floorThumb(f.id, layout, skin, theme), c = cv.getContext('2d');
    if (!pic || !c) return;
    cv.width = pic.width; cv.height = pic.height;
    c.drawImage(pic, 0, 0);
  }, [f.id, layout, skin, theme]);
  const box = 'block rounded-[5px] border border-[var(--theme-border)] bg-[var(--theme-bg-base)]';
  if (!layout) return <div className={cn(box, 'flex items-center justify-center text-[11px] text-[var(--theme-text-muted)]')} style={{ width: THUMB_W, height: THUMB_H }}>Not opened yet</div>;
  return <canvas ref={ref} aria-hidden data-testid="floor-thumb" className={box} style={{ width: THUMB_W, height: THUMB_H }} />;
}

/**
 * What a floor of the rail is, told in a card beside its row when the pointer rests on it (`FactoryFloorRail`): its
 * picture, its name, the rail's counts in words, and the first of what waits for someone there. All of it from what
 * the page holds of the floor: nothing is read for it. The card answers nothing: it goes when the pointer leaves the row.
 */
export function FactoryFloorPeek({ f, skin }: { f: FloorView; skin: SkinId }) {
  const on = f.tickets + f.items, max = f.state?.floor.settings.maxConcurrentRuns;
  const needs = f.state ? needsOf(f.state.tickets, f.state.floor.layout.machines, f.state.serverTime) : null;
  const num = (n: number) => <b className="font-mono font-semibold tabular-nums">{n}</b>;
  return (
    <div className="fx-floor-peek flex w-[240px] flex-col gap-2 rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] p-3 text-[11.5px] leading-snug text-[var(--theme-text-secondary)] shadow-lg">
      <div className="flex min-w-0 items-center gap-1.5">
        <span aria-hidden className="h-[9px] w-[9px] flex-none rounded-[2px]" style={{ background: f.color }} />
        <b className="min-w-0 truncate text-[12.5px] font-semibold text-[var(--theme-text-primary)]">{f.n} · {f.name}</b>
      </div>
      <Thumb f={f} skin={skin} />
      <div className="flex flex-col gap-0.5" data-testid="floor-counts">
        <span>{num(f.tickets)} {plural(f.tickets, 'ticket')}{f.items > 0 && <>, {num(f.items)} {plural(f.items, 'item')}</>} on this floor</span>
        <span>{num(f.running)} {plural(f.running, 'run')} in progress{max != null && <>, {num(max)} at most at once</>}</span>
        {/* the rail's badge, in words: its colour too */}
        {f.needs > 0
          ? <span className={f.bad ? 'text-[var(--theme-danger)]' : 'text-[var(--theme-warning)]'}>{num(f.needs)} of {num(on)} {plural(f.needs, 'waits', 'wait')} for you{f.bad && ' · a run failed'}</span>
          : <span className="text-[var(--theme-text-muted)]">Nothing waits for you</span>}
      </div>
      {f.needs > 0 && (
        <div className="flex flex-col gap-0.5 border-t border-[var(--theme-border)] pt-2" data-testid="floor-needs">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)]">Needs you</span>
          {!needs ? <span className="text-[var(--theme-text-muted)]">Open the floor to see them</span> : <>
            {needs.slice(0, NEEDS_SHOWN).map((n) => (
              <span key={n.ticket.ticketId} className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                <span className="min-w-0 truncate text-[var(--theme-text-primary)]">{n.ticket.info?.displayId != null && <span className="font-mono text-[var(--theme-text-muted)]">#{n.ticket.info.displayId} </span>}{n.ticket.info?.title ?? n.ticket.ticketId}</span>
                <span className="flex-none">· {NEED_LABEL[n.kind]}</span>
                <span className="ml-auto flex-none pl-1 font-mono text-[10.5px] text-[var(--theme-text-muted)]">{span(n.waitMs)}</span>
              </span>
            ))}
            {needs.length > NEEDS_SHOWN && <span className="text-[var(--theme-text-muted)]">+{needs.length - NEEDS_SHOWN} more</span>}
          </>}
        </div>
      )}
      <span className="text-[10.5px] text-[var(--theme-text-muted)]">Click: open · Double-click: settings · Drag: move</span>
    </div>
  );
}
