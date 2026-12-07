/**
 * The logos plastered on the boxes of the 3D floor once their machines are plain volumes (`zoomLevel.ts`: working and
 * map): what a box is, told at a glance, as the flat Fleex skin tells it. Line drawings in a 24-unit box, stroked;
 * which box gets which is `signs.ts`' `logoOf`. No three.js: the 3D skin paints them on a texture.
 */

/** The pictograms of the kinds of machine (as `machineArt.ts` draws them), stroked in a 24-unit box. */
export const ICONS: Record<string, string[]> = {
  desk: ['M3 5h18v11H3z', 'M9 20h6', 'M12 16v4'],
  intake: ['M12 3v10', 'M8 9l4 4 4-4', 'M4 14v5h16v-5'],
  webhook: ['M13 2L4 14h7l-1 8 9-12h-7z'],
  scheduler: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M12 7v5l3 2'],
  jev: ['M5 4.500h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9.500L6 16.500V13.500H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z', 'M8.300 7.600a1.800 1.800 0 1 1 2.600 1.600c-.600.300-.900.700-.900 1.300', 'M10 12.300v.100', 'M17 17h4', 'M14.500 20.500h6.500'],
  split: ['M3 8.5h6.5v7H3z', 'M9.5 12h3', 'M12.5 5.500v13', 'M12.5 5.500h2.500', 'M12.5 12h2.500', 'M12.5 18.5h2.500', 'M15 3.500h6v4h-6z', 'M15 10h6v4h-6z', 'M15 16.5h6v4h-6z'],
  script: ['M4.500 5h15a1.500 1.500 0 0 1 1.500 1.500v11a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500v-11A1.500 1.500 0 0 1 4.500 5z', 'M7.500 9.500l3 2.500-3 2.500', 'M12.500 15h4'],
  agent: ['M7.5 8h9a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.500v-6A2.5 2.5 0 0 1 7.500 8z', 'M12 8V4.600', 'M11 3.600a1 1 0 1 0 2 0a1 1 0 1 0-2 0', 'M8.400 13a.9.9 0 1 0 1.800 0a.9.9 0 1 0-1.800 0', 'M13.800 13a.9.9 0 1 0 1.800 0a.9.9 0 1 0-1.800 0', 'M9.500 16.200h5', 'M2.500 12v3', 'M21.500 12v3'],
  skill: ['M14.700 6.300a4 4 0 0 0-5.200 5.200L4 17v3h3l5.500-5.500a4 4 0 0 0 5.200-5.200l-2.600 2.600-2.300-.7-.7-2.300z'],
  panel: ['M5 9a2.400 2.400 0 1 0 4.800 0A2.400 2.400 0 1 0 5 9', 'M14.200 9a2.400 2.400 0 1 0 4.800 0a2.400 2.400 0 1 0-4.800 0', 'M9.600 16a2.400 2.400 0 1 0 4.800 0a2.400 2.400 0 1 0-4.800 0'],
  dispatch: ['M3 12h7', 'M10 12l4-6h6', 'M10 12h10', 'M10 12l4 6h6'],
  human_gate: ['M12 3l7 3v5.200c0 4.300-2.900 7.300-7 8.800-4.100-1.500-7-4.500-7-8.800V6z', 'M8.800 12l2.300 2.300 4.200-4.400'],
  native: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M8 12.200l2.800 2.800 5.200-5.600'],
};

const RING = 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18';
const dot = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/** Every logo: its strokes, and a slant (a rubber stamp comes down askew). */
export const LOGOS: Record<string, { paths: string[]; turn?: number }> = {
  agent: { paths: ICONS.agent! },
  skill: { paths: ICONS.skill! },
  script: { paths: ICONS.script! },
  dispatch: { paths: ICONS.dispatch! },
  split: { paths: ICONS.split! },
  jev: { paths: ICONS.jev! },
  desk: { paths: ICONS.desk! },
  intake: { paths: ICONS.intake! },
  webhook: { paths: ICONS.webhook! },
  scheduler: { paths: ICONS.scheduler! },
  /* three heads and their shoulders: a panel judges together */
  panel: { paths: [dot(6, 8.5, 2.3), dot(18, 8.5, 2.3), dot(12, 11.5, 2.5), 'M2 18.5a4 4 0 0 1 7.5-1.5', 'M22 18.5a4 4 0 0 0-7.5-1.5', 'M6.5 21.5a5.5 5.5 0 0 1 11 0'] },
  crown: { paths: ['M4 18h16', 'M4 18L3 8l5 4 4-7 4 7 5-4-1 10', dot(12, 14, 1)] },
  tag: { paths: ['M12.5 3.5H4v8.5l9 9 8.5-8.5z', dot(8, 7.5, 1.4)] },
  stamp: { paths: [RING, 'M12 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14', 'M8.5 12.2l2.5 2.5 4.6-4.8'], turn: -0.21 },
  check: { paths: [RING, 'M7.5 12.5l3 3 6-6.5'] },
  bin: { paths: ['M4 7h16', 'M9.5 7V4.5h5V7', 'M6 7l1.2 13h9.6L18 7', 'M10 11v6', 'M14 11v6'] },
  port: { paths: ['M12 3c4 0 6 4 6 9s-2 9-6 9-6-4-6-9 2-9 6-9z', 'M2 12h8', 'M7 9l3 3-3 3'] },
  github: { paths: ['M6 3.5v11', dot(6, 18, 2.5), dot(18, 6, 2.5), 'M18 8.5c0 5-5.5 6-11 7.5'] },
};

/** A logo, centred on x, y in a square of `side`, stroked in `ink`. */
export function drawLogo(g: CanvasRenderingContext2D, key: string, x: number, y: number, side: number, ink: string, lw = 2): void {
  const l = LOGOS[key]; if (!l) return;
  g.save(); g.translate(x, y); if (l.turn) g.rotate(l.turn); g.scale(side / 24, side / 24); g.translate(-12, -12);
  g.strokeStyle = ink; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const p of l.paths) g.stroke(new Path2D(p));
  g.restore();
}
