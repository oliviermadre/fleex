import { tapeShape } from './FactoryBuildFrame';
import type { HudShape } from './hudShape';

/** How wide the filter's edge is, and its dashes along the view's edges: 6px of accent, 4px of floor. */
export const FILTER_EDGE = 2;
const DASH = 6, GAP = 4;
/* stripes at 45° cut a thin ring into dashes on all four sides alike; measured across, a period is √2 shorter than along an edge */
const across = (n: number) => `${Math.round((n / Math.SQRT2) * 100) / 100}px`;
const DASHES = `repeating-linear-gradient(45deg, var(--theme-accent) 0 ${across(DASH)}, transparent ${across(DASH)} ${across(DASH + GAP)})`;

/**
 * A filter is on: a dashed line in the accent colour all round the view, as the build tape is, so faded tickets never
 * look faded for no reason. It follows the console's contour while the console is shown (`hud`), and is a plain frame
 * when it is put away. Nothing here takes the pointer: the floor's edges are worked on as before.
 */
export function FactoryFilterEdge({ hud }: { hud: HudShape | null }) {
  return <div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden="true" data-filter-edge={hud ? 'contour' : 'frame'} style={{ background: DASHES, clipPath: tapeShape(hud, FILTER_EDGE) }} />;
}

/**
 * Whether a press outside the Filters popup should close it: not when it lands on the banner, whose ✕ clears the
 * filter the popup is showing — the popup stays open, as it does for its own Clear.
 */
export function outsideFilterBanner(event: MouseEvent): boolean {
  return !(event.target instanceof Element && event.target.closest('[data-filter-banner]'));
}

/**
 * The banner of a filter that is on: what it keeps, how many tickets it fades, and ✕ to show every ticket again. The
 * criteria hold on one line; past it they end in "…", the whole of them in the banner's title. The count and ✕ never
 * shrink.
 */
export function FactoryFilterBanner({ summary, faded, onClear }: { summary: string; faded: number; onClear: () => void }) {
  return (
    <div className="pointer-events-auto flex min-w-0 max-w-[min(560px,100%)] items-center gap-2 rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] px-2.5 py-1.5 text-[11px] shadow-lg"
      role="status" aria-live="polite" title={`Filter: ${summary}`} data-filter-banner="">
      <b className="flex-none font-mono font-bold tracking-wider text-[var(--theme-accent)]">FILTER</b>
      <span className="flex-none text-[var(--theme-text-secondary)]">·</span>
      <span className="min-w-0 truncate text-[var(--theme-text-primary)]">{summary}</span>
      <span className="flex-none text-[var(--theme-text-secondary)]">·</span>
      <span className="flex-none whitespace-nowrap text-[var(--theme-text-secondary)]"><span className="tabular-nums">{faded}</span> faded</span>
      <span className="flex-none text-[var(--theme-text-secondary)]">·</span>
      <button type="button" className="flex-none rounded px-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]" onClick={onClear} aria-label="Clear filters" title="Show every ticket again">✕</button>
    </div>
  );
}
