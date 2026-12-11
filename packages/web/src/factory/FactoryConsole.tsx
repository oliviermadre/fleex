import { scriptSummary } from './script';
import { opText } from './setOps';
import { arrivalOf, destinationName, type FarPorts } from './teleport';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Button } from '../components/ui/Button';
import { tintClasses, type TintHue } from '../lib/tints';
import { SLOTS, type Command, type Menu, type Tone } from './menu';
import { useKeyLabels } from './keys';
import { pressSlot } from './cardPress';
import { HUD } from './hudShape';
import { ENGRAVED } from './plate';
import { HAZARD, HAZARD_INK } from './FactoryBuildFrame';
import { FactoryAvatar, type AvatarOf } from './FactoryAvatar';
import { Clock, Groups, Units, type Unit } from './FactoryHudBits';
import { Tooltip } from '../components/ui/Tooltip';
import { machinesSel, ticketsSel } from './pick';
import { machineKind } from './FactoryMachinePopup';
import { cn } from '../lib/cn';
import { FIcon } from './icons';
import { CameraPad, SkyPad } from './FactoryCameraPad';
import { useTicketStore } from '../stores/ticketStore';
import { since, span } from './format';
import { TicketGlyphs, TicketToken } from './FactoryTicketMeta';
import { LENS_LABEL } from './lens';
import { conditionsOf, longCondition } from './armRules';
import { TOGGLES, type Show } from './viewToggles';
import { bridgeFlow, flowLabel } from './bridges';
import type { FactoryView } from './renderer';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { useFactoryStore } from './factoryStore';
import { periodLabel } from './FactoryStatsBits';
import { money } from './format';
import { projectLabel } from './githubIntake';
import { exitStatus, needsHuman, RUNS, type FactoryLayout, type FactorySnapshot, type FactoryTicket, type Lens, type MachineSpec, type MachineStats, type FactoryStats, type Selection } from './types';
import { refOf } from './items';
import { ProductionGraph, lastDays } from './ProductionGraph';

/** The layers of the floor, in the order they are listed next to the minimap. */
const LAYERS: [Lens, string, string, string][] = [
  ['none', 'Floor', 'The floor as it is', 'map'],
  ['load', LENS_LABEL.load, 'Where tickets stand right now, and for how long', 'layers'],
  ['cost', LENS_LABEL.cost, 'What each station spent on agent runs', 'coin'],
  ['time', LENS_LABEL.time, 'How long a run takes in each station', 'clock'],
  ['human', LENS_LABEL.human, 'Where tickets wait for a human, and for how long', 'person'],
];
/** The edge of the minimap's screen, its tabs and its column: one line, a little stronger than a border. */
const SCREEN_EDGE = 'color-mix(in srgb, var(--theme-text-primary) 22%, var(--theme-border-input))';

const PHASE: Record<FactoryTicket['phase'], string> = {
  loose: 'on the floor', belt: 'on a belt', arm: 'in an arm', wait: 'waiting to run', running: 'running', review: 'waiting for your decision',
  question: 'the agent asked a question', failed: 'run failed', aside: 'set aside by you', out: 'done, waiting for an arm', zone: 'in a zone', port: 'in a teleporter',
};
const alsoLabel = (k: string) => (k === 'Escape' ? 'Esc' : k === 'Delete' ? 'Del' : k);

