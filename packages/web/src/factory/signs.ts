/**
 * What the standing sign of a box says at the working level of the 3D skin (`zoomLevel.ts`): its kind (the painter
 * picks the icon from it), a name, the colour it is painted in, and for a zone how many tickets it holds. No three.js.
 */
import { GITHUB_COLOR } from './githubIntake';
import { SOURCE_COLORS } from './items';
import { DESK_COLOR, SCHEDULER_COLOR } from './machineArt';
import type { BoxView, DockView } from './scene';
import { EXEC, KIND_WORD } from './skins/three/words';
import { exitStatus, type ExitSpec, type MachineSpec } from './types';
import { WEBHOOK_COLOR } from './webhook';

export interface Sign { kind: string; text: string; color: string; count: number | null }

/** A dock's accent: a desk's, a webhook's, GitHub's, a scheduler's, or its source's. */
export function dockColor(m: DockView['m']): string {
  return m.kind === 'desk' ? DESK_COLOR : m.kind === 'webhook' ? WEBHOOK_COLOR : m.kind === 'github' ? GITHUB_COLOR : m.kind === 'scheduler' ? SCHEDULER_COLOR : SOURCE_COLORS[m.source] ?? '#c56cf0';
}

const nameOf = (m: MachineSpec): string => ('name' in m && typeof m.name === 'string' ? m.name : '') || '';

/** The standing sign of a box at the working level; null for what has none (a label). */
export function signOf(v: BoxView): Sign | null {
  const name = nameOf(v.m);
  switch (v.kind) {
    case 'station': return { kind: v.m.exec, text: name || (KIND_WORD[v.m.exec] ?? v.m.exec.toUpperCase()), color: EXEC[v.m.exec] ?? EXEC.agent!, count: null };
    case 'status': return { kind: 'status', text: name || (v.m.sets ? `SET ${String(v.m.sets).toUpperCase().replace(/_/g, ' ')}` : 'SET STATUS'), color: EXEC.native!, count: null };
    case 'zone': return { kind: 'zone', text: name || 'Zone', color: v.m.inbound ? '#2fbf65' : v.m.needsYou ? '#f5a524' : '#4f9cf5', count: v.stock };
    case 'dock': return { kind: v.m.kind, text: name || (v.m.kind === 'intake' ? v.m.source.toUpperCase() : v.m.kind.toUpperCase()), color: dockColor(v.m), count: null };
    case 'exit': return { kind: 'exit', text: name || 'Exit', color: exitStatus(v.m as ExitSpec) === 'cancelled' ? '#9aa3ad' : '#2fbf65', count: null };
    case 'port': return { kind: 'port', text: v.dep && v.line ? v.line : v.name, color: v.color, count: null };
    default: return null;
  }
}

/** WCAG contrast of white text over `hex` (#rrggbb): 1 (none) to 21. */
export function contrastWithWhite(hex: string): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 1.05 / (0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05);
}

/**
 * The background a sign is painted on so its white text reads (4.5:1, WCAG AA): the kind's colour, darkened only as
 * far as needed, hue kept (a human gate's yellow turns ochre, a departure's cyan teal).
 */
export function signBg(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let k = 1; k > 0; k -= 0.02) {
    const out = '#' + [r!, g!, b!].map((c) => Math.round(c * k).toString(16).padStart(2, '0')).join('');
    if (contrastWithWhite(out) >= 4.5) return out;
  }
  return '#000000';
}

/**
 * The logo plastered on a box at the working level and the map (`logos.ts`): a station's kind (a gate is a stamp, a
 * set-status a tag, a chief a crown), a dock's, an exit's check or bin, a teleporter's portal; none for a zone, whose
 * count and tickets say what it is.
 */
export function logoOf(v: BoxView): string | null {
  switch (v.kind) {
    case 'station': return v.m.exec === 'human_gate' ? 'stamp' : v.m.exec === 'native' ? 'tag' : (v.m.exec as string) === 'chief' ? 'crown' : v.m.exec;
    case 'status': return 'tag';
    case 'dock': return v.m.kind;
    case 'exit': return exitStatus(v.m as ExitSpec) === 'cancelled' ? 'bin' : 'check';
    case 'port': return 'port';
    default: return null;
  }
}


const lum = (hex: string): number => {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** WCAG contrast between two colours (#rrggbb): 1 to 21. */
export function contrast(a: string, b: string): number { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

/**
 * The ink of a logo drawn straight on a block of colour `surface`: white where it stands out (3:1, what a graphic
 * needs), else the block's own colour darkened until it does.
 */
export function logoInk(surface: string): string {
  if (contrast('#ffffff', surface) >= 3) return '#ffffff';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(surface.slice(i, i + 2), 16));
  for (let k = 0.6; k > 0; k -= 0.05) {
    const out = '#' + [r!, g!, b!].map((c) => Math.round(c * k).toString(16).padStart(2, '0')).join('');
    if (contrast(out, surface) >= 3.5) return out;
  }
  return '#18181b';
}
