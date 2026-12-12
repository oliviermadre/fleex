import { useEffect, useMemo, useState } from 'react';
import { PRIORITY_ORDER_DESC, PriorityIndicator, PRIORITY_LABELS } from '../components/tickets/PriorityIndicator';
import { TICKET_TYPE_LABELS, TICKET_TYPES, type TicketPriority, type TicketType } from '@fleex/shared';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { MultiSelect } from '../components/ui/MultiSelect';
import { TicketTypeIconSvg } from '../components/tickets/TicketTypeIconSvg';
import { useTicketStore } from '../stores/ticketStore';
import { cn } from '../lib/cn';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { FloorScopeSelect, PeriodSelect, periodLabel, useStatsScope } from './FactoryStatsBits';
import { priorityOf, TicketToken, typeLabel, typeOf } from './FactoryTicketMeta';
import { span } from './format';
import { ITEM_SOURCES, refOf, SOURCE_LABEL, sourceType } from './items';
import type { ExitLog, FactoryTicketInfo } from './types';
import { KindChoice, showsKind, useKinds } from './KindChoice';
import { CloseButton, FactoryConsolePopup, legible, Plate, type Counter } from './FactoryConsolePopup';
import { FIcon } from './icons';

/* a filter's field: all of one height */
const FIELD = 'h-7 !px-2 !py-0 !text-xs';

/** What a line is now: a ticket still done or cancelled (as its exit set it), set back to work since it left, archived, deleted since; an item (archived). */
export type ExitNow = 'done' | 'cancelled' | 'reopened' | 'archived' | 'deleted';
const NOW_LABEL: Record<ExitNow, string> = { done: 'Done', cancelled: 'Cancelled', reopened: 'Reopened since', archived: 'Archived', deleted: 'Deleted since' };

/** One line of the list: a ticket an exit shipped, or an item archived there. */
export interface ExitRow {
  key: string; machineId: string; ticketId: string | null; url: string | null; info: FactoryTicketInfo; source: string | null;
  lead: number; shippedAt: string;
  /** How a ticket left (shipped: set to done; cancelled), null for an item. */
  outcome: 'shipped' | 'cancelled' | null;
  /** What it is now, in words (`reopened · doing`), and as a filter knows it. */
  now: string; state: ExitNow; reopened: boolean;
}

/** The tickets and the items of a log in one list, the latest out first. */
export function exitRows(log: ExitLog): ExitRow[] {
  const lead = (a: string, b: string) => Math.max(0, Date.parse(b) - Date.parse(a));
  const tickets: ExitRow[] = log.tickets.map((t) => {
    /* reopened: no longer what its exit set it to */
    const outcome = t.outcome === 'cancelled' ? 'cancelled' : 'shipped', expected = outcome === 'cancelled' ? 'cancelled' : 'done';
    const reopened = !!t.status && t.status !== expected && !t.archived;
    const state: ExitNow = t.displayId === null ? 'deleted' : t.archived ? 'archived' : reopened ? 'reopened' : expected;
    return {
      key: `t:${t.ticketId}:${t.shippedAt}`, machineId: t.machineId, ticketId: t.displayId === null ? null : t.ticketId, url: null, source: null, lead: lead(t.handedAt, t.shippedAt), shippedAt: t.shippedAt, outcome,
      info: { id: t.ticketId, displayId: t.displayId ?? 0, title: t.title, type: t.type, priority: t.priority, status: (t.status ?? expected) as FactoryTicketInfo['status'], tags: t.tags, boardId: t.boardId ?? '', complexity: null, favorite: false, blocked: false },
      now: state === 'deleted' ? 'deleted since' : state === 'archived' ? 'archived' : reopened ? `reopened · ${t.status}` : t.status ?? expected, state, reopened,
    };
  });
  const items: ExitRow[] = log.items.map((i) => ({
    key: `i:${i.itemId}:${i.shippedAt}`, machineId: i.machineId, ticketId: null, url: i.url, source: SOURCE_LABEL[i.source] ?? i.source, lead: lead(i.handedAt, i.shippedAt), shippedAt: i.shippedAt, outcome: null,
    info: { id: i.itemId, displayId: 0, title: i.title, type: sourceType(i.source), priority: '', status: 'done', tags: i.tags, boardId: '', complexity: null, favorite: false, blocked: false },
    now: 'archived', state: 'archived', reopened: false,
  }));
  return [...tickets, ...items].sort((a, b) => b.shippedAt.localeCompare(a.shippedAt));
}

