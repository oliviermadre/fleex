import { useState } from 'react';
import { PriorityIndicator } from '../components/tickets/PriorityIndicator';
import { ComplexityBadge } from '../components/tickets/ComplexityBadge';
import { cn } from '../lib/cn';
import { span } from './format';
import { complexityOf, priorityOf, TicketToken } from './FactoryTicketMeta';
import { NEED_LABEL, type Need } from './needs';
import { FIcon } from './icons';


const INK: Record<Need['kind'], string> = {
  decision: 'text-[var(--theme-warning)]', question: 'text-[var(--theme-warning)]', failed: 'text-[var(--theme-danger)]',
  aside: 'text-[var(--theme-accent)]', floor: 'text-[var(--theme-text-secondary)]', zone: 'text-[var(--theme-warning)]',
};
const BAR: Record<Need['kind'], string> = {
  decision: 'bg-[var(--theme-warning)]', question: 'bg-[var(--theme-warning)]', failed: 'bg-[var(--theme-danger)]',
  aside: 'bg-[var(--theme-accent)]', floor: 'bg-[var(--theme-text-muted)]', zone: 'bg-[var(--theme-warning)]',
};

/**
 * The tickets that wait for someone, top-left over the floor, the way a party's frames sit over a game: what each
 * ticket is, where it stands and what it waits for, and for how long. Nothing else is listed here. A click selects
 * the ticket and shows its thread beside its machine; a double-click flies the camera down close onto it, from any
 * floor. The list never runs under the console: past the room it has, it scrolls. In a factory of several floors the list
 * is the whole factory's: each card says which floor its ticket is on, and a click on one of another floor goes there.
 */
/** A station that cannot run yet, and what it lacks ("no persona"); in a factory of several floors, the floor it stands on. */
export interface Unset { id: string; name: string; gap: string; floor?: Need['floor'] }

/** The floor a card's ticket or station is on: its number from the ground and its name, in its colour. */
function FloorChip({ floor }: { floor: NonNullable<Need['floor']> }) {
  return (
    <span className="max-w-[92px] flex-none truncate rounded border px-1 font-mono text-[9.5px] font-bold leading-[13px]" title={`Floor ${floor.n} · ${floor.name}`}
      style={{ color: floor.color, borderColor: `color-mix(in srgb, ${floor.color} 55%, transparent)`, background: `color-mix(in srgb, ${floor.color} 12%, transparent)` }}>
      {floor.n} {floor.name}
    </span>
  );
}

/** What a chip no longer shows, said on hover and to a screen reader: its number (an item, its title), where it waits, for what and since when. */
function needTitle(n: Need): string {
  const t = n.ticket, info = t.info, name = info ? (t.item ? info.title : `#${info.displayId} · ${info.title}`) : t.ticketId;
  return `${name} — ${n.where} · ${NEED_LABEL[n.kind]} · ${span(n.waitMs)}${n.floor ? ` · floor ${n.floor.n} ${n.floor.name}` : ''}`;
}
const unsetTitle = (u: Unset) => `${u.name} — not set up · ${u.gap}${u.floor ? ` · floor ${u.floor.n} ${u.floor.name}` : ''}`;

/* 72 px: border 2 + padding 8 + token 20 + gap 4 leave ~38 px, so `#9999` (~32 px in 10.5 px mono) is never cut. */
const CHIP = 'fx-key fx-key-sm flex h-[30px] w-[72px] flex-none items-center gap-1 rounded-lg border px-1 text-left bg-[color-mix(in_srgb,var(--theme-bg-base)_94%,transparent)]';
/** A card is a key: its skirt, its pressed halo and its light when selected are in the colour of what it waits for. */
const HUE: Record<Need['kind'], string> = {
  decision: 'var(--theme-warning)', question: 'var(--theme-warning)', failed: 'var(--theme-danger)',
  aside: 'var(--theme-accent)', floor: 'var(--theme-text-muted)', zone: 'var(--theme-warning)',
};
const keyOf = (hue: string) => ({ '--key-edge': `color-mix(in srgb, ${hue} 28%, var(--theme-border-input))`, '--key-halo': hue, '--lit': hue } as React.CSSProperties);

/*
 * The cards are nearly opaque, and blur nothing of what is behind them. They lie over the floor, which is painted
 * anew many times a second: a blur of what is behind (`backdrop-blur`) is worked out again for each card at each of
 * those frames. Measured on a real floor with eight cards, that alone was half of what the page's process spent
 * (12 % of a core against 5 %), for a frosted look that hardly showed.
 */
