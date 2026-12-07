import { useMemo } from 'react';
import { htmlToText, looksLikeHtml } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { cn } from '../lib/cn';
import { useFactoryStore } from './factoryStore';
import { TicketToken } from './FactoryTicketMeta';
import { peekDock } from './peekDock';
import { SOURCE_LABEL } from './items';
import { SOURCE_FIELDS } from './itemSources';
import { fullDate, span } from './format';
import { shippedWhen } from './FactoryExitLog';
import { SET_ASIDE } from './types';
import { ItemVisits, useItemDeliverables, useItemVisits, useOpenDeliverable } from './ItemVisits';

/** What the card leaves to the item's popup: a mail's labels, whether it has an attachment. */
const POPUP_ONLY = new Set(['labels', 'attachment']);

/**
 * An item at the first click, docked on the right of the floor as a ticket's thread is, and opened at its top: where it
 * came from, who it is from and when, where it stands, how many messages, who else it went to, the few lines it came
 * with, and what is done with it from here. An item has no thread: what the
 * stations it went through answered is listed here instead (its visits, `GET /api/factory/items/:id/runs`), with the
 * deliverable each produced. When a station waits on it (a question, a failed run, a gate), its actions are here too.
 */
export function FactoryItemPeek({ itemId, onOpen, onClose, hudHidden = false }: { itemId: string; onOpen: () => void; onClose: () => void; hudHidden?: boolean }) {
  const store = useFactoryStore();
  const t = store.snapshot?.tickets.find((x) => x.ticketId === itemId) ?? null;
  const machine = t?.machineId ? store.layout?.machines.find((m) => m.id === t.machineId) ?? null : null;
  const runs = useItemVisits(itemId), delivered = useItemDeliverables(runs), openDeliverable = useOpenDeliverable();

  /* its first lines as text: an item kept before mails had their text apart came with HTML there */
  const excerpt = t?.item?.excerpt ?? '';
  const lines = useMemo(() => (looksLikeHtml(excerpt) ? htmlToText(excerpt) : excerpt), [excerpt]);

  if (!t?.item) return null;
  const item = t.item, source = SOURCE_LABEL[item.source], now = store.snapshot?.serverTime ?? new Date().toISOString();
  const quietFor = Math.max(0, Date.parse(now) - Date.parse(item.lastActivityAt));
  const inIntake = machine?.kind === 'intake';
  const where = machine ? machine.name || (inIntake ? `${source} intake` : machine.kind) : 'On the floor';
  const station = machine?.kind === 'station' ? machine : null;
  const aside = !!station && SET_ASIDE.includes(t.phase), gate = !!station && t.phase === 'review';
  const shownFields = Object.entries(item.fields ?? {}).filter(([k]) => !POPUP_ONLY.has(k));
  const said = (runs ?? []).filter((r) => r.reply || r.deliverableId || r.status !== 'running');

  return (
    <div role="dialog" aria-label={`Item from ${source}`} style={peekDock(hudHidden)}
      className="absolute z-[9] flex flex-col rounded-xl border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] shadow-2xl">
      <div className="flex flex-none items-center gap-2.5 border-b border-[var(--theme-border)] px-2.5 py-2">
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
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5 text-[12.5px]">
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
        {lines
          ? <p className="line-clamp-[14] whitespace-pre-wrap break-words text-[var(--theme-text-primary)]">{lines}</p>
          : <p className="text-[var(--theme-text-muted)]">Nothing more came with it: open it where it lives.</p>}
        {said.length > 0 && <div className="mt-1 border-t border-[var(--theme-border)] pt-2 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--theme-text-muted)]">What stations said</div>}
        <ItemVisits runs={runs} links={false} clamp />
        {t.note && <p className={cn('text-[11px]', aside ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{t.note}</p>}
      </div>
      <div className="flex flex-none flex-wrap items-center gap-1.5 border-t border-[var(--theme-border)] p-2">
        {gate && station.outcomes.map((o, i) => <Button key={o} size="sm" variant={i ? 'secondary' : 'primary'} onClick={() => void store.resolve(itemId, o)}>{o}</Button>)}
        {aside && <Button size="sm" variant="primary" onClick={() => void store.putBack(itemId)} title="The station runs on it again, told what it said before">Run again</Button>}
        {aside && station.outcomes.map((o) => <Button key={o} size="sm" onClick={() => void store.putBack(itemId, o)} title={`Send it on as "${o}"`}>{o}</Button>)}
        {/* what it delivered, first: the latest deliverable (picked on docs/factory/item-content.html, card: A) */}
        {delivered[0] && <Button size="sm" variant="primary" className="max-w-full" onClick={() => openDeliverable(delivered[0]!)} title={delivered.length > 1 ? `The latest of ${delivered.length} deliverables; the others are in the item (Open)` : 'Open what a station delivered on it'}>
          <span className="truncate">Open delivered: {delivered[0].deliverable?.title ?? 'deliverable'}</span>
        </Button>}
        <Button size="sm" variant={aside || gate || delivered.length ? 'secondary' : 'primary'} onClick={onOpen} title="The item: what the Factory keeps of it, its tags, its source's fields (also Enter)">Open</Button>
        {item.url && <Button size="sm" variant="secondary" onClick={() => window.open(item.url!, '_blank', 'noopener')}>Open in {source}</Button>}
        {t.phase === 'zone' && !t.released && <Button size="sm" onClick={() => void store.release(itemId)} title="Let an arm take it out now, without waiting for the conversation to be quiet">Release</Button>}
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => { void store.archiveItem(itemId); onClose(); }} title="Junk, or done with: it leaves the floor. A new message brings it back">Archive</Button>
      </div>
    </div>
  );
}
