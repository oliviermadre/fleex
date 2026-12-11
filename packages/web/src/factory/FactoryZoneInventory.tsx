import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePopover } from '../hooks/usePopover';
import { cn } from '../lib/cn';
import { tintClasses } from '../lib/tints';
import { useUnreadStore } from '../stores/unreadStore';
import { PriorityIndicator, PRIORITY_LABELS } from '../components/tickets/PriorityIndicator';
import { ComplexityBadge, complexityDescription } from '../components/tickets/ComplexityBadge';
import { DueDateBadge } from '../components/tickets/DueDateBadge';
import { useFactoryStore } from './factoryStore';
import { since, span } from './format';
import { complexityOf, priorityOf, Star, TicketToken } from './FactoryTicketMeta';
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

/** A count with its icon (messages, deliverables), as the board's cards show it; nothing when there are none. */
function Count({ n, label, children }: { n: number; label: string; children: ReactNode }) {
  if (n <= 0) return null;
  return <span data-mark={label} title={`${n} ${label}`} className="inline-flex flex-none items-center gap-0.5 font-mono text-[10px] text-[var(--theme-text-muted)]">{children}{n}</span>;
}

/**
 * A ticket's marks, after its title: priority, complexity, favourite, blocked, due date, and how many messages and
 * deliverables it has. Only those it carries, so that a plain ticket's row stays short.
 */
function Marks({ t }: { t: FactoryTicket }) {
  const info = t.info, unread = useUnreadStore((s) => s.unreadByTicket[t.ticketId]);
  if (!info) return null;
  const priority = priorityOf(info), complexity = complexityOf(info);
  return (
    <span className="inline-flex flex-none items-center gap-1.5">
      {priority !== 'none' && <span data-mark="priority" title={`Priority: ${PRIORITY_LABELS[priority]}`} className="inline-flex"><PriorityIndicator priority={priority} /></span>}
      {complexity !== null && <span data-mark="complexity" title={`Complexity: ${complexityDescription(complexity)}`} className="inline-flex"><ComplexityBadge complexity={complexity} /></span>}
      {info.favorite && <span data-mark="favorite" title="Favourite" className="inline-flex"><Star on size={11} /></span>}
      {info.blocked && (
        <span data-mark="blocked" title="Blocked" className={cn('inline-flex', tintClasses('red').solidText)}>
          <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><rect x="3" y="7" width="10" height="8" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>
        </span>
      )}
      {info.dueDate && <span data-mark="due" className="inline-flex"><DueDateBadge dueDate={info.dueDate} status={info.status} size="sm" /></span>}
      <Count n={unread?.totalComments ?? 0} label="messages">
        <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M2 3.5A1.5 1.5 0 013.5 2h9A1.5 1.5 0 0114 3.5v7a1.5 1.5 0 01-1.5 1.5H5l-3 2.5V3.5z" /></svg>
      </Count>
      <Count n={unread?.totalDeliverables ?? 0} label="deliverables">
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="3" y="1.5" width="10" height="13" rx="1.5" /><path d="M5.5 5h5M5.5 8h5M5.5 11h3" /></svg>
      </Count>
    </span>
  );
}

/** What a zone holds, one row a ticket: its type, its number, its title, its marks and how long it has been waiting there. */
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
                className="flex h-6 w-full items-center gap-1.5 rounded px-2 text-left text-xs hover:bg-[var(--theme-bg-overlay)]">
                {/* the favourite has its own star among the marks: none on so small a token */}
                <TicketToken info={t.info ? { ...t.info, favorite: false } : null} size={14} className="flex-none" />
                <span className="flex-none font-mono text-[11px] text-[var(--theme-text-muted)]">{refOf(t.info)}</span>
                <span className="min-w-0 flex-1 truncate text-[var(--theme-text-primary)]">{t.info?.title ?? t.ticketId}</span>
                <Marks t={t} />
                <span data-age className={cn('flex-none font-mono text-[11px]', age > OLD_MS ? 'text-[var(--theme-danger)]' : 'text-[var(--theme-text-secondary)]')}>{span(age)}</span>
              </button>
            </li>
          );
        })}
        {more > 0 && (
          <li>
            <button type="button" onClick={onMore} title="Open the zone"
              className="flex h-6 w-full items-center rounded px-2 text-left text-xs text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-overlay)]">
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

  /* the messages and deliverables counts come from the same store as the board's cards: only those not loaded yet are asked for */
  const ids = tickets.slice(0, INVENTORY_MAX_ROWS).map((t) => t.ticketId).join(',');
  useEffect(() => { if (ids) void useUnreadStore.getState().loadUnreadCounts(ids.split(',')); }, [ids]);

  /* a zone emptied while its card is open: the card goes */
  useEffect(() => { if (openId && tickets.length === 0) shut(); }, [openId, tickets.length, shut]);

  if (!openId || tickets.length === 0) return null;
  const done = (then: () => void) => { hovered.current = null; shut(); then(); };
  /* in the floor, not in a portal: over the peek (z-[9]) and the console's overlays on the floor (groups, Filters tab, strip: z-10, later in the
     page), under the ticket's tooltip (z-[12]) when the pointer is over a token of the zone */
  return (
    <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} aria-label={`What ${name || 'the zone'} holds`}
      onPointerEnter={() => { onCard.current = true; window.clearTimeout(closeTimer.current); }}
      onPointerLeave={() => { onCard.current = false; leaveSoon(); }}
      className="z-[11] w-[400px] rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] p-1 shadow-xl">
      {context.open && <ZoneInventoryCard name={name} tickets={tickets} now={now} onPick={(id) => done(() => onPick(id))} onMore={() => { const id = openId; done(() => onMore(id)); }} />}
    </div>
  );
});
