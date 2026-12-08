/**
 * A thin line of activity: values over time, the oldest first, scaled to the largest of them. In `color` when anything
 * happened, flat and faint when nothing did (or when nothing is known). The floor sheet (S4) draws its week of
 * shipments with it, the floor's tab (S8) its last hour of runs.
 */

/** The line's path in a box of `w` by `h`, a stroke `sw` thick kept inside it: flat along the bottom when every value is 0. */
export function pulsePath(values: readonly number[] | null | undefined, w: number, h: number, sw = 1.5): string {
  const v = values && values.length ? values : [0, 0], n = Math.max(2, v.length), max = Math.max(0, ...v), pad = sw / 2;
  const at = (i: number) => (i / (n - 1)) * w, y = (x: number) => (max > 0 ? h - pad - (x / max) * (h - sw) : h - pad);
  const pts = v.length === 1 ? [v[0]!, v[0]!] : v;
  return pts.map((x, i) => `${i ? 'L' : 'M'}${at(i).toFixed(2)},${y(x).toFixed(2)}`).join(' ');
}

/** True when the line has nothing to show: it is drawn flat and faint. */
export const isFlat = (values: readonly number[] | null | undefined): boolean => !values || values.every((x) => x <= 0);

export function PulseLine({ values, color, width, height, label, className }: {
  values: readonly number[] | null | undefined;
  color: string;
  /** In pixels; 'fill': as wide as what holds it (the line is stretched, its stroke kept as thick). */
  width: number | 'fill';
  height: number;
  /** What it says, for whoever cannot see it. */
  label: string;
  className?: string;
}) {
  const flat = isFlat(values), fill = width === 'fill', w = fill ? 100 : width;
  return (
    <svg width={fill ? '100%' : w} height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio={fill ? 'none' : undefined} role="img" aria-label={label} data-flat={flat || undefined} className={className}>
      <path d={pulsePath(values, w, height)} fill="none" stroke={flat ? 'var(--theme-text-faint)' : color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect={fill ? 'non-scaling-stroke' : undefined}
        className="transition-[d] duration-300 ease-out motion-reduce:transition-none" />
    </svg>
  );
}
