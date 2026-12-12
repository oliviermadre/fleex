import { useLayoutEffect, useMemo, useRef } from 'react';
import { ticketAnywhere } from './floors';
import { htmlToText, looksLikeHtml } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { cn } from '../lib/cn';
import { useFactoryStore } from './factoryStore';
import { TicketToken } from './FactoryTicketMeta';
import { peekDock } from './peekDock';
import { SOURCE_LABEL } from './items';
import { ItemContent } from './FactoryItemContent';
import { SOURCE_FIELDS } from './itemSources';
import { fullDate, span } from './format';
import { shippedWhen } from './FactoryExitLog';
import { SET_ASIDE } from './types';
import { ItemVisits, useItemDeliverables, useItemVisits } from './ItemVisits';
import { ItemActions, useItemActions } from './ItemActions';
import { SourceOpenIcon } from './icons';
import { ExternalLinkIcon } from '../components/sidebar/icons';

/** An icon button in the peek's corner, as a ticket's peek has its Open. */
const CORNER = 'fx-key fx-key-sm flex h-6 w-6 items-center justify-center rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]';

/** What the card leaves to the item's popup: a mail's labels, whether it has an attachment. */
const POPUP_ONLY = new Set(['labels', 'attachment']);

/**
 * An item at the first click, docked on the right of the floor as a ticket's thread is, and opened at its top: where it
 * came from, who it is from and when, where it stands, how many messages, who else it went to, the few lines it came
 * with, and what is done with it from here. An item has no thread: what the
 * stations it went through answered is listed here instead (its visits, `GET /api/factory/items/:id/runs`), with the
 * deliverable each produced, as a card under it. When a station waits on it (a question, a failed run, a gate), its actions are here too.
 */
export function FactoryItemPeek({ itemId, onOpen, hudHidden = false }: { itemId: string; onOpen: () => void; onClose: () => void; hudHidden?: boolean }) {
  const store = useFactoryStore();
  /* on the floor shown, or selected from Needs you on another floor: its own floor's machines say where it is */
  const found = ticketAnywhere(store.snapshot, store.floorStates, itemId), t = found?.ticket ?? null;
  const machines = found?.here ? store.layout?.machines : found?.state.floor.layout.machines;
  const machine = t?.machineId ? machines?.find((m) => m.id === t.machineId) ?? null : null;
  const runs = useItemVisits(itemId), delivered = useItemDeliverables(runs), decide = useItemActions(itemId);

  /* its first lines as text: an item kept before mails had their text apart came with HTML there */
  const excerpt = t?.item?.excerpt ?? '';
  const lines = useMemo(() => (looksLikeHtml(excerpt) ? htmlToText(excerpt) : excerpt), [excerpt]);

  /*
   * It opens on its end: the latest a station said is what one came for, and the mail's own first lines are above it.
   * It stays there as its visits are read and come in, until one scrolls up to read; a new item starts at its end again.
   */
  const body = useRef<HTMLDivElement>(null), atEnd = useRef(true);
  useLayoutEffect(() => { atEnd.current = true; }, [itemId]);
  useLayoutEffect(() => { const el = body.current; if (el && atEnd.current) el.scrollTop = el.scrollHeight; });
  /* what is read after it opened (the mail whole, its visits) makes it taller: still at its end */
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (atEnd.current) el.scrollTop = el.scrollHeight; });
    for (const c of el.children) ro.observe(c);
    return () => ro.disconnect();
  });

  if (!t?.item) return null;
  const item = t.item, source = SOURCE_LABEL[item.source], now = found?.state.serverTime ?? new Date().toISOString();
  const quietFor = Math.max(0, Date.parse(now) - Date.parse(item.lastActivityAt));
  const inIntake = machine?.kind === 'intake';
  const where = machine ? machine.name || (inIntake ? `${source} intake` : machine.kind) : 'On the floor';
  const station = machine?.kind === 'station' ? machine : null;
  const aside = !!station && SET_ASIDE.includes(t.phase);
  const shownFields = Object.entries(item.fields ?? {}).filter(([k]) => !POPUP_ONLY.has(k));
  const said = (runs ?? []).filter((r) => r.reply || r.deliverableId || r.status !== 'running');

  return (
    <div role="dialog" aria-label={`Item from ${source}`} style={peekDock(hudHidden)}
      className="fx-peek fx-panel absolute z-[9] flex flex-col rounded-xl border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)]">
      <div className="fx-panel-head flex flex-none items-center gap-2.5 rounded-t-xl px-2.5 py-2">
        <TicketToken info={t.info} size={26} />
        <div className="min-w-0 flex-1">
          <b className="block truncate text-[13px] text-[var(--theme-text-primary)]">{t.info?.title ?? 'Item'}</b>
          {/* Only the sender is cut: the date always stays readable, however long « Name <email> » is. */}
          <span className="flex min-w-0 text-[11px] text-[var(--theme-text-muted)]">
            <span className="truncate" title={item.author ?? undefined}>{source}{item.author ? ` · ${item.author}` : ''}</span>
            <span className="shrink-0 whitespace-pre"> · </span>
            <time className="shrink-0 whitespace-nowrap" dateTime={item.lastActivityAt} title={fullDate(item.lastActivityAt)}>{shippedWhen(item.lastActivityAt, new Date(now))}</time>
          </span>
        </div>
        {/* where it opens, in its corner as a ticket's peek has it: the item whole, and its source */}
        <div role="group" aria-label="Open" className="flex flex-none items-center gap-0.5 self-start">
          {item.url && <button type="button" onClick={() => window.open(item.url!, '_blank', 'noopener')} aria-label={`Open in ${source}`} title={`Open it in ${source}`} className={CORNER}><SourceOpenIcon source={item.source} /></button>}
          <button type="button" onClick={onOpen} aria-label="Open the item" title="The item: what the Factory keeps of it, its tags, its source's fields (also Enter)" className={CORNER}><ExternalLinkIcon size={14} /></button>
        </div>
      </div>
      <div ref={body} onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5 text-[12.5px]">
        <div className="text-[11px] text-[var(--theme-text-muted)]">
          {where} · {item.messages} message{item.messages === 1 ? '' : 's'} · last one {span(quietFor)} ago
          {inIntake && !t.released && ' · waits here while the conversation moves'}
        </div>
        {shownFields.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--theme-text-secondary)]">
            {shownFields.map(([k, v]) => (
              <span key={k}><span className="text-[var(--theme-text-muted)]">{SOURCE_FIELDS[item.source].find((f) => f.key === k)?.label ?? k}</span> {Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v}</span>
            ))}
          </div>
        )}
        {/* what it says, whole: its text, and for a mail its HTML as sent, as in its popup */}
        <ItemContent compact itemId={itemId} excerpt={lines} version={item.lastActivityAt} />
        {said.length > 0 && <div className="mt-1 border-t border-[var(--theme-border)] pt-2 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">What stations said</div>}
        {/* what it delivered, as a card under the visit that made it: in its place in the thread, as in its popup */}
        <ItemVisits runs={runs} links={false} clamp delivered={delivered} />
        {t.note && <p className={cn('text-[11px]', aside ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{t.note}</p>}
      </div>
      {/* what is decided on it from here, and nothing else: it is archived from the console (G) */}
      {decide.any && (
        <div className="flex flex-none flex-wrap items-center gap-1.5 border-t border-[var(--theme-border)] p-2">
          <ItemActions itemId={itemId} />
        </div>
      )}
    </div>
  );
}
