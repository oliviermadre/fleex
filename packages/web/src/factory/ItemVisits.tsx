import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TicketDeliverable } from '@fleex/shared';
import { MarkdownRenderer } from '../components/scratchpad/MarkdownRenderer';
import { useUIStore } from '../stores/uiStore';
import * as api from '../services/api';
import { factoryApi } from './factoryApi';
import type { FactoryRun } from './types';
import { cn } from '../lib/cn';
import { fullDate } from './format';
import { shippedWhen } from './FactoryExitLog';
import { DeliveredCard } from './FactoryItemContent';

const noop = () => {};
/** How often the visits are read again while they are shown. */
const REFRESH_MS = 4000;
const STATUS_WORD: Record<FactoryRun['status'], string> = { running: 'working on it', completed: 'done', failed: 'failed', needs_review: 'waits for you', question: 'asked a question', interrupted: 'interrupted' };

/** An item's visits to stations, read while shown (`GET /api/factory/items/:id/runs`). */
export function useItemVisits(itemId: string): FactoryRun[] | null {
  const [runs, setRuns] = useState<FactoryRun[] | null>(null);
  const load = useCallback(async () => { try { setRuns(await factoryApi.itemRuns(itemId)); } catch { /* next time */ } }, [itemId]);
  useEffect(() => { setRuns(null); void load(); const id = window.setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS); return () => window.clearInterval(id); }, [load]);
  return runs;
}

/** What an item's stations delivered, the latest first: each visit that produced a deliverable, and the deliverable once read. */
export interface ItemDeliverable { run: FactoryRun; deliverable: TicketDeliverable | null }
const read = new Map<string, Promise<TicketDeliverable | null>>();
export function useItemDeliverables(runs: FactoryRun[] | null): ItemDeliverable[] {
  const made = useMemo(() => (runs ?? []).filter((r) => r.deliverableId).sort((a, b) => (b.finishedAt ?? b.startedAt).localeCompare(a.finishedAt ?? a.startedAt)), [runs]);
  const [seen, setSeen] = useState<Record<string, TicketDeliverable | null>>({});
  useEffect(() => {
    let live = true;
    for (const r of made) {
      const id = r.deliverableId!;
      if (id in seen) continue;
      if (!read.has(id)) read.set(id, api.fetchDeliverable(id).catch(() => null));
      void read.get(id)!.then((d) => { if (live) setSeen((cur) => (id in cur ? cur : { ...cur, [id]: d })); });
    }
    return () => { live = false; };
  }, [made, seen]);
  return made.map((run) => ({ run, deliverable: seen[run.deliverableId!] ?? null }));
}

/** Open a deliverable over the page, as everywhere in Fleex. */
export function useOpenDeliverable(): (d: ItemDeliverable) => void {
  const openDeliverable = useUIStore((s) => s.openDeliverableOverlay);
  return useCallback((d: ItemDeliverable) => {
    if (d.deliverable) { openDeliverable(d.deliverable); return; }
    void api.fetchDeliverable(d.run.deliverableId!).then(openDeliverable).catch(() => { /* the API helper raised a toast */ });
  }, [openDeliverable]);
}

/** When a station left an item (or took it, while it still works on it), short, with the full date on hover. */
export function VisitWhen({ run }: { run: FactoryRun }) {
  const at = run.finishedAt ?? run.startedAt;
  return <time dateTime={at} title={fullDate(at)} className="tabular-nums">{shippedWhen(at)}</time>;
}

/**
 * What the stations an item went through answered: an item has no thread, so its visits stand for one, the oldest
 * first. Each: the station, when, how it left the item, the agent's reply, and the deliverable it produced. Shown on
 * the item's card (`clamp`: four lines a reply) and in its popup, where each deliverable is a card under its visit.
 */
export function ItemVisits({ runs, empty, links = true, clamp = false, delivered }: {
  runs: FactoryRun[] | null; empty?: string;
  /** Each deliverable's link, where they are not shown on their own. */ links?: boolean;
  /** Four lines of each reply at most: the whole of it is in the item's popup. */ clamp?: boolean;
  /** Each deliverable as a card, under the visit that produced it. */ delivered?: ItemDeliverable[];
}) {
  const openDeliverable = useUIStore((s) => s.openDeliverableOverlay);
  const said = (runs ?? []).filter((r) => r.reply || r.deliverableId || r.status !== 'running').sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const open = async (id: string) => { try { openDeliverable(await api.fetchDeliverable(id)); } catch { /* the API helper raised a toast */ } };
  if (!said.length) return empty ? <p className="text-xs text-[var(--theme-text-muted)]">{empty}</p> : null;
  return (
    <>
      {said.map((r) => {
        const card = delivered?.find((d) => d.run.id === r.id);
        return (
          <div key={r.id} className="flex min-w-0 flex-col gap-2">
            <article aria-label={`${r.machineName} said`} className="min-w-0 rounded-lg border border-[var(--theme-border)] px-2.5 py-1.5 text-[12.5px]">
              <div className="mb-0.5 flex flex-wrap items-center gap-x-1.5 text-[10.5px] text-[var(--theme-text-muted)]">
                <b className="text-[var(--theme-text-secondary)]">{r.machineName}</b>
                <span>· <VisitWhen run={r} /></span>
                <span>· {r.outcome ? `left as "${r.outcome}"` : STATUS_WORD[r.status]}</span>
              </div>
              {/* a code block scrolls in the card, never widens it */}
              {r.reply && <div className={cn('min-w-0 overflow-hidden text-[var(--theme-text-primary)] [&_pre]:max-w-full', clamp && 'line-clamp-4')}><MarkdownRenderer content={r.reply} onToggleCheckbox={noop} /></div>}
              {r.error && !r.reply && <div className="text-[11px] text-[var(--theme-danger)]">{r.error}</div>}
              {links && r.deliverableId && <button type="button" onClick={() => void open(r.deliverableId!)} className="mt-1 text-[11px] text-[var(--theme-accent)] hover:underline">Open what it delivered</button>}
            </article>
            {card && <DeliveredCard d={card} />}
          </div>
        );
      })}
    </>
  );
}
