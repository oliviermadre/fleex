import { SHEEN } from './FactoryConsole';
import { useLightTheme } from './FactoryHudShadow';
import type { FloorView } from './floors';
import { PulseLine } from './PulseLine';

/** The tab's height (its line included), and how much is cut off its two lower corners: the console's cut, to its size. */
export const FLOOR_NOTCH = { height: 38, cut: 14 } as const;

/** The tab's outline: flush with the top of the view, its two lower corners cut, as the console's side blocks are. */
export function floorNotchShape(cut: number = FLOOR_NOTCH.cut): string {
  return `polygon(0 0, 100% 0, 100% calc(100% - ${cut}px), calc(100% - ${cut}px) 100%, ${cut}px 100%, 0 calc(100% - ${cut}px))`;
}

/**
 * The floor shown, named on a tab hung from the top edge of the view, in the middle: part of the frame, as the console
 * is at the foot. Its place from the ground up and its name, nothing more: what the floor carries is told elsewhere
 * (the counters, the needs, the rail). Its line runs down its sides and along its cut foot in the floor's colour, as
 * the console's side blocks do. It is the only place the name is written. Under the name, the floor's pulse: its runs
 * of the last hour by slices of 5 minutes, in its colour, flat and faint when nothing ran. A click opens the Floor menu
 * of the command card. Shown only for a factory that has several floors.
 */
export function FactoryFloorPlate({ floor, count, onOpen, pulse }: {
  floor: FloorView;
  /** How many floors the factory has. */
  count: number;
  onOpen: () => void;
  /** The floor's runs over the last hour, by slices of 5 minutes, the oldest first (`FactorySnapshot.runPulse`); absent from an older server. */
  pulse?: readonly number[];
}) {
  const light = useLightTheme(), clip = floorNotchShape(), runs = (pulse ?? []).reduce((a, b) => a + b, 0);
  return (
    <div className="absolute left-1/2 top-0 z-[6] flex max-w-[min(440px,calc(100%-620px))] -translate-x-1/2" style={{ height: FLOOR_NOTCH.height }} data-floor-notch="">
      {/* the shadow it casts on the floor, as the console's (`FactoryHudShadow.tsx`): one still shape, blurred once */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{ filter: `blur(${light ? 8 : 10}px)`, opacity: light ? 0.32 : 0.9, transform: 'translateY(5px)' }}>
        <div className="absolute inset-0 bg-black" style={{ clipPath: clip }} />
      </div>
      {/* the line along its edge is the tab itself, in the floor's colour, under a copy of it two pixels smaller (no line on top) */}
      <button type="button" onClick={onOpen} title={`Floor ${floor.n} of ${count}: PgUp and PgDn go up and down, O shows them all. Click for the Floor menu · ${runs} run${runs === 1 ? '' : 's'} in the last hour`}
        aria-label={`Floor ${floor.n}, ${floor.name}: open the Floor menu`} data-edge={floor.color}
        className="group relative flex min-w-0 max-w-full outline-none" style={{ clipPath: clip, background: floor.color }}>
        <span className="flex min-w-0 flex-col justify-center bg-[var(--theme-bg-surface)] transition-colors group-hover:bg-[color-mix(in_srgb,var(--theme-bg-surface)_90%,var(--theme-text-primary))] group-focus-visible:bg-[color-mix(in_srgb,var(--theme-bg-surface)_84%,var(--theme-text-primary))]"
          style={{ margin: '0 2px 2px', paddingInline: FLOOR_NOTCH.cut + 24 - 2, clipPath: floorNotchShape(FLOOR_NOTCH.cut - 1), backgroundImage: SHEEN }}>
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex-none font-mono text-[11px] text-[var(--theme-text-muted)]">{floor.n}</span>
            <b className="min-w-0 truncate text-[13px] font-semibold text-[var(--theme-text-primary)]">{floor.name}</b>
          </span>
          <PulseLine values={pulse} color={floor.color} width="fill" height={6} label={`${runs} run${runs === 1 ? '' : 's'} in the last hour`} className="mt-0.5 block" />
        </span>
      </button>
    </div>
  );
}
