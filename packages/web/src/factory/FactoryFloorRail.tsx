import { useEffect, useId, useRef, useState } from 'react';
import { Tooltip } from '../components/ui/Tooltip';
import { FloatingPortal, usePopover } from '../hooks/usePopover';
import { cn } from '../lib/cn';
import { FactoryFloorPeek } from './FactoryFloorPeek';
import { dropPlace, type FloorView } from './floors';
import type { SkinId } from './skins';

/** How wide the rail is: a colour, a number, a name of a dozen letters and a count. */
export const RAIL_W = 126;
/** How far the pointer goes with a floor held before it is being moved, not clicked. */
const DRAG_PX = 5;
/** Near the top or the foot of a rail that scrolls, a floor in hand scrolls it: this close, this much at a time. */
const SCROLL_EDGE = 14, SCROLL_BY = 8;
/** How long the pointer (or the keyboard's focus) rests on a floor before its card opens. */
export const PEEK_MS = 250;
/** A card closed by the pointer leaving its row this little before: the next row's opens at once, the pointer is going down the pile. */
const PEEK_GLIDE_MS = 150;

/**
 * The floors of the factory, piled beside the minimap: the top floor at the top, the ground floor at the bottom, the
 * one shown lit in its colour. Each row says what the floor is (its colour, its number from the ground, its name)
 * and what is on it: how many it carries, and when some of them wait for someone, how many out of it (`2/7`, or `2` when
 * all of them do) in a badge (red when a run failed there). So what waits elsewhere is seen without going there.
 *
 * The pointer resting on a row a quarter of a second opens a card beside it that tells the floor in words
 * (`FactoryFloorPeek`): it goes the moment the pointer leaves the row, presses it or takes it away.
 *
 * A click goes to a floor, a double-click opens its settings, and a floor dragged up or down the rail is moved among
 * the others: a line shows where it would go, Escape puts it back. A floor where runs are going is lit as producing:
 * its colour pulses, a striped belt runs along its foot and `▸N` says how many (`fx-floor-run…` in index.css). Under the pile, a new floor and every floor at
 * once. The rows get thinner before the rail scrolls; when it scrolls, the floor shown is kept in view.
 *
 * A ticket selected on another floor (from Needs you) has that floor pointed out the same way, with ↑ or ↓ for where
 * it is from the floor shown; a click on it then flies to the ticket instead of only showing the floor.
 *
 * Shown only for a factory that has several floors: with one, there is nothing to tell apart.
 */
