import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { FloatingPortal, usePopover } from '../hooks/usePopover';
import { cn } from '../lib/cn';
import { useFactoryStore } from './factoryStore';
import { since, span } from './format';
import { TicketToken } from './FactoryTicketMeta';
import { refOf } from './items';
import type { FactoryTicket } from './types';

/** How long the pointer rests on a zone before its inventory shows, and how long it may wander off it. */
export const INVENTORY_DELAY_MS = 300;
export const INVENTORY_GRACE_MS = 150;
/** Rows of tickets at most: past it, a last row says how many more there are. */
export const INVENTORY_MAX_ROWS = 10;
/** Past a day in the zone, an age is a warning. */
const OLD_MS = 24 * 60 * 60 * 1000;

/** The tickets a zone holds, the one waiting longest first: the popup's “Inside” list, in the same order. */
export function inventoryOf(tickets: readonly FactoryTicket[], zoneId: string): FactoryTicket[] {
  return tickets.filter((t) => t.machineId === zoneId).sort((a, b) => a.since.localeCompare(b.since));
}

interface CardProps {
  name: string;
  tickets: readonly FactoryTicket[];
  now: string;
  onPick: (ticketId: string) => void;
  onMore: () => void;
}

/** What a zone holds, one row a ticket: its type, its number, its title and how long it has been waiting there. */
export function ZoneInventoryCard({ name, tickets, now, onPick, onMore }: CardProps) {
  if (tickets.length === 0) return null;
  const shown = tickets.slice(0, INVENTORY_MAX_ROWS), more = tickets.length - shown.length;
  return (
    <div className="flex flex-col">
      <div className="truncate px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">
        {name || 'zone'} · {tickets.length}
      </div>
      <ul className="flex flex-col">
        {shown.map((t) => {
          const age = since(t.since, now);
          return (
            <li key={t.ticketId}>
              <button type="button" onClick={() => onPick(t.ticketId)} title={t.info?.title ?? t.ticketId}
                className="flex h-[22px] w-full items-center gap-1.5 rounded px-2 text-left text-xs hover:bg-[var(--theme-bg-overlay)]">
                <TicketToken info={t.info} size={14} className="flex-none" />
                <span className="flex-none font-mono text-[11px] text-[var(--theme-text-muted)]">{refOf(t.info)}</span>
                <span className="min-w-0 flex-1 truncate text-[var(--theme-text-primary)]">{t.info?.title ?? t.ticketId}</span>
                <span data-age className={cn('flex-none font-mono text-[11px]', age > OLD_MS ? 'text-[var(--theme-danger)]' : 'text-[var(--theme-text-secondary)]')}>{span(age)}</span>
              </button>
            </li>
          );
        })}
        {more > 0 && (
          <li>
            <button type="button" onClick={onMore} title="Open the zone"
              className="flex h-[22px] w-full items-center rounded px-2 text-left text-xs text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-overlay)]">
              +{more} more
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Where a zone is on the screen, in the page's own pixels (what the floating card is placed against). */
export type ZoneRect = () => { x: number; y: number; width: number; height: number };

export interface ZoneInventoryHandle {
  /** The pointer is over this zone (null: over no zone). Called as it moves; the card shows after it rests there. */
  hover(zoneId: string | null, rect: ZoneRect | null): void;
  /** Close it now, and forget the zone under the pointer: it shows again only once the pointer has rested anew. */
  close(): void;
  /** Escape: closes the card if it is open, and says whether it did, so that the floor does nothing else with the key. */
  escape(): boolean;
}

interface Props {
  onPick: (ticketId: string) => void;
  onMore: (zoneId: string) => void;
}

/**
 * The inventory of a zone, when the pointer rests on it: a list under it, a row a ticket. The floor calls `hover`
 * as the pointer moves, so only this card re-renders, not the page around it. The pointer may go from the zone onto
 * the card: it stays open on the way, and a row clicked selects its ticket.
 */
export const FactoryZoneInventory = forwardRef<ZoneInventoryHandle, Props>(function FactoryZoneInventory({ onPick, onMore }, ref) {
  const [openId, setOpenId] = useState<string | null>(null);
  const hovered = useRef<string | null>(null), onCard = useRef(false), shownId = useRef<string | null>(null);
  const openTimer = useRef(0), closeTimer = useRef(0);

  const shut = useCallback(() => {
    window.clearTimeout(openTimer.current); window.clearTimeout(closeTimer.current); openTimer.current = 0; closeTimer.current = 0;
    onCard.current = false; shownId.current = null; setOpenId(null);
  }, []);
  /* the card goes a moment after the pointer left both the zone and the card, so that it can travel from one to the other */
  const leaveSoon = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => { closeTimer.current = 0; if (!onCard.current && hovered.current !== shownId.current) shut(); }, INVENTORY_GRACE_MS);
  }, [shut]);

  const { refs, floatingStyles, context, getFloatingProps } = usePopover({
    /* no dismiss of its own: a press on the floor closes it, leaving it closes it, and Escape is the floor's to give (escape()) */
    placement: 'bottom-start', gap: 6, role: 'dialog', open: openId !== null, enableClick: false, enableDismiss: false,
    onOpenChange: (next) => { if (!next) { hovered.current = null; shut(); } },
  });

  useImperativeHandle(ref, () => ({
    hover: (zoneId, rect) => {
      if (zoneId === hovered.current) { if (zoneId && zoneId === shownId.current) window.clearTimeout(closeTimer.current); return; }
      hovered.current = zoneId;
      window.clearTimeout(openTimer.current); openTimer.current = 0;
      /* back on the zone whose card is open: it stays */
      if (zoneId && zoneId === shownId.current) { window.clearTimeout(closeTimer.current); return; }
      /* another zone: the card of the first one goes at once, the second one's shows once the pointer rests on it */
      if (shownId.current && zoneId) shut();
      else if (shownId.current) leaveSoon();
      if (!zoneId || !rect) return;
      openTimer.current = window.setTimeout(() => {
        openTimer.current = 0;
        if (hovered.current !== zoneId) return;
        const s = useFactoryStore.getState();
        if (!s.snapshot?.tickets.some((t) => t.machineId === zoneId)) return;
        refs.setPositionReference({ getBoundingClientRect: () => { const r = rect(); return { ...r, top: r.y, left: r.x, right: r.x + r.width, bottom: r.y + r.height }; } });
        shownId.current = zoneId; setOpenId(zoneId);
      }, INVENTORY_DELAY_MS);
    },
    close: () => { hovered.current = null; shut(); },
    escape: () => { if (!shownId.current) return false; hovered.current = null; shut(); return true; },
  }), [refs, shut, leaveSoon]);

  useEffect(() => () => { window.clearTimeout(openTimer.current); window.clearTimeout(closeTimer.current); }, []);

  const name = useFactoryStore((s) => { const m = openId ? s.layout?.machines.find((q) => q.id === openId) : null; return m?.name ?? ''; });
  const snapTickets = useFactoryStore((s) => s.snapshot?.tickets);
  const now = useFactoryStore((s) => s.snapshot?.serverTime ?? '');
  const tickets = useMemo(() => (openId && snapTickets ? inventoryOf(snapTickets, openId) : []), [openId, snapTickets]);

  /* a zone emptied while its card is open: the card goes */
  useEffect(() => { if (openId && tickets.length === 0) shut(); }, [openId, tickets.length, shut]);

  if (!openId || tickets.length === 0) return null;
  const done = (then: () => void) => { hovered.current = null; shut(); then(); };
  return (
    <FloatingPortal>
      <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} aria-label={`What ${name || 'the zone'} holds`}
        onPointerEnter={() => { onCard.current = true; window.clearTimeout(closeTimer.current); }}
        onPointerLeave={() => { onCard.current = false; leaveSoon(); }}
        className="z-30 w-[320px] rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] p-1 shadow-xl">
        {context.open && <ZoneInventoryCard name={name} tickets={tickets} now={now} onPick={(id) => done(() => onPick(id))} onMore={() => { const id = openId; done(() => onMore(id)); }} />}
      </div>
    </FloatingPortal>
  );
});