/** What the list is narrowed to: none of a criterion means all of it. */
export interface ExitFilter { q: string; exits: string[]; boards: string[]; types: string[]; priorities: string[]; states: ExitNow[] }
export const NO_EXIT_FILTER: ExitFilter = { q: '', exits: [], boards: [], types: [], priorities: [], states: [] };
const active = (f: ExitFilter) => !!f.q.trim() || f.exits.length + f.boards.length + f.types.length + f.priorities.length + f.states.length > 0;

/** The lines a filter keeps. An item has no board nor priority: a filter on either leaves it out; its type is its source (`src:gmail`). */
export function filterExitRows(rows: readonly ExitRow[], f: ExitFilter): ExitRow[] {
  const needle = f.q.trim().toLowerCase().replace(/^#/, '');
  return rows.filter((r) => {
    if (needle && !r.info.title.toLowerCase().includes(needle) && !(r.ticketId && String(r.info.displayId).startsWith(needle)) && !r.info.tags.some((t) => t.toLowerCase().includes(needle))) return false;
    if (f.exits.length && !f.exits.includes(r.machineId)) return false;
    if (f.boards.length && (r.source || !f.boards.includes(r.info.boardId))) return false;
    if (f.types.length && !f.types.includes(r.source ? r.info.type : typeOf(r.info) ?? 'none')) return false;
    if (f.priorities.length && (r.source || !f.priorities.includes(priorityOf(r.info)))) return false;
    if (f.states.length && !f.states.includes(r.state)) return false;
    return true;
  });
}

/** How many tickets left each day of the period, shipped and cancelled, oldest first, the last one today (local days). */
export function perDay(rows: readonly ExitRow[], days: number, now: Date = new Date()): { day: Date; shipped: number; cancelled: number }[] {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = start(now), out = Array.from({ length: days }, (_, i) => ({ day: new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i)), shipped: 0, cancelled: 0 }));
  for (const r of rows) {
    const k = Math.round((today.getTime() - start(new Date(r.shippedAt)).getTime()) / 86_400_000);
    if (k >= 0 && k < days) out[days - 1 - k]![r.outcome === 'cancelled' ? 'cancelled' : 'shipped']++;
  }
  return out;
}

/** When it left: today 11:42, yesterday 17:20, Mon 16:05, then 12 Nov. */
export function shippedWhen(iso: string, now: Date = new Date()): string {
  const d = new Date(iso), hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff <= 0) return `today ${hm}`;
  if (diff === 1) return `yesterday ${hm}`;
  if (diff < 7) return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${hm}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** A group's count: `3 shipped · 2 cancelled`, a part at 0 left out, nothing for a group of items only. */
export function groupCount(rows: readonly ExitRow[]): string {
  const t = rows.filter((r) => !r.source), c = t.filter((r) => r.outcome === 'cancelled').length;
  return [t.length - c ? `${t.length - c} shipped` : '', c ? `${c} cancelled` : ''].filter(Boolean).join(' · ');
}

const median = (xs: number[]): number | null => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/** What a day's bar says on hover: `3 shipped · 1 cancelled`, a part at 0 left out, `0 left` for none. */
export function dayCount(d: { shipped: number; cancelled: number }): string {
  return [d.shipped ? `${d.shipped} shipped` : '', d.cancelled ? `${d.cancelled} cancelled` : ''].filter(Boolean).join(' · ') || '0 left';
}