function machineIcon(m: MachineSpec): string {
  if (m.kind === 'belt' && m.toll) return 'toll';
  if (m.kind === 'belt' && m.set !== undefined) return 'set';
  if (m.kind === 'station') return m.exec === 'human_gate' ? 'gate' : m.exec;
  return m.kind === 'zone' && m.inbound ? 'inbound' : m.kind;
}
function machineSub(m: MachineSpec, view: FactoryView, boardName: (id: string) => string, far?: FarPorts | null): string {
  if (m.kind === 'belt' && m.toll) return `Toll · ${[...(m.set ?? []).map((o) => opText(o, boardName)), m.toll.when.length ? `rejects when ${m.toll.when.map((c) => longCondition(c, boardName)).join(', or ')}` : 'rejects nothing yet'].join(', ')}`;
  if (m.kind === 'belt' && m.set !== undefined) return `Set gantry · ${m.set.length ? m.set.map((o) => opText(o, boardName)).join(', ') : 'nothing set yet'}`;
  if (m.kind === 'belt') { const d = view.leadsTo(m); return `${m.fast ? 'Fast belt, twice as fast' : 'Belt'} · ${d ? `leads to ${d.name ?? d.kind}` : 'leads nowhere'}`; }
  if (m.kind === 'arm') { const when = conditionsOf(m); return `Arm · ${when.length ? `takes a ticket when ${when.map((c) => longCondition(c, boardName)).join(', and ')}` : 'takes anything, or what the arms next to it leave'}`; }
  if (m.kind === 'station') return m.exec === 'human_gate' ? `Gate · ${m.outcomes.join(' / ')}` : m.exec === 'dispatch' ? `Dispatch · ${m.outcomes.join(' / ')}` : m.exec === 'native' ? `Sets status ${m.sets ?? ''}` : m.exec === 'script' ? `Script · ${scriptSummary(m.script)}` : m.exec === 'split' ? `Splitter · ${m.ref || 'no persona yet'} · makes several tickets of one` : `${m.exec} · ${m.ref || 'nothing chosen yet'}`;
  if (m.kind === 'zone') return m.inbound ? 'Inbound · tickets handed over land here' : `Zone${m.status ? ` · ${m.status}` : ''} · leaves ${m.release === 'auto' ? 'automatically' : m.release === 'batch' ? 'by lots' : 'when released'}`;
  if (m.kind === 'exit') return `Exit · sets ${exitStatus(m)} and hands the ticket back to Fleex`;
  if (m.kind === 'intake') return `${m.name || 'Intake'} · ${m.source} items come in here, leave once quiet for ${m.quietSec ?? 120} s${(m.rules?.length ?? 0) + (m.drop?.length ?? 0) ? `, ${(m.rules?.length ?? 0) + (m.drop?.length ?? 0)} rule(s)` : ''}`;
  if (m.kind === 'scheduler') return `Scheduler · ${m.persona || 'no persona yet'} proposes one ticket per run${m.on ? '' : ' · switched off'}`;
  if (m.kind === 'desk') { const d = m.defaults ?? {}, with_ = [d.type, d.priority].filter(Boolean).join(', '); return `Desk · tickets are born here${with_ ? `, ${with_}` : ''}; New ticket opens the form`; }
  if (m.kind === 'github') return `GitHub Intake · ${m.project ? `pulls ${projectLabel(m.project)}${m.filter?.trim() ? ` where ${m.filter.trim()}` : ''}` : 'no project yet'}${m.off ? '; paused' : ''}`;
  if (m.kind === 'webhook') return `Webhook · tickets come in at /hooks/factory/${m.identifier}${m.off ? '; paused' : ''}`;
  if (m.kind === 'teleporter') {
    if (m.role === 'arrival') return 'Arrival · receives from its departures only, one ticket at a time; an arm takes it out';
    const to = arrivalOf(m, (id) => view.machine(id), far);
    return `Departure · ${to ? `sends its ticket to ${destinationName(m, to, far)}` : 'no destination: it keeps what it is given'}`;
  }
  if (m.kind === 'bridge') { const f = bridgeFlow((px, py) => view.at(px, py), m); return `Bridge · over ${flowLabel(f.over)}, under ${flowLabel(f.under)}`; }
  if (m.kind === 'area') return `Area · ${m.w} × ${m.h} tiles: drag its sides or corners to resize it, its name to move it`;
  return 'Label';
}
const Stat = ({ label, value, tone }: { label: string; value: string | number; tone?: 'danger' | 'warning' | 'success' }) => (
  <span className="whitespace-nowrap text-[11px] text-[var(--theme-text-muted)]">{label} <b className={cn('font-mono font-medium', tone === 'danger' ? 'text-[var(--theme-danger)]' : tone === 'warning' ? 'text-[var(--theme-warning)]' : tone === 'success' ? 'text-[var(--theme-success)]' : 'text-[var(--theme-text-primary)]')}>{value}</b></span>
);
/** A figure of the floor sheet: big, its name under it. */
const Kpi = ({ label, value }: { label: string; value: string | number }) => (
  <div className="flex min-w-0 flex-col leading-none"><b className="font-mono text-lg font-semibold text-[var(--theme-text-primary)]">{value}</b><span className="mt-0.5 whitespace-nowrap text-[10px] text-[var(--theme-text-muted)]">{label}</span></div>
);
/**
 * The floor at a glance, when nothing is selected: its name and colour, what it holds and runs now, what it shipped,
 * how fast and at what cost over the last 7 days (always 7, whatever period the stats are read over elsewhere), and
 * its shipments day by day as 7 bars in the room left under the figures. The help of the floor is behind the « ? ».
 */
export function FloorSheet({ floor, title, hint, tickets, snapshot, week }: {
  floor?: { name: string; color: string } | null; title: string; hint: string; tickets: number;
  snapshot: FactorySnapshot | null; week: FactoryStats | null;
}) {
  const t = week?.totals, days = week?.series?.length ? lastDays(week.series, 7) : null;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5" aria-label="The floor">
      <div className="flex min-w-0 items-center gap-1.5">
        {floor && <span aria-hidden className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: floor.color }} />}
        <div className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--theme-text-primary)]">{floor ? floor.name : title}</div>
        <Tooltip label={<span className="block max-w-72 whitespace-normal text-xs">{hint}</span>} interactive placement="top">
          <button type="button" aria-label="Floor help" className="fx-key fx-key-sm flex h-4 w-4 flex-none items-center justify-center rounded-full border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[10px] font-semibold text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--theme-accent)]">?</button>
        </Tooltip>
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <Kpi label="tickets" value={tickets} />
        <Kpi label="running" value={`${snapshot?.running ?? 0}/${snapshot?.floor.settings.maxConcurrentRuns ?? 0}`} />
        <Kpi label="shipped 7d" value={t ? t.shipped : '–'} />
        <Kpi label="lead time 7d" value={t ? span(t.avgLeadMs) : '–'} />
        <Kpi label="cost 7d" value={t ? money(t.costUsd) : '–'} />
      </div>
      {/* not drawn until the week is read: grey bars would say nothing shipped */}
      {week && days && (
        <ProductionGraph series={days.series} metric="shipped" bucket="day" days={7} since={week.since} fmt={(n) => String(n ?? 0)}
          animKey={snapshot?.floor.id ?? floor?.name ?? ''} compact={{ color: floor?.color ?? 'var(--theme-accent)', carried: days.carried }} />
      )}
    </div>
  );
}