export function FactoryFloorRail({ floors, lit, away, skin = 'fleex', onGo, onEdit, onMove, onStack, onNew }: {
  floors: readonly FloorView[];
  /** The skin the floor is painted in: the card's picture of a floor is too. */
  skin?: SkinId;
  /** A floor to point out: the one the teleporter selected leads to. */
  lit?: string | null;
  /** The ticket selected on another floor: that floor, what to call the ticket (`#123`), and the way to it. */
  away?: { floorId: string; ticket: string; onGo: () => void } | null;
  onGo: (id: string) => void; onEdit: (id: string) => void;
  /** A floor was dropped at another place of the pile: `position` counts from the ground, 1 first. */
  onMove: (id: string, position: number) => void;
  onStack: () => void; onNew: () => void;
}) {
  const rows = [...floors].reverse(), shown = floors.find((f) => f.shown) ?? null, shownId = shown?.id ?? null;
  const list = useRef<HTMLDivElement>(null);
  /* the floor under the pointer since it was pressed, and whether that press became a move (its click then does nothing) */
  const press = useRef<{ id: string; y: number } | null>(null), moved = useRef(false);
  const [drag, setDrag] = useState<{ id: string; slot: number; top: number } | null>(null);

  /* the card of the floor the pointer (or the focus) rests on: its row, the wait before it opens, when the last one closed */
  const [peek, setPeek] = useState<string | null>(null), peekId = useId();
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null), shutAt = useRef(0), pointerFocus = useRef(false);
  const { refs, floatingStyles } = usePopover({ placement: 'right-start', gap: 8, role: null, open: peek !== null, enableClick: false, enableDismiss: false });
  const stopWait = () => { if (wait.current !== null) { clearTimeout(wait.current); wait.current = null; } };
  const shut = () => { stopWait(); setPeek((open) => { if (open !== null) shutAt.current = Date.now(); return null; }); };
  /** A row rested on: its card opens after a while, at once when another was open a moment ago; never with a floor in hand. */
  const aim = (id: string, el: HTMLElement) => {
    stopWait();
    if (press.current || drag) return;
    refs.setReference(el);
    if (peek !== null || Date.now() - shutAt.current < PEEK_GLIDE_MS) { setPeek(id); return; }
    wait.current = setTimeout(() => { wait.current = null; setPeek(id); }, PEEK_MS);
  };
  useEffect(() => () => { if (wait.current !== null) clearTimeout(wait.current); }, []);
  /* Escape closes the card, and is still what it was for the rest of the page */
  const peeking = peek !== null;
  useEffect(() => {
    if (!peeking) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { stopWait(); setPeek(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [peeking]);
  const peeked = peek !== null ? floors.find((f) => f.id === peek) ?? null : null;

  /* the floor shown stays in view when the rail scrolls: it may have been reached by a key, or from a card */
  useEffect(() => { list.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest' }); }, [shownId, floors.length]);
  /* Escape puts a floor in hand back, and is not also the command card's "Previous" */
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopImmediatePropagation(); e.preventDefault(); press.current = null; moved.current = true; setDrag(null); };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dragging]);

  /** The gap of the pile the pointer is at (0 over the top floor, one more under each row), and where its line is drawn. */
  const gapAt = (y: number): { slot: number; top: number } | null => {
    const box = list.current, els = box ? [...box.querySelectorAll<HTMLElement>('[data-floor]')] : [];
    if (!box || !els.length) return null;
    let slot = 0;
    for (const el of els) { const r = el.getBoundingClientRect(); if (y > r.top + r.height / 2) slot++; }
    const at = els[Math.min(slot, els.length - 1)]!.getBoundingClientRect(), frame = box.getBoundingClientRect();
    return { slot, top: (slot < els.length ? at.top - 2 : at.bottom + 1) - frame.top + box.scrollTop };
  };
  const onMovePointer = (e: React.PointerEvent) => {
    const p = press.current, box = list.current;
    if (!p || !box || (!drag && Math.abs(e.clientY - p.y) < DRAG_PX)) return;
    const frame = box.getBoundingClientRect();
    if (e.clientY < frame.top + SCROLL_EDGE) box.scrollTop -= SCROLL_BY; else if (e.clientY > frame.bottom - SCROLL_EDGE) box.scrollTop += SCROLL_BY;
    const gap = gapAt(e.clientY);
    if (gap) { shut(); setDrag({ id: p.id, ...gap }); }
  };
  const drop = () => {
    const p = press.current, d = drag;
    press.current = null;
    if (!p || !d) return;
    moved.current = true; setDrag(null);
    const to = dropPlace(rows.length, rows.findIndex((f) => f.id === p.id), d.slot);
    if (to !== null) onMove(p.id, to);
  };

  const foot = 'fx-key fx-key-sm mb-[3px] h-[18px] min-w-0 flex-1 rounded-[5px] border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[10.5px] leading-none text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]';
  return (
    <div className="flex h-full flex-none flex-col gap-1" style={{ width: RAIL_W }} aria-label="Floors">
      <div ref={list} onScroll={shut} className={cn('relative flex min-h-0 flex-1 flex-col gap-[4px] overflow-y-auto overflow-x-hidden px-px pb-[4px] pt-px [scrollbar-width:thin]', drag && 'cursor-grabbing')} role="radiogroup" aria-label="Floor shown">
        {rows.map((f) => {
          const held = drag?.id === f.id, there = away?.floorId === f.id && !f.shown, hint = (lit === f.id || there) && !f.shown, on = f.tickets + f.items, run = f.running > 0;
          const way = there && shown ? (f.n > shown.n ? '↑' : '↓') : null;
          return (
            <button key={f.id} type="button" role="radio" aria-checked={f.shown} aria-label={`Floor ${f.n}, ${f.name}${there ? `, selected ${away!.ticket} is here` : ''}`} aria-describedby={peek === f.id ? peekId : undefined} data-floor={f.id} data-away={there ? way : undefined} data-running={run ? f.running : undefined}
              onClick={() => { if (moved.current) { moved.current = false; return; } if (there) away!.onGo(); else if (!f.shown) onGo(f.id); }} onDoubleClick={() => onEdit(f.id)}
              onPointerEnter={(e) => { if (e.pointerType !== 'touch') aim(f.id, e.currentTarget); }} onPointerLeave={shut}
              onFocus={(e) => { if (!pointerFocus.current) aim(f.id, e.currentTarget); }} onBlur={() => { pointerFocus.current = false; shut(); }}
              onPointerDown={(e) => { pointerFocus.current = true; shut(); if (e.button !== 0) return; press.current = { id: f.id, y: e.clientY }; moved.current = false; e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerMove={onMovePointer} onPointerUp={drop} onPointerCancel={() => { press.current = null; setDrag(null); }}
              className={cn('fx-key fx-key-sm relative flex h-[22px] overflow-hidden min-h-[17px] w-full flex-shrink touch-none select-none items-center gap-[5px] rounded-[5px] border px-[5px] text-left text-[11px] first:mt-auto',
                f.shown ? 'fx-lit font-semibold text-[var(--theme-text-primary)]' : 'bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]',
                !f.shown && !hint && 'border-[var(--theme-border-input)]', hint && 'border-dashed', held && 'opacity-45')}
              style={{ ...({ '--fx-run': f.color, '--lit': f.color, '--key-halo': f.color } as React.CSSProperties), ...(f.shown ? { borderColor: f.color, backgroundColor: `color-mix(in srgb, ${f.color} 22%, var(--theme-bg-base))`, ['--key-edge' as string]: `color-mix(in srgb, ${f.color} 65%, var(--theme-text-primary))` } : hint ? { borderColor: f.color } : {}) }}>
              <span aria-hidden className="fx-floor-run-halo h-[7px] w-[7px] flex-none rounded-[2px]" style={{ background: f.color }} />
              <span aria-hidden className="flex-none font-mono text-[9.5px] font-normal tabular-nums text-[var(--theme-text-muted)]">{f.n}</span>
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
                {way && <span aria-hidden className="flex-none font-mono text-[10px] font-bold leading-none" style={{ color: f.color }}>{way}</span>}
              {run && <span className="flex-none font-mono text-[9.5px] font-normal tabular-nums" style={{ color: f.color }} aria-label={`${f.running} running`}>▸{f.running}</span>}
              {f.needs > 0
                ? <span className={cn('min-w-[14px] flex-none rounded-full px-[4px] tabular-nums text-center font-mono text-[9.5px] font-bold leading-[13px] text-[var(--theme-bg-base)]', f.bad ? 'bg-[var(--theme-danger)]' : 'bg-[var(--theme-warning)]')} aria-label={f.needs >= on ? `${f.needs} need you` : `${f.needs} need you, of ${on} on it`}>{f.needs >= on ? f.needs : `${f.needs}/${on}`}</span>
                : <span className="fx-readout min-w-[14px] flex-none rounded-[3px] bg-[var(--theme-bg-base)] px-[3px] text-center font-mono text-[9.5px] font-normal leading-[13px] tabular-nums text-[var(--theme-text-muted)]" aria-label={`${on} on it`}>{on}</span>}
              {/* the belt at its foot: always there, faded out when nothing runs, so it stops without a jump */}
              <span aria-hidden className="fx-floor-run-bar" />
            </button>
          );
        })}
        {/* where the floor in hand would go */}
        {drag && <span aria-hidden className="pointer-events-none absolute inset-x-0 h-[2px] rounded-full bg-[var(--theme-text-primary)]" style={{ top: drag.top }} />}
      </div>
      {peeked && (
        <FloatingPortal>
          <div ref={refs.setFloating} id={peekId} role="tooltip" style={floatingStyles} className="pointer-events-none z-[9999]">
            <FactoryFloorPeek f={peeked} skin={skin} />
          </div>
        </FloatingPortal>
      )}
      <div className="flex flex-none gap-[3px]">
        <Tooltip placement="top" label="New floor, on top of the others">
          <button type="button" aria-label="New floor" onClick={onNew} className={foot}>+ floor</button>
        </Tooltip>
        <Tooltip placement="top" label="Every floor at once (O)">
          <button type="button" aria-label="Every floor at once" onClick={onStack} className={foot}>stack</button>
        </Tooltip>
      </div>
    </div>
  );
}