/** Tickets that left each day of the period, as stacked bars: shipped (accent) below, cancelled (neutral) above, the day and its counts on hover. */
function Throughput({ days }: { days: { day: Date; shipped: number; cancelled: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.shipped + d.cancelled)), W = 220, H = 40, gap = 2, bw = Math.max(1, (W - gap * (days.length - 1)) / days.length);
  return (
    <svg width={W} height={H + 12} viewBox={`0 0 ${W} ${H + 12}`} role="img" aria-label="Tickets left per day" className="flex-none">
      <line x1={0} x2={W} y1={H + 0.5} y2={H + 0.5} stroke="var(--theme-border)" strokeWidth={1} />
      {days.map((d, i) => {
        const n = d.shipped + d.cancelled, h = n ? Math.max(3, (n / max) * (H - 2)) : 0, hs = n ? (h * d.shipped) / n : 0, x = i * (bw + gap);
        const label = `${d.day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}: ${dayCount(d)}`;
        return (
          <g key={i}>
            <rect x={x} y={0} width={bw} height={H} fill="transparent"><title>{label}</title></rect>
            {hs > 0 && <rect x={x} y={H - hs} width={bw} height={hs} rx={Math.min(2, bw / 2)} fill="var(--theme-accent)" pointerEvents="none" />}
            {h - hs > 0 && <rect x={x} y={H - h} width={bw} height={h - hs} rx={Math.min(2, bw / 2)} fill="var(--theme-text-muted)" pointerEvents="none" />}
          </g>
        );
      })}
      <text x={0} y={H + 11} fontSize={9} fill="var(--theme-text-muted)">{days[0]?.day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>
      <text x={W} y={H + 11} fontSize={9} fill="var(--theme-text-muted)" textAnchor="end">today</text>
    </svg>
  );
}

/**
 * What left the floor by an exit (`machineId`), or by every exit of the floor (null, grouped by exit), over the stats'
 * period (the one the exits' counters on the floor show): the tickets shipped, each with its lead time (hand-over to
 * exit), when it left and what it is now (one set back to work since is flagged), and the items archived there, the
 * latest first. Filters as the ticket list's (Tab), figures over what they keep, and the throughput per day. Picked on
 * `docs/factory/exit-log.html` (A, A, A). A double-click on an exit (View) opens one; Exits on the floor's card, all.
 */
export function FactoryExitLog({ machineId, onSettings, onOpenTicket, onClose }: { machineId: string | null; onSettings?: () => void; onOpenTicket: (ticketId: string) => void; onClose: () => void }) {
  const days = useFactoryStore((s) => s.statsDays);
  const boards = useTicketStore((s) => s.boards);
  const [log, setLog] = useState<ExitLog | null>(null), [failed, setFailed] = useState(false), [f, setF] = useState<ExitFilter>(NO_EXIT_FILTER);
  /* every exit: of the floor chosen (the one shown by default), or of the whole factory; one exit: its own floor */
  const { scope, all: everyFloor, shown: here, floorName } = useStatsScope();
  const reads = machineId ? null : scope, all = !machineId && everyFloor;
  useEffect(() => {
    let live = true;
    setLog(null); setF(NO_EXIT_FILTER);
    const load = () => factoryApi.exitLog(machineId, days, reads).then((l) => { if (live) { setLog(l); setFailed(false); } }, () => { if (live) setFailed(true); });
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => { live = false; clearInterval(timer); };
  }, [machineId, days, reads]);

  const rows = useMemo(() => (log ? exitRows(log) : []), [log]);
  /* tickets, items or both (it opens on both: an exit's items are part of what left) */
  const [kinds, setKinds] = useKinds('exits', 'both');
  const shown = useMemo(() => filterExitRows(rows, f).filter((r) => showsKind(kinds, !!r.source)), [rows, f, kinds]);
  const exits = log?.exits ?? [];
  /* over the whole factory, an exit says its floor */
  const exitName = (id: string) => { const e = exits.find((x) => x.machineId === id); return e ? (all && e.floor ? `${e.floor} · ${e.name}` : e.name) : 'Exit'; };
  const name = machineId ? exitName(machineId) : 'Exits';
  const where = all ? 'of every floor' : machineId || here ? '' : `of ${floorName(scope)}`;
  const set = (patch: Partial<ExitFilter>) => setF((cur) => ({ ...cur, ...patch }));

  /* tickets that left: the throughput counts them all, the lead time the shipped ones only */
  const left = shown.filter((r) => !r.source), shipped = left.filter((r) => r.outcome !== 'cancelled'), cancelled = left.length - shipped.length;
  const items = shown.length - left.length, lead = median(shipped.map((r) => r.lead)), reopened = left.filter((r) => r.reopened).length;
  const daily = useMemo(() => perDay(left, Math.min(days, 90)), [left, days]);
  const rate = left.length / Math.max(1, days);

  /* what each criterion can be set to, from what left */
  const count = (key: (r: ExitRow) => string | null) => { const n = new Map<string, number>(); for (const r of rows) { const k = key(r); if (k) n.set(k, (n.get(k) ?? 0) + 1); } return n; };
  const exitOptions = exits.map((e) => ({ value: e.machineId, label: `${exitName(e.machineId)}${e.onFloor ? '' : ' (removed)'} · ${count((r) => r.machineId).get(e.machineId) ?? 0}` }));
  const boardOptions = [...count((r) => (r.source ? null : r.info.boardId || null))].map(([id, n]) => ({ value: id, label: `${boards.find((b) => b.id === id)?.name ?? 'Unknown board'} · ${n}` })).sort((a, b) => a.label.localeCompare(b.label));
  const typeOptions = [
    ...TICKET_TYPES.map((t) => ({ value: t as string, label: TICKET_TYPE_LABELS[t] ?? t, icon: <TicketTypeIconSvg type={t as TicketType} size={13} /> })),
    { value: 'none', label: 'No type', icon: <TicketTypeIconSvg type={null} size={13} /> },
    ...ITEM_SOURCES.filter((s) => rows.some((r) => r.info.type === sourceType(s))).map((s) => ({ value: sourceType(s), label: `${SOURCE_LABEL[s]} item` })),
  ];
  const priorityOptions = PRIORITY_ORDER_DESC.map((p) => ({ value: p as string, label: PRIORITY_LABELS[p as TicketPriority], icon: <PriorityIndicator priority={p} /> }));
  const stateOptions = (Object.keys(NOW_LABEL) as ExitNow[]).map((s) => ({ value: s, label: NOW_LABEL[s] }));
  /* a drop-down closes on Escape, and the list must not close with it (as in the ticket list) */
  const guard = (node: React.ReactNode) => (
    <span data-modal-escape-local onKeyDown={(e) => { if (e.key === 'Escape' && (e.target as HTMLElement).getAttribute('aria-expanded') !== 'true') onClose(); }}>{node}</span>
  );

  /* every exit: grouped by exit, in the order of the floor; one exit: one group */
  const groups = machineId ? [{ id: machineId, rows: shown }] : exits.map((e) => ({ id: e.machineId, rows: shown.filter((r) => r.machineId === e.machineId) })).filter((g) => g.rows.length > 0);
  const cols = 'grid grid-cols-[30px_minmax(0,2.4fr)_92px_92px_minmax(0,1fr)_84px_112px_minmax(0,1fr)_132px] items-center gap-x-3';
  const counters: Counter[] = [
    { value: shipped.length, label: 'tickets shipped' },
    ...(cancelled > 0 ? [{ value: cancelled, label: 'cancelled' }] : []),
    { value: `${rate < 10 ? rate.toFixed(1) : Math.round(rate)} / day`, label: 'throughput' },
    { value: lead === null ? '–' : span(lead), label: 'median lead time', title: 'From hand-over to the exit' },
    { value: <span style={reopened ? { color: legible('var(--theme-warning)') } : undefined}>{reopened}</span>, label: 'reopened since', title: 'Set back to work since they left' },
    ...(items > 0 ? [{ value: items, label: 'items archived' }] : []),
  ];
  const label = machineId ? `What left by ${name}` : 'What left by the exits';
  /* the plate of every popup of the Factory: the exit in its medallion, its figures as instruments, its keys */
  const plate = (
    <Plate icon="exit" name={name} counters={counters}
      kind={<>{machineId ? 'what left by it' : `what left by the ${exits.length} exit${exits.length === 1 ? '' : 's'}${where ? ` ${where}` : ''}`} · {periodLabel(days).toLowerCase()}{active(f) ? ` · ${shown.length} of ${rows.length} shown` : ''}</>}
      actions={<>
        {onSettings && <Button size="sm" onClick={onSettings} aria-label="Settings" title="The exit's name"><FIcon name="build" size={13} />Settings</Button>}
        <CloseButton onClose={onClose} />
      </>} />
  );

  return (
    <FactoryConsolePopup label={label} colour="var(--theme-success)" plate={plate} onClose={onClose} size="full" maxWidth="max-w-[1400px]">
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
        {/* the filters, on a card: every field of one height; what left day by day stands at its end */}
        <div className="fx-card flex flex-none flex-wrap items-center gap-x-1.5 gap-y-1.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg-base)]/40 px-3 py-2" role="search" aria-label="Filter what left">
          <Input id="factory-exit-find" type="search" value={f.q} placeholder="Title, number or tag" aria-label="Find by title, number or tag" autoComplete="off" onChange={(e) => set({ q: e.target.value })} className={cn(FIELD, 'w-56')} />
          <div className="w-36"><PeriodSelect id="factory-exit-period" className={cn(FIELD, 'w-full')} /></div>
          {!machineId && <div className="w-40"><FloorScopeSelect id="factory-exit-floor" className={cn(FIELD, 'w-full')} /></div>}
          {!machineId && exits.length > 1 && guard(<MultiSelect label="Exits" values={f.exits} options={exitOptions} onChange={(v) => set({ exits: v })} searchable={exitOptions.length > 8} />)}
          {guard(<MultiSelect label="Boards" values={f.boards} options={boardOptions} onChange={(v) => set({ boards: v })} searchable={boardOptions.length > 8} />)}
          {guard(<MultiSelect label="Types" values={f.types} options={typeOptions} onChange={(v) => set({ types: v })} searchable={false} />)}
          {guard(<MultiSelect label="Priorities" allLabel="All priorities" values={f.priorities} options={priorityOptions} onChange={(v) => set({ priorities: v })} searchable={false} />)}
          {guard(<MultiSelect label="Now" allLabel="Any state now" values={f.states} options={stateOptions} onChange={(v) => set({ states: v as ExitNow[] })} searchable={false} />)}
          {active(f) && <Button size="sm" variant="ghost" onClick={() => setF(NO_EXIT_FILTER)} title="Show everything again">Clear</Button>}
          <span className="ml-auto flex items-center gap-3">
            <KindChoice value={kinds} onChange={setKinds} tickets={rows.filter((r) => !r.source).length} items={rows.filter((r) => r.source).length} />
            <span className="flex items-center gap-2" title="What left, day by day; today last">
              <span className="fx-display text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--theme-text-muted)]">Left per day</span>
              <Throughput days={daily} />
            </span>
          </span>
        </div>

        <div className="fx-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg-surface)]">
          <div className="min-h-0 flex-1 overflow-auto">
            <div className="min-w-[900px]">
              <div className={cn(cols, 'fx-display fx-panel-head sticky top-0 z-[1] border-b border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--theme-text-secondary)]')} role="row">
                <span /><span>Ticket</span><span>Type</span><span>Priority</span><span>Board</span><span title="From hand-over to the exit">Lead time</span><span>Left</span><span>Now</span><span />
              </div>
              <div role="table" aria-label={label}>
                {!log && <div className="py-12 text-center text-xs text-[var(--theme-text-muted)]">{failed ? 'Could not read what left by the exits.' : 'Reading what left…'}</div>}
                {log && shown.length === 0 && <div className="py-12 text-center text-xs text-[var(--theme-text-muted)]">{rows.length ? 'Nothing matches these filters.' : 'Nothing left over the period.'}</div>}
                {groups.map((g) => (
                  <div key={g.id} role="rowgroup" aria-label={exitName(g.id)}>
                    {!machineId && (
                      <div className="flex items-baseline gap-2 border-b border-[var(--theme-border)] bg-[var(--theme-bg-overlay)] px-3 py-1 text-[11px] font-semibold text-[var(--theme-text-secondary)]">
                        {exitName(g.id)}<span className="font-normal text-[var(--theme-text-muted)]">{groupCount(g.rows)}{exits.find((e) => e.machineId === g.id)?.onFloor === false ? ' · no longer on the floor' : ''}</span>
                      </div>
                    )}
                    {g.rows.map((r) => (
                      <div key={r.key} role="row" className={cn(cols, 'border-b border-[var(--theme-border)] px-3 py-1.5 text-xs last:border-b-0 hover:bg-[var(--theme-bg-overlay)]')}>
                        <TicketToken info={r.info} size={22} />
                        <button type="button" className="min-w-0 text-left" disabled={!r.ticketId} onClick={() => r.ticketId && onOpenTicket(r.ticketId)} title={r.info.title}>
                          <span className={cn('block truncate font-medium text-[var(--theme-text-primary)]', r.ticketId && 'hover:underline')}><span className="mr-1.5 font-mono font-normal text-[var(--theme-text-muted)]">{r.source ?? (r.ticketId ? refOf(r.info) : '')}</span>{r.info.title}</span>
                          {r.info.tags.length > 0 && <span className="block truncate text-[11px] text-[var(--theme-text-muted)]">{r.info.tags.join(' · ')}</span>}
                        </button>
                        <span className="flex min-w-0 items-center gap-1.5 text-[var(--theme-text-secondary)]">{!r.source && <TicketTypeIconSvg type={typeOf(r.info)} size={14} />}<span className="whitespace-nowrap">{typeLabel(r.info)}</span></span>
                        <span className="flex min-w-0 items-center gap-1.5 text-[var(--theme-text-secondary)]">{r.source ? '–' : <><PriorityIndicator priority={priorityOf(r.info)} /><span className="whitespace-nowrap">{PRIORITY_LABELS[priorityOf(r.info)]}</span></>}</span>
                        <span className="truncate text-[var(--theme-text-muted)]">{r.source ? '–' : boards.find((b) => b.id === r.info.boardId)?.name ?? ''}</span>
                        <span className="font-mono tabular-nums text-[var(--theme-text-secondary)]">{span(r.lead)}</span>
                        <span className="font-mono tabular-nums text-[var(--theme-text-secondary)]" title={new Date(r.shippedAt).toLocaleString()}>{shippedWhen(r.shippedAt)}</span>
                        <span className={cn('truncate', r.reopened ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')} title={r.reopened ? 'Set back to work since it left' : undefined}>{r.now}</span>
                        <span className="flex justify-end gap-1">
                          {r.ticketId && <Button size="sm" variant="ghost" onClick={() => onOpenTicket(r.ticketId!)} title="Open the ticket: its thread, its deliverables">Detail</Button>}
                          {r.url && <Button size="sm" variant="ghost" onClick={() => window.open(r.url!, '_blank', 'noopener')}>Open in {r.source}</Button>}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </FactoryConsolePopup>
  );
}