/** What a station did over the period, read only, on one line: the figures its popup shows in full. */
function Did({ q, gate, period }: { q: MachineStats | null; gate: boolean; period: string }) {
  if (!q || q.runs === 0) return <div className="text-[11px] text-[var(--theme-text-muted)]">{period}: nothing {gate ? 'decided' : 'ran'} here</div>;
  return (
    <div className="flex flex-wrap gap-x-3" aria-label="What it did">
      <span className="text-[11px] text-[var(--theme-text-faint)]">{period}</span>
      <Stat label={gate ? 'decisions' : 'runs'} value={q.runs} />
      {!gate && <Stat label="failed" value={q.failed} tone={q.failed ? 'danger' : undefined} />}
      {!gate && <Stat label="questions" value={q.questions} tone={q.questions ? 'warning' : undefined} />}
      {!gate && <Stat label="avg run" value={span(q.avgRunMs)} />}
      {gate ? <Stat label="avg decision" value={span(q.avgHumanMs)} /> : <Stat label="cost" value={money(q.costUsd)} />}
      {(gate || q.humanWaits > 0) && <Stat label="human wait" value={span(q.humanMs)} />}
    </div>
  );
}

/** A square of the wire and the room between two of them, in px. */
const TOKEN = 26, TOKEN_GAP = 3;
/**
 * How many of `n` tickets the wire draws on one row `width` px wide, and how many it counts as `+N` instead: the
 * count takes the last square's place, so no ticket goes unsaid. Width unknown (not measured yet): room for 40, as on two rows.
 */
export function wireRow(n: number, width: number | null): { shown: number; more: number } {
  const fit = width === null ? 40 : Math.max(1, Math.floor((width + TOKEN_GAP) / (TOKEN + TOKEN_GAP)));
  const shown = n <= fit ? n : Math.max(0, fit - 1);
  return { shown, more: n - shown };
}

/**
 * The tickets a machine holds, as small squares: click one to select it. Two rows at most; one under the floor sheet
 * (`row`), where the week's bars need the room, the tickets it has no room for said as `+N` at its end.
 */
function Wire({ tickets, onSelect, row }: { tickets: FactoryTicket[]; onSelect: (s: Selection) => void; row?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!row || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || null));
    ro.observe(el);
    return () => ro.disconnect();
  }, [row, tickets.length > 0]);
  if (tickets.length === 0) return null;
  const { shown, more } = row ? wireRow(tickets.length, width) : { shown: Math.min(40, tickets.length), more: Math.max(0, tickets.length - 40) };
  return (
    <div ref={ref} className={cn('flex gap-[3px] overflow-hidden', row ? 'h-[26px] flex-none' : 'max-h-[58px] flex-wrap')} data-testid="wire">
      {tickets.slice(0, shown).map((t) => (
        <button key={t.ticketId} type="button" onClick={() => onSelect({ ticket: t.ticketId })} title={`${refOf(t.info)} ${t.info?.title ?? ''} · ${PHASE[t.phase]}`}
          aria-label={`Ticket ${t.info?.displayId ?? ''}`} className={cn('grid h-[26px] w-[26px] flex-none place-items-center rounded-md border', needsHuman(t) ? 'border-[var(--theme-warning)]' : 'border-transparent hover:border-[var(--theme-border-input)]')}>
          <TicketToken info={t.info ? { ...t.info, favorite: false } : null} size={18} />
        </button>
      ))}
      {more > 0 && <span className="flex-none self-center pl-1 font-mono text-[10px] text-[var(--theme-text-muted)]">+{more}</span>}
    </div>
  );
}

/** The colour of each family of commands. `null`: the app's own neutral, accent or outline. */
const HUE: Record<Tone, TintHue | null> = { go: null, move: 'blue', station: 'purple', area: 'teal', plan: 'yellow', ticket: 'indigo', danger: 'red', back: null, plain: null };

/*
 * The console stands over the floor: its top edge catches the light (a line stronger than a border), its surface is a
 * little lighter at the top on a dark theme, and it casts a shadow on the floor (`FactoryHudShadow.tsx`).
 */
const EDGE = 'color-mix(in srgb, var(--theme-text-primary) 26%, var(--theme-border-input))';
/** The console's edge line, for what is drawn in its style elsewhere (the counters' tab). */
export const HUD_EDGE = EDGE;
export const SHEEN = 'linear-gradient(to bottom, rgba(255,255,255,0.055), rgba(255,255,255,0) 64px)';

/**
 * A side block of the console: taller than the middle, its inner top corner cut. The line along its edge follows
 * the cut: it is the block itself, in the border's colour, under a copy of it one pixel smaller. In a factory of
 * several floors the line is the colour of the floor shown, and twice as thick: the console says where one is.
 */
function Side({ side, edge, children }: { side: 'left' | 'right'; edge?: string | null; children: React.ReactNode }) {
  const c = HUD.cut, clip = side === 'left' ? `polygon(0 0, calc(100% - ${c}px) 0, 100% ${c}px, 100% 100%, 0 100%)` : `polygon(${c}px 0, 100% 0, 100% 100%, 0 100%, 0 ${c}px)`;
  return (
    <div className="absolute bottom-0" data-hud-part={side} style={{ [side]: 0, width: HUD[side], height: HUD.mid + HUD.step, clipPath: clip, background: edge ?? EDGE }}>
      <div className="absolute bg-[var(--theme-bg-surface)] p-2" style={{ top: edge ? 2 : 1, bottom: 0, left: side === 'right' ? (edge ? 2 : 1) : 0, right: side === 'left' ? (edge ? 2 : 1) : 0, clipPath: clip, backgroundImage: SHEEN }}>{children}</div>
    </div>
  );
}

/**
 * The skirt of a key, the darker side seen under its cap: drawn from its family's colour, so a key of every family
 * (accent, neutral, back, and each tint: move, station, area, plan, ticket, danger) stands in relief the same way.
 */
