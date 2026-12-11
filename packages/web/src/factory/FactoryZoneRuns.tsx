import { useEffect, useMemo, useState } from 'react';
import { MarkdownRenderer } from '../components/scratchpad/MarkdownRenderer';
import { useTicketStore } from '../stores/ticketStore';
import { cn } from '../lib/cn';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { EmptyState, SectionHead, Skeleton } from './FactoryConsolePopup';
import { localZone } from './timeRules';
import type { ZoneRun, ZoneSpec } from './types';

const REFRESH_MS = 4000;
const noop = () => undefined;

const HOW: Record<ZoneRun['trigger'], string> = { manual: 'formed by hand', size: 'formed by its threshold', schedule: 'formed by a slot', release: 'let out' };
const STATE: Record<ZoneRun['status'], { word: string; tone: string }> = {
  done: { word: 'done', tone: 'var(--theme-success)' },
  running: { word: 'running', tone: 'var(--theme-accent)' },
  open: { word: 'waiting to run', tone: 'var(--theme-warning)' },
  failed: { word: 'failed, waits for you', tone: 'var(--theme-danger)' },
};

const whenIn = (iso: string, tz: string) => {
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)); } catch { return iso; }
};

/**
 * What a zone did on its way out, the latest first: each lot (how it formed, its tickets) and each ticket it let out
 * on its own with its agent, with what the agent answered. A lot's answer is read here once: each of its tickets only
 * has a note pointing to it.
 */
export function FactoryZoneRuns({ m, onOpenTicket }: { m: ZoneSpec; onOpenTicket?: (ticketId: string) => void }) {
  const [runs, setRuns] = useState<ZoneRun[] | null>(null);
  const snapshot = useFactoryStore((s) => s.snapshot), known = useTicketStore((s) => s.tickets);
  const tz = m.timezone || localZone();
  useEffect(() => {
    let live = true;
    const load = () => { factoryApi.zoneRuns(m.id).then((r) => { if (live) setRuns(r); }).catch(() => { if (live) setRuns((cur) => cur ?? []); }); };
    setRuns(null); load();
    const id = window.setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => { live = false; window.clearInterval(id); };
  }, [m.id]);
  /* a ticket's number and title: as the server read them with the run, else from the floor or the board */
  const tickets = useMemo(() => {
    const out = new Map<string, { n: number; title: string }>();
    for (const t of known) out.set(t.id, { n: t.displayId, title: t.title });
    for (const t of snapshot?.tickets ?? []) if (t.info) out.set(t.ticketId, { n: t.info.displayId, title: t.info.title });
    for (const r of runs ?? []) for (const t of r.tickets ?? []) out.set(t.id, { n: t.displayId, title: t.title });
    return out;
  }, [known, snapshot, runs]);
  const number = (id: string) => { const t = tickets.get(id); return t ? `#${t.n}` : id.slice(0, 8); };
  const ticketRef = (id: string) => {
    const t = tickets.get(id), label = number(id);
    return onOpenTicket && t
      ? <button key={id} type="button" title={t.title} onClick={() => onOpenTicket(id)} className="hover:text-[var(--theme-accent)] hover:underline">{label}</button>
      : <span key={id} title={t?.title}>{label}</span>;
  };

  return (
    <section className="flex flex-col gap-2.5">
      <SectionHead icon="list">Its runs</SectionHead>
      {runs === null ? (
        <div className="flex flex-col gap-2">{[0, 1].map((i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : !runs.length ? (
        <EmptyState icon="agent" title="No run yet" sub={m.onRelease ? 'What its agent answers on what leaves this zone is kept here.' : 'This zone runs no agent on what leaves it: its lots leave as they are.'} />
      ) : runs.map((r) => {
        const state = STATE[r.status], one = r.trigger === 'release', n = r.ticketIds.length;
        return (
          <article key={r.id} aria-label={one ? `Ticket ${number(r.ticketIds[0]!)}` : `Lot of ${n}`} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-base)] p-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: state.tone }} />
              <b className="text-[var(--theme-text-primary)]">{one ? `Ticket ${number(r.ticketIds[0]!)}` : `Lot of ${n} ticket${n > 1 ? 's' : ''}`}</b>
              <span className="text-[var(--theme-text-muted)]">{HOW[r.trigger]} {whenIn(r.createdAt, tz)} · {state.word}{r.attempts > 1 ? ` · run ${r.attempts} of 3` : ''}</span>
            </div>
            {!one && <div aria-label="Its tickets" className="flex flex-wrap gap-x-1.5 font-mono text-[11px] text-[var(--theme-text-secondary)]">{r.ticketIds.map((id, i) => <span key={id} className="flex gap-x-1.5">{i > 0 && <span aria-hidden>·</span>}{ticketRef(id)}</span>)}</div>}
            {r.error && <div className="text-[var(--theme-danger)]">{r.error}</div>}
            {r.reply ? (
              <div className={cn('min-w-0 overflow-hidden border-t border-[var(--theme-border)] pt-1.5 text-[12.5px] text-[var(--theme-text-primary)] [&_pre]:max-w-full')}><MarkdownRenderer content={r.reply} onToggleCheckbox={noop} /></div>
            ) : r.status === 'done' && <div className="text-[var(--theme-text-muted)]">Left without an answer{m.onRelease ? '' : ': no agent ran'}.</div>}
          </article>
        );
      })}
    </section>
  );
}
