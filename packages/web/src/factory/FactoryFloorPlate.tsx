import { SHEEN } from './FactoryConsole';
import { shadowInk, useLightTheme } from './FactoryHudShadow';
import type { FloorView } from './floors';

/** The tab's height (its line included), and how much is cut off its two lower corners: the console's cut, to its size. */
export const FLOOR_NOTCH = { height: 38, cut: 14 } as const;

/** The tab's outline: flush with the top of the view, its two lower corners cut, as the console's side blocks are. */
export function floorNotchShape(cut: number = FLOOR_NOTCH.cut): string {
  return `polygon(0 0, 100% 0, 100% calc(100% - ${cut}px), calc(100% - ${cut}px) 100%, ${cut}px 100%, 0 calc(100% - ${cut}px))`;
}

/**
 * The floor shown, named on a tab hung from the top edge of the view, in the middle: part of the frame, as the console
 * is at the foot. Its name, centred, and behind it its place from the ground up, stamped very large in the floor's
 * colour and cut off by the tab's edges: what the floor carries is told elsewhere (the counters, the needs, the rail).
 * Its line runs down its sides and along its cut foot in the floor's colour, as the console's side blocks do. It is
 * the only place the name is written. Part of the frame, it does nothing on a click: the Floor menu is on the command
 * card, PgUp, PgDn and O. Shown only for a factory that has several floors.
 */
export function FactoryFloorPlate({ floor, count }: {
  floor: FloorView;
  /** How many floors the factory has. */
  count: number;
}) {
  const light = useLightTheme(), clip = floorNotchShape();
  return (
    <div className="absolute left-1/2 top-0 z-[6] flex min-w-[min(260px,calc(100%-620px))] max-w-[min(440px,calc(100%-620px))] -translate-x-1/2" style={{ height: FLOOR_NOTCH.height }} data-floor-notch="">
      {/* the shadow it casts on the floor, as the console's (`FactoryHudShadow.tsx`): one still shape, blurred once */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{ filter: `blur(${light ? 8 : 10}px)`, opacity: light ? 0.45 : 0.9, transform: 'translateY(5px)' }}>
        <div className="absolute inset-0" style={{ clipPath: clip, background: shadowInk(floor.color) }} />
      </div>
      {/* the line along its edge is the tab itself, in the floor's colour, under a copy of it two pixels smaller (no line on top) */}
      <div role="group" title={`Floor ${floor.n} of ${count}: PgUp and PgDn go up and down, O shows them all`}
        aria-label={`Floor ${floor.n} of ${count}, ${floor.name}`} data-edge={floor.color}
        className="relative flex min-w-0 max-w-full flex-1" style={{ clipPath: clip, background: floor.color }}>
        <span className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-[var(--theme-bg-surface)]"
          style={{ margin: '0 2px 2px', paddingInline: FLOOR_NOTCH.cut + 24 - 2, clipPath: floorNotchShape(FLOOR_NOTCH.cut - 1), backgroundImage: SHEEN }}>
          {/* the stamp: the floor's place, far too big for the tab, so the tab's edges cut it */}
          <span aria-hidden="true" data-floor-stamp="" className="pointer-events-none absolute left-1/2 top-1/2 select-none font-sans text-[48px] font-black italic leading-none tracking-tighter"
            style={{ color: floor.color, WebkitTextStroke: `2px ${floor.color}`, opacity: light ? 0.22 : 0.27, transform: 'translate(-50%, -50%) rotate(-8deg)' }}>{floor.n}</span>
          {/* lit from its foot in the floor's colour, a pilot light before its name: the plate of a machine that is on */}
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-[14px]" style={{ background: `linear-gradient(to top, color-mix(in srgb, ${floor.color} 26%, transparent), transparent)` }} />
          <span className="relative flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="fx-led h-[7px] w-[7px] flex-none" style={{ borderRadius: '50%', background: floor.color, ['--led' as string]: floor.color }} />
            <b className="relative min-w-0 truncate text-center text-[14px] font-semibold text-[var(--theme-text-primary)] [text-shadow:0_1px_0_var(--theme-bg-base)]">{floor.name}</b>
          </span>
        </span>
      </div>
    </div>
  );
}