function keyEdge(hue: TintHue | null, tone: Tone, active: boolean): string {
  if (hue) return active ? `color-mix(in srgb, var(--tint-${hue}-solid) 62%, black)` : `color-mix(in srgb, var(--tint-${hue}-solid) 45%, var(--theme-bg-surface))`;
  if (tone === 'go') return 'var(--theme-accent-active)';
  return active ? 'color-mix(in srgb, var(--theme-text-primary) 62%, black)' : 'color-mix(in srgb, var(--theme-text-primary) 30%, var(--theme-bg-surface))';
}

/** One command of the card: the key of its place, a large icon, its label whole. */
function Tile({ c, slot, slotKey, onRun }: { c: Command; slot: number; slotKey: string; onRun: (c: Command) => void }) {
  const tone = c.tone ?? 'plain', hue = HUE[tone], t = hue ? tintClasses(hue) : null;
  /* the hover belongs to the key (`.fx-key` in index.css), the same for every family: no colour of its own here */
  const look = t ? (c.active ? cn(t.solid, t.onSolid, 'border-transparent') : cn(t.bg, t.text, t.borderColor))
    : tone === 'go' ? 'border-transparent bg-[var(--theme-accent)] text-[var(--theme-accent-fg)]'
    : tone === 'back' ? 'border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
    : c.active ? 'border-transparent bg-[var(--theme-text-primary)] text-[var(--theme-bg-base)]'
    : 'border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[var(--theme-text-primary)]';
  const shortcut = c.also ? `${slotKey}, ${alsoLabel(c.also)}` : slotKey;
  return (
    <button type="button" data-card-slot={slot} disabled={c.disabled} onClick={() => { pressSlot(slot); onRun(c); }} aria-pressed={c.active} aria-haspopup={c.menu ? 'menu' : undefined} title={`${c.title ?? c.label}${shortcut ? ` (${shortcut})` : ''}`}
      style={{ '--key-edge': keyEdge(hue, tone, !!c.active) } as CSSProperties}
      className={cn('fx-key relative flex h-[64px] w-[68px] flex-col items-center justify-end gap-[2px] rounded-lg border px-0.5 pb-[5px]', look,
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)] disabled:pointer-events-none disabled:opacity-35')}>
      <kbd className="absolute left-1.5 top-1 font-mono text-[9.5px] font-bold opacity-75">{slotKey}{c.also === 'Escape' ? ' Esc' : ''}</kbd>
      {c.menu && <span className="absolute right-1.5 top-0.5 text-[11px] font-bold opacity-75" aria-hidden="true">›</span>}
      <FIcon name={c.icon} size={30} />
      {/* a label is shown whole: it wraps before it is ever cut */}
      <span className="max-w-full break-words text-center text-[11px] font-medium leading-[1.05]">{c.label}</span>
    </button>
  );
}

/** A slot with no command: bare metal pressed in, four rivets, no border; its key shows faintly under the pointer and nothing else happens. */
export function EmptySlot({ slotKey }: { slotKey: string }) {
  return (
    <span data-key={slotKey} aria-hidden="true"
      className={cn('relative flex h-[64px] w-[68px] items-center justify-center rounded-lg', ENGRAVED,
        'after:font-mono after:text-[20px] after:font-bold after:text-[color-mix(in_srgb,var(--theme-text-primary)_15%,transparent)] after:opacity-0 after:transition-opacity after:duration-150 after:content-[attr(data-key)] hover:after:opacity-100')} />
  );
}

/** How long the console takes to come apart when it is put away (`fx-hud-…-out` in index.css). */
export const HUD_OUT_MS = 240;