export function FactoryNeeds({ needs, unset = [], selected, shownFloor, onPick, onFocus, onPickMachine, below = 0, minimized = false, onToggleMinimized }: {
  needs: Need[]; unset?: Unset[]; selected: string | null; onPick: (ticketId: string) => void;
  /** A double-click on a card: the camera flies to its ticket, on whatever floor, and comes down close onto it. */
  onFocus: (ticketId: string) => void;
  /**
   * How much of the floor's foot is taken by what stands over it (the console's minimap block): the list stops above
   * it and scrolls, however many cards there are.
   */
  below?: number;
  /** The floor the page shows, in a factory of several: every card names its floor; one of another floor is selected all the same. */
  shownFloor?: string | null;
  /** A station that is not set up: select it, and open it on a second click. One of another floor: go there. */
  onPickMachine?: (machineId: string) => void;
  /**
   * Put down to a column of chips, to see the machines the cards cover: a ticket keeps its token and its number, an
   * item (not a ticket) and a station not set up their token alone. A chip is picked as its card is.
   */
  minimized?: boolean;
  /** The button beside the title, that puts the list down to chips or back to cards. Without it, no button. */
  onToggleMinimized?: () => void;
}) {
  const longest = Math.max(3_600_000, ...needs.map((n) => n.waitMs));
  /* a click selects, wherever the ticket is (the page stays on its floor); the second click of a double-click flies there instead */
  const click = (n: Need, detail: number) => { if (detail <= 1) onPick(n.ticket.ticketId); };
  const doubleClick = (n: Need) => onFocus(n.ticket.ticketId);
  const count = needs.length + unset.length;
  /* the list fades in after a switch only: shown as it was, it is as it always was */
  const [fade, setFade] = useState(false);
  return (
    <div className={cn('pointer-events-none absolute left-2.5 top-2.5 z-[5] flex flex-col gap-1', minimized ? 'w-max' : 'w-[272px]')} style={{ maxHeight: `calc(100% - ${20 + below}px)` }} aria-label="Needs you">
      <h2 className="flex items-center gap-2 pl-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-secondary)] [text-shadow:0_1px_2px_var(--theme-bg-base)]">
        {/* something waits: its pilot light is on */}
        {count > 0 && <span aria-hidden="true" className="fx-led h-1.5 w-1.5 flex-none rounded-full bg-[var(--theme-warning)]" style={{ '--led': 'var(--theme-warning)' } as React.CSSProperties} />}
        {/* put down, the title keeps its button and its count alone: no wider than the chips */}
        {!minimized && <>Needs you · {count}</>}
        {onToggleMinimized && <NeedsToggle minimized={minimized} onToggle={() => { setFade(true); onToggleMinimized(); }} />}
        {minimized && count}
        {!minimized && <span className="font-normal normal-case tracking-normal text-[var(--theme-text-muted)]" title="N goes to the next one, Shift+N to the one before"><kbd className="fx-readout rounded border border-[var(--theme-border-input)] bg-[var(--theme-bg-base)] px-1 font-mono">N</kbd> next</span>}
      </h2>
      {/* a window on the cards, 400px at most and never past the room the page leaves it: the cards keep their size and
          scroll in it (the wheel over them scrolls them, it does not zoom the floor). Built anew at each switch, it then
          fades in: its opacity only, never its width, which would lay the page out again at every frame */}
      <div key={minimized ? 'chips' : 'cards'} className={cn('pointer-events-auto flex max-h-[400px] min-h-0 flex-col gap-[7px] overflow-y-auto overscroll-contain pb-[6px] pl-px pr-0.5 pt-[2px] [scrollbar-width:thin]',
        fade && 'animate-[factory-needs-in_150ms_ease-out] motion-reduce:animate-none')} data-testid="needs-list">
        {minimized && needs.map((n) => {
          const t = n.ticket, info = t.info, label = needTitle(n);
          return (
            <button key={t.ticketId} type="button" onClick={(e) => click(n, e.detail)} onDoubleClick={() => doubleClick(n)} title={label} aria-label={label} style={keyOf(HUE[n.kind])}
              className={cn(CHIP, selected === t.ticketId ? 'fx-lit border-[var(--theme-text-primary)]' : 'border-[var(--theme-border-input)]')}>
              <TicketToken info={info ? { ...info, favorite: false } : null} size={20} />
              {/* a ticket keeps its number; an item, which is not a ticket, has none */}
              {info && !t.item && <span className="min-w-0 truncate font-mono text-[10.5px] text-[var(--theme-text-primary)]">#{info.displayId}</span>}
            </button>
          );
        })}
        {minimized && unset.map((u) => (
          <button key={u.id} type="button" onClick={() => onPickMachine?.(u.id)} title={unsetTitle(u)} aria-label={unsetTitle(u)} style={keyOf('var(--theme-warning)')}
            className={cn(CHIP, 'border-dashed border-[var(--theme-warning)]', selected === u.id && 'fx-lit border-solid')}>
            <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-[var(--theme-warning)] text-xs font-bold text-[var(--theme-bg-base)]" aria-hidden>!</span>
          </button>
        ))}
        {!minimized && needs.map((n) => {
          const t = n.ticket, info = t.info, on = selected === t.ticketId;
          return (
            <button
              key={t.ticketId} type="button" onClick={(e) => click(n, e.detail)} onDoubleClick={() => doubleClick(n)} title="Click to select, double-click to fly there" style={keyOf(HUE[n.kind])}
              className={cn('fx-key relative grid flex-none grid-cols-[30px_minmax(0,1fr)] items-center gap-x-2 overflow-hidden rounded-lg border px-2 pb-[7px] pt-1.5 text-left',
                'bg-[color-mix(in_srgb,var(--theme-bg-base)_94%,transparent)]', on ? 'fx-lit border-[var(--theme-text-primary)]' : 'border-[var(--theme-border-input)]')}>
              <span className="row-span-2"><TicketToken info={info ? { ...info, favorite: false } : null} size={26} /></span>
              <span className="flex min-w-0 items-center gap-1.5">
                <b className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--theme-text-primary)]">{info?.title ?? t.ticketId}</b>
                <PriorityIndicator priority={priorityOf(info)} />
                <ComplexityBadge complexity={complexityOf(info)} />
              </span>
              <span className="flex min-w-0 items-center gap-1 whitespace-nowrap text-[11px] text-[var(--theme-text-secondary)]">
                {/* in a factory of several floors: the floor it is on */}
                {n.floor && <FloorChip floor={n.floor} />}
                <span className="min-w-0 truncate">{n.where}</span><span className={INK[n.kind]}>· {NEED_LABEL[n.kind]}</span>
                <span className="ml-auto font-mono text-[10.5px] text-[var(--theme-text-muted)]">{span(n.waitMs)}</span>
              </span>
              <span className={cn('absolute bottom-0 left-0 h-[2.5px]', BAR[n.kind])} style={{ width: `${Math.max(6, Math.round((n.waitMs / longest) * 100))}%` }} />
            </button>
          );
        })}
        {!minimized && unset.map((u) => (
          <button key={u.id} type="button" onClick={() => onPickMachine?.(u.id)} title="Choose what it runs: until then it takes tickets in and starts nothing" style={keyOf('var(--theme-warning)')}
            className={cn('fx-key grid flex-none grid-cols-[30px_minmax(0,1fr)] items-center gap-x-2 rounded-lg border border-dashed px-2 py-1.5 text-left',
              'border-[var(--theme-warning)] bg-[color-mix(in_srgb,var(--theme-bg-base)_94%,transparent)]', selected === u.id && 'fx-lit border-solid')}>
            <span className="row-span-2 flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[var(--theme-warning)] text-sm font-bold text-[var(--theme-bg-base)]" aria-hidden>!</span>
            <b className="min-w-0 truncate text-xs font-semibold text-[var(--theme-text-primary)]">{u.name}</b>
            <span className="flex min-w-0 items-center gap-1 whitespace-nowrap text-[11px] text-[var(--theme-text-secondary)]">
              {u.floor && <FloorChip floor={u.floor} />}
              <span className="flex-none text-[var(--theme-warning)]">not set up</span><span className="min-w-0 truncate">· {u.gap}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The button beside the title: a chevron that points where the list goes, cards to chips or chips to cards. */
function NeedsToggle({ minimized, onToggle }: { minimized: boolean; onToggle: () => void }) {
  const label = minimized ? 'Expand Needs you' : 'Minimise Needs you';
  return (
    <button type="button" onClick={onToggle} aria-label={label} title={`${label} (Y)`} aria-expanded={!minimized}
      className="fx-key fx-key-sm pointer-events-auto grid h-[18px] w-[18px] flex-none place-items-center rounded border border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]">
      <FIcon name="back" size={12} className={minimized ? 'rotate-180' : undefined} />
    </button>
  );
}
