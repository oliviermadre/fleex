import { cn } from '../lib/cn';
import { floorLine, type FloorView } from './floors';

/**
 * The floor shown, named on a plate at the top of the floor, in the middle: its place from the ground up, its name in
 * its colour, and what it carries. It is the only place the name is written: nothing is painted on the floor itself.
 * A click opens the Floor menu of the command card. Shown only for a factory that has several floors.
 */
export function FactoryFloorPlate({ floor, count, low, onOpen }: {
  floor: FloorView;
  /** How many floors the factory has. */
  count: number;
  /** A banner holds the top of the floor (the stop, a notice): the plate stands under it. */
  low?: boolean;
  onOpen: () => void;
}) {
  return (
    <button type="button" onClick={onOpen} title={`Floor ${floor.n} of ${count}: PgUp and PgDn go up and down, O shows them all. Click for the Floor menu`}
      className={cn('absolute left-1/2 z-[6] flex max-w-[min(440px,calc(100%-620px))] -translate-x-1/2 items-center gap-2 rounded-full border bg-[color-mix(in_srgb,var(--theme-bg-base)_94%,transparent)] py-1 pl-1.5 pr-3 shadow-md', low ? 'top-[58px]' : 'top-2.5')}
      style={{ borderColor: `color-mix(in srgb, ${floor.color} 70%, var(--theme-border-input))` }} aria-label={`Floor ${floor.n}, ${floor.name}: open the Floor menu`}>
      <span className="grid h-[22px] min-w-[22px] flex-none place-items-center rounded-full px-1 font-mono text-[11px] font-bold text-[var(--theme-bg-base)]" style={{ background: floor.color }}>{floor.n}</span>
      <b className="min-w-0 truncate text-[13px] font-semibold text-[var(--theme-text-primary)]">{floor.name}</b>
      <span className={cn('flex-none whitespace-nowrap font-mono text-[10.5px]', floor.needs ? 'text-[var(--theme-warning)]' : 'text-[var(--theme-text-muted)]')}>{floorLine(floor)}</span>
    </button>
  );
}