export function FactoryConsole({ leaving = false, view, snapshot, layout, selection, onSelect, menu, trail, onRun, title, hint, groups, onGroup, miniRef, lens, onLens, onFit, show, onShow, hidden = false, tab, strip, rail, floor, far, building = false, onFocus, away = null, everywhere }: {
  /** Being put away: its three parts are leaving (the page hides it for good `HUD_OUT_MS` later). */
  leaving?: boolean;
  view: FactoryView | null; snapshot: FactorySnapshot | null; layout: FactoryLayout | null; selection: Selection; onSelect: (s: Selection) => void;
  /** The menu shown in the command card, the menus that lead to it, and what running one of its commands does. */
  menu: Menu; trail: string[]; onRun: (c: Command) => void;
  title: string; hint: string; groups: Selection[]; onGroup: (index: number, save: boolean) => void;
  /** The tickets and the machines of every floor, where the saved selections find what they hold (the floor shown's alone, untold). */
  everywhere?: { tickets: readonly FactoryTicket[]; machines: readonly MachineSpec[] };
  miniRef: React.RefObject<HTMLCanvasElement | null>;
  lens: Lens; onLens: (lens: Lens) => void; onFit: () => void;
  /** What the floor shows on top of the machines, and the switch for each. */
  show: Show; onShow: (key: keyof Show) => void;
  /** The console is put away to give the floor the whole page; the tab and the strip stay, and the card's keys still work. */
  hidden?: boolean;
  /** What stands on the minimap's top edge (the Filters tab), and over the command card (the stop, the switch that hides the console). */
  tab?: React.ReactNode; strip?: React.ReactNode;
  /** The floors of the factory, piled beside the minimap (`FactoryFloorRail`); nothing for a factory of one floor. */
  rail?: React.ReactNode;
  /** The floor shown, in a factory of several: the console's edge and the minimap's frame take its colour, the minimap its name. */
  floor?: { n: number; name: string; color: string } | null;
  /** What the other floors have to do with this one's teleporters: a departure that leads to one of them says so. */
  far?: FarPorts | null;
  /** Build mode: with nothing selected, the portrait is the work site and not the factory. */
  building?: boolean;
  /** A click on the portrait of what is selected: the camera flies to it and comes down close onto it. */
  onFocus?: () => void;
  /** The ticket selected on another floor (from Needs you): it, the floor it is on, and that floor's machines. */
  away?: { ticket: FactoryTicket; floor: { n: number; name: string; color: string } | null; machines: readonly MachineSpec[] } | null;
}) {
  const boards = useTicketStore((s) => s.boards), keys = useKeyLabels();
  const week = useFactoryStore((s) => s.week);
  const stats = useFactoryStore((s) => s.stats), period = periodLabel(useFactoryStore((s) => s.statsDays)).toLowerCase();
  const personas = useAgentPersonaStore((s) => s.personas);
  /* the page gets a fresh copy of the layout at every poll: the view must read this one before it is asked about it */
  if (view && layout) view.use(layout);
  const down = useRef(false);
  const go = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!view || !layout) return;
    const r = e.currentTarget.getBoundingClientRect(), w = view.miniToWorld(e.clientX - r.left, e.clientY - r.top);
    /* the view holds itself to the floor: it goes as near as it can */
    if (w) { view.cam.x = w.x; view.cam.y = w.y; }
  };
  const zoom = (f: number) => view?.zoomAt(view.w / 2, view.h / 2, f);
  /* a skin seen through a camera: the minimap turns it, tilts it and says the hour it is lit at */
  const eye = !!view?.eye;
  const tickets = snapshot?.tickets ?? [], now = snapshot?.serverTime ?? '';
  const machine = selection && 'machine' in selection && layout ? layout.machines.find((m) => m.id === selection.machine) ?? null : null;
  const ticket = selection && 'ticket' in selection ? tickets.find((t) => t.ticketId === selection.ticket) ?? (away?.ticket.ticketId === selection.ticket ? away.ticket : null) : null;
  /* the ticket selected stands on another floor: where it is is said with that floor's machines, and the floor named */
  const elsewhere = !!ticket && away?.ticket.ticketId === ticket.ticketId ? away : null;
  const standsAt = (t: FactoryTicket) => (elsewhere ? elsewhere.machines.find((m) => m.id === t.machineId) : view?.machine(t.machineId))?.name ?? '';
  const inside = machine ? tickets.filter((t) => t.machineId === machine.id).sort((a, b) => a.since.localeCompare(b.since)) : [];
  const waiting = tickets.filter((t) => needsHuman(t));
  const many = selection && 'machines' in selection ? selection.machines.length : 0;
  /* several tickets selected together: those of them still on the floor, longest there first */
  const picked = selection && 'tickets' in selection ? ((ids) => tickets.filter((t) => ids.has(t.ticketId)).sort((a, b) => a.since.localeCompare(b.since)))(new Set(selection.tickets)) : null;
  const box = 'fx-screen rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] [--glass:0.07]';

  const pickedMachines = selection && 'machines' in selection && layout ? selection.machines.map((id) => layout.machines.find((m) => m.id === id)).filter((m): m is MachineSpec => !!m) : [];
  const ticketUnit = (t: FactoryTicket): Unit => ({ id: t.ticketId, face: <TicketToken info={t.info ? { ...t.info, favorite: false } : null} size={22} />, name: `${refOf(t.info)} ${t.info?.title ?? ''}`.trim(), sub: `${view?.machine(t.machineId)?.name ?? ''} ${PHASE[t.phase]}`.trim(), mark: t.item ? '' : String(t.info?.displayId ?? ''), warn: !!needsHuman(t) });
  const machineUnit = (m: MachineSpec): Unit => ({ id: m.id, face: <FIcon name={machineIcon(m)} size={20} />, name: ('name' in m && m.name) || (m.kind === 'label' ? m.text : machineKind(m)), sub: machineKind(m) });
  const avatar: AvatarOf = ticket ? { kind: 'ticket', info: ticket.info } : machine ? { kind: 'machine', machine } : picked ? { kind: 'many', count: picked.length, of: 'tickets' } : many ? { kind: 'many', count: many, of: 'machines' } : building ? { kind: 'build' } : { kind: 'floor' };

  /* with the console put away, the tab and the strip stay at the foot of the floor, in its corners */
  if (hidden) {
    return (
      <div className="relative h-0 flex-shrink-0" aria-label="Factory console">
        {tab && <div className="absolute bottom-0 left-3 z-10">{tab}</div>}
        {strip && <div className="absolute bottom-0 right-0 z-10">{strip}</div>}
      </div>
    );
  }

  /*
   * The console is not a straight bar: the block of the minimap and the block of the command card stand taller than
   * the middle, their inner top corners cut, and the floor shows in the notch between them (`hudShape.ts`). The page
   * gives the console the height of its middle; the two side blocks rise over the foot of the floor.
   */
  return (
    <div className="relative flex-shrink-0" style={{ height: HUD.mid, ['--hud-drop' as string]: `${HUD.mid + HUD.step}px` }} aria-label="Factory console" data-hud-leaving={leaving ? '' : undefined}>
      <Side side="left" edge={floor?.color}>
        {/* one instrument: a screen, the four toggles as tabs on its top edge, the layers as a column on its right edge, the zoom in its corner */}
        <div className="flex h-full gap-1.5">
        {rail}
        <div className="flex h-full min-w-0 flex-1 flex-col">
          <div className="flex h-[22px] flex-none items-center gap-2" style={{ paddingRight: HUD.cut - 6 }}>
            {/* its pilot light breathes while the page is live */}
            <span className="fx-led h-1.5 w-1.5 flex-none rounded-full bg-[var(--theme-success)]" aria-hidden="true" /><Clock />
          </div>
          <div className="mt-1.5 flex h-[26px] flex-none items-end gap-[3px]">
            <div className="flex items-end gap-[3px]" role="group" aria-label="Show on the floor">
              {TOGGLES.map((t) => (
                <Tooltip key={t.key} placement="top" label={`${t.title}: ${show[t.key] ? 'shown' : 'hidden'}`}>
                  <button type="button" aria-pressed={show[t.key]} aria-label={t.label} onClick={() => onShow(t.key)}
                    className={cn('fx-tab relative grid h-[25px] w-8 place-items-center rounded-t-md border border-b-0', show[t.key] ? 'fx-lit border-transparent' : 'bg-[var(--theme-bg-overlay)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]')}
                    style={show[t.key] ? ({ backgroundColor: HAZARD, color: HAZARD_INK, borderColor: SCREEN_EDGE, '--lit': HAZARD, '--tab-bg': HAZARD } as CSSProperties) : ({ borderColor: SCREEN_EDGE, '--tab-bg': 'var(--theme-bg-overlay)' } as CSSProperties)}>
                    <FIcon name={t.icon} size={15} />
                  </button>
                </Tooltip>
              ))}
            </div>
            <span className="ml-1.5 self-center font-mono text-[8.5px] font-bold tracking-[0.18em] text-[var(--theme-text-faint)]">SHOW</span>
            <span className="ml-auto w-9 self-center text-center font-mono text-[8.5px] font-bold tracking-[0.18em] text-[var(--theme-text-faint)]">LAYER</span>
          </div>
          <div className="flex min-h-0 flex-1">
            <div className="fx-screen relative min-w-0 flex-1 overflow-hidden rounded-l-md rounded-tl-none border-2" style={{ borderColor: floor?.color ?? SCREEN_EDGE, background: 'var(--theme-bg-base)' }}>
              <canvas ref={miniRef} className="absolute inset-0 h-full w-full cursor-crosshair touch-none" aria-label="Minimap: click to go there"
                onPointerDown={(e) => { down.current = true; e.currentTarget.setPointerCapture(e.pointerId); go(e); }} onPointerMove={(e) => { if (down.current) go(e); }} onPointerUp={() => { down.current = false; }} />
              {/* written on the screen: the floor it shows, in a factory of several, and the layer in use */}
              <div className={cn('pointer-events-none absolute inset-x-1.5 top-1 flex flex-col items-start gap-0.5', eye && 'right-[104px]')}>
                {floor && <span className="max-w-full truncate font-mono text-[9.5px] font-bold uppercase leading-[13px] tracking-wide [text-shadow:0_1px_2px_var(--theme-bg-base)]" style={{ color: floor.color }} aria-label={`Floor ${floor.n}, ${floor.name}`}>{floor.n} · {floor.name}</span>}
                {lens !== 'none' && (
                  <span className="rounded border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] px-1.5 py-px font-mono text-[9px] font-bold uppercase tracking-wider text-[var(--theme-text-primary)]">
                    {LENS_LABEL[lens]}{lens !== 'load' && <span className="ml-1 font-medium normal-case text-[var(--theme-text-faint)]">· {period}</span>}
                  </span>
                )}
              </div>
              {eye && view && <CameraPad view={view} />}
              {eye && <SkyPad />}
              <div className="fx-rocker absolute bottom-2 right-1.5 z-[1] flex overflow-hidden rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)]" role="group" aria-label="Zoom">
                {([['Zoom out', 'zoomout', () => zoom(1 / 1.4)], ['Fit the floor (H)', 'fit', onFit], ['Zoom in', 'zoomin', () => zoom(1.4)]] as const).map(([label, k, run], n) => (
                  <Tooltip key={k} placement="top" label={label}>
                    <button type="button" aria-label={label} onClick={run} className={cn('fx-seg grid h-[22px] w-6 place-items-center text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]', n > 0 && 'border-l border-[var(--theme-border)]')}>
                      {k === 'fit' ? <FIcon name="fit" size={13} /> : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d={k === 'zoomin' ? 'M5 12h14M12 5v14' : 'M5 12h14'} /></svg>}
                    </button>
                  </Tooltip>
                ))}
              </div>
            </div>
            {/* the layers hang on the screen's right edge inside the same frame: one instrument, one border, in the floor's colour */}
            <div className="fx-rocker fx-flush flex w-9 flex-none flex-col overflow-hidden rounded-r-md border-2 border-l-0 bg-[var(--theme-bg-surface)]" style={{ borderColor: floor?.color ?? SCREEN_EDGE }} role="radiogroup" aria-label="Layer">
              {LAYERS.map(([l, label, what, ic], n) => (
                <Tooltip key={l} placement="left" label={`${label}: ${what}`}>
                  <button type="button" role="radio" aria-checked={lens === l} aria-label={label} onClick={() => onLens(l)}
                    className={cn('fx-seg grid min-h-0 flex-1 place-items-center', n > 0 && 'border-t border-[var(--theme-border)]', lens === l ? 'fx-lit' : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]')}
                    style={lens === l ? { backgroundColor: HAZARD, color: HAZARD_INK } : undefined}>
                    <FIcon name={ic} size={19} />
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>
        </div>
        </div>
      </Side>

      {/* in the notch: the saved selections at their ten places */}
      <div className="absolute bottom-full z-10 flex items-end gap-2" data-hud-part="groups" style={{ left: HUD.left + 8, right: HUD.right + 8 }}>
        <Groups groups={groups} selection={selection} tickets={everywhere?.tickets ?? tickets} machines={everywhere?.machines ?? layout?.machines ?? []} onGroup={onGroup} />
      </div>
      {/* on the top edges of the two side blocks: the Filters tab over the minimap, the strip over the command card */}
      {tab && <div className="absolute z-10" data-hud-part="tab" style={{ left: 12, bottom: HUD.mid + HUD.step }}>{tab}</div>}
      {strip && <div className="absolute z-10" data-hud-part="strip" style={{ right: 12, bottom: HUD.mid + HUD.step }}>{strip}</div>}

      {/* the middle: what is selected, and its portrait against the command card */}
      <div data-hud-part="mid" className={cn('@container absolute inset-y-0 flex gap-2 bg-[var(--theme-bg-surface)] p-2', floor ? 'border-t-2' : 'border-t')} style={{ left: HUD.left, right: HUD.right, borderColor: floor?.color ?? EDGE, backgroundImage: SHEEN }}>
        <div className={cn(box, 'flex min-w-0 flex-1 p-2')}>
          <div className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden">
            {ticket ? (
              <>
                <div className="flex-none truncate text-sm font-semibold text-[var(--theme-text-primary)]"><span className="mr-1.5 font-mono text-xs font-normal text-[var(--theme-text-muted)]">{refOf(ticket.info)}</span>{ticket.info?.title ?? ticket.ticketId}</div>
                <div className={cn('truncate text-xs', needsHuman(ticket) ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-secondary)]')}>
                  {elsewhere?.floor && <span className="mr-1.5 rounded border px-1 font-mono text-[10px] font-bold" title="On another floor: the portrait flies there" style={{ color: elsewhere.floor.color, borderColor: `color-mix(in srgb, ${elsewhere.floor.color} 55%, transparent)` }}>{elsewhere.floor.n} {elsewhere.floor.name}</span>}
                  {standsAt(ticket)} {PHASE[ticket.phase]}{ticket.note ? ` · ${ticket.note}` : ''}</div>
                {ticket.item ? (
                  <div className="flex flex-wrap gap-x-3">
                    <Stat label="from" value={ticket.item.author || '?'} />
                    <Stat label="messages" value={ticket.item.messages} />
                    {now && <Stat label="last one" value={`${span(since(ticket.item.lastActivityAt, now))} ago`} />}
                  </div>
                ) : <TicketGlyphs info={ticket.info} words className="text-[11px] text-[var(--theme-text-secondary)]" />}
                <div className="flex flex-wrap gap-x-3">
                  {ticket.info && !ticket.item && <Stat label="board" value={boards.find((b) => b.id === ticket.info!.boardId)?.name ?? '?'} />}
                  {!ticket.item && <Stat label="status" value={ticket.info?.status ?? '?'} />}
                  {now && <Stat label="here for" value={span(since(ticket.since, now))} />}
                  {now && ticket.handedAt && <Stat label="on the floor for" value={span(since(ticket.handedAt, now))} />}
                  {ticket.outcome && <Stat label="last outcome" value={ticket.outcome} />}
                </div>
                {ticket.info && ticket.info.tags.length > 0 && <div className="flex gap-1 overflow-hidden">{ticket.info.tags.slice(0, 6).map((tag) => <span key={tag} className="flex-none rounded border border-[var(--theme-border-input)] px-1 text-[10px] text-[var(--theme-text-secondary)]">{tag}</span>)}</div>}
              </>
            ) : machine && view ? (
              <>
                <div className="flex-none truncate text-sm font-semibold text-[var(--theme-text-primary)]">{machine.name || (machine.kind === 'label' ? machine.text : machineKind(machine))}</div>
                <div className="truncate text-xs text-[var(--theme-text-secondary)]">{machineSub(machine, view, (id) => boards.find((b) => b.id === id)?.name ?? 'a board', far)}</div>
                {(machine.kind === 'station' || machine.kind === 'zone') && (
                  <div className="flex flex-wrap gap-x-3" aria-label="Settings">
                    {machine.kind === 'station' && RUNS.includes(machine.exec) && <Stat label="switch" value={machine.off ? 'stopped' : 'running'} tone={machine.off ? 'danger' : 'success'} />}
                    {machine.kind === 'station' && machine.exec === 'agent' && <Stat label="model" value={machine.model || personas.find((q) => q.name === machine.ref)?.model || "the persona's own"} />}
                    {machine.kind === 'station' && machine.exec === 'agent' && <Stat label="mode" value={machine.mode ?? 'edit'} />}
                    <Stat label="inside" value={machine.kind === 'station' ? `${inside.length}/${machine.cap}` : inside.length} />
                    <Stat label="waiting for you" value={inside.filter((t) => needsHuman(t)).length} />
                    {machine.kind === 'station' && machine.exec !== 'native' && machine.exec !== 'human_gate' && <Stat label="outcomes" value={machine.outcomes.join(' / ')} />}
                    <Stat label="leaves by" value={`${view.takersOf(machine).length} arm(s)`} tone={view.takersOf(machine).length || (machine.kind === 'zone' && machine.inbound) ? undefined : 'danger'} />
                  </div>
                )}
                {machine.kind === 'station' && machine.exec !== 'native' && (stats ? <Did q={stats.machines.find((q) => q.machineId === machine.id) ?? null} gate={machine.exec === 'human_gate'} period={period} /> : null)}
                <Wire tickets={inside} onSelect={onSelect} />
              </>
            ) : picked ? (
              <>
                <div className="flex-none truncate text-sm font-semibold text-[var(--theme-text-primary)]">{picked.length} tickets selected</div>
                <div className="flex flex-wrap gap-x-3">
                  <Stat label="waiting for you" value={picked.filter((t) => needsHuman(t)).length} tone={picked.some((t) => needsHuman(t)) ? 'warning' : undefined} />
                  <Stat label="running" value={picked.filter((t) => t.phase === 'running').length} />
                  <Stat label="in a zone" value={picked.filter((t) => t.phase === 'zone').length} />
                  <Stat label="on their way" value={picked.filter((t) => t.phase === 'belt' || t.phase === 'arm').length} />
                </div>
                <Units units={picked.map(ticketUnit)} onPick={(id, shift) => onSelect(shift ? ticketsSel(picked.map((t) => t.ticketId).filter((q) => q !== id)) : { ticket: id })} />
              </>
            ) : (
              !many && !building ? (
              <>
                <FloorSheet floor={floor} title={title} hint={hint} tickets={tickets.length} snapshot={snapshot} week={week} />
                <Wire tickets={waiting} onSelect={onSelect} row />
              </>
              ) : <>
                <div className="flex-none truncate text-sm font-semibold text-[var(--theme-text-primary)]">{many ? `${many} machines selected` : title}</div>
                <div className="line-clamp-2 flex-none text-xs text-[var(--theme-text-secondary)]" title={many ? undefined : hint}>{many ? 'Drag one of them to move them all. Delete removes them. Click one below to keep only it.' : hint}</div>
                <div className="flex flex-wrap gap-x-3"><Stat label="tickets" value={tickets.length} /><Stat label="running" value={`${snapshot?.running ?? 0}/${snapshot?.floor.settings.maxConcurrentRuns ?? 0}`} /><Stat label="runs this hour" value={`${snapshot?.runsLastHour ?? 0}/${snapshot?.floor.settings.maxRunsPerHour ?? 0}`} /><Stat label="waiting for you" value={waiting.length} tone={waiting.length ? 'warning' : undefined} /></div>
                {!many && stats && (
                  <div className="flex flex-wrap gap-x-3" aria-label="What the floor did">
                    <span className="text-[11px] text-[var(--theme-text-faint)]">{period}</span>
                    <Stat label="shipped" value={stats.totals.shipped} /><Stat label="lead time" value={span(stats.totals.avgLeadMs)} /><Stat label="runs" value={stats.totals.runs} />
                    <Stat label="failed" value={stats.totals.failed} tone={stats.totals.failed ? 'danger' : undefined} /><Stat label="cost" value={money(stats.totals.costUsd)} /><Stat label="human wait" value={span(stats.totals.humanMs)} />
                  </div>
                )}
                {many ? <Units units={pickedMachines.map(machineUnit)} onPick={(id, shift) => onSelect(shift ? machinesSel(pickedMachines.map((m) => m.id).filter((q) => q !== id)) : { machine: id })} /> : <Wire tickets={waiting} onSelect={onSelect} />}
              </>
            )}
          </div>
        </div>
        {/* the portrait of what is selected is a way to it: a click flies the camera there */}
        {onFocus && (avatar.kind === 'ticket' || avatar.kind === 'machine' || avatar.kind === 'many') ? (
          <button type="button" onClick={onFocus} title="Fly to it" aria-label="Fly the camera to the selection"
            className="hidden w-[132px] flex-none cursor-zoom-in rounded-lg transition-transform hover:brightness-110 active:scale-[0.98] @[430px]:block">
            <FactoryAvatar of={avatar} className="fx-screen h-full w-full" />
          </button>
        ) : <FactoryAvatar of={avatar} className="fx-screen hidden w-[132px] flex-none @[430px]:block" />}
      </div>

      <Side side="right" edge={floor?.color}>
        {/* command card: five by three, one menu at a time; a command's key is its place on the keyboard */}
        <div className="flex h-full flex-col gap-1">
          {/* the head of the card takes the room over the grid, under the cut corner: where one is, in the middle and large; the keyboard read, aside */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center">
            <span className="max-w-full truncate text-[12.5px] font-medium uppercase tracking-[0.14em] text-[var(--theme-text-muted)]" aria-label="Menu">{trail.map((t, i) => <span key={i} className={i === trail.length - 1 ? 'font-bold text-[var(--theme-text-primary)]' : undefined}>{i > 0 && <span className="mx-1.5" aria-hidden="true">›</span>}{t}</span>)}</span>
            <button type="button" onClick={keys.flip} aria-label={`Keyboard: ${keys.name}`} title={`The keys of the card follow your keyboard, read as ${keys.name}${keys.forced ? ' because you said so' : ''}. Click ${keys.forced ? 'to let Fleex find out again' : 'if it is the other one'}.`}
              className={cn('absolute bottom-0 right-0 rounded px-1 font-mono text-[9px] uppercase tracking-wider text-[var(--theme-text-faint)] hover:text-[var(--theme-text-primary)]', keys.forced && 'text-[var(--theme-text-secondary)] underline')}>{keys.name}</button>
          </div>
          <div className="grid grid-cols-5 gap-1.5" role="toolbar" aria-label="Factory commands">
            {Array.from({ length: SLOTS }, (_, i) => {
              const c = menu.slots[i];
              return c ? <Tile key={`${i}-${c.id}`} c={c} slot={i} slotKey={keys.labels[i] ?? ''} onRun={onRun} /> : <EmptySlot key={i} slotKey={keys.labels[i] ?? ''} />;
            })}
          </div>
        </div>
      </Side>
    </div>
  );
}
