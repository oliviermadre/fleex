/**
 * The colours of a key of the deck, as the command card's tile wears them (`Tile` in `FactoryConsole.tsx`): the same
 * families, lit and unlit, written as CSS so the theme decides. A key of the deck has no CSS around it: each colour
 * is asked of the browser once (`resolveCss`) and written into the key's drawing as it came out.
 */
import { TONE_HUE, type Tone } from '../factory/menu';

export interface KeyColours {
  /** What the key stands on: seen through a translucent cap. */
  base: string;
  /** The cap. */
  bg: string;
  /** The icon and the label. */
  fg: string;
  /** The line round the cap; `transparent` for none. */
  border: string;
  /** The skirt seen under the cap. */
  edge: string;
}

const SURFACE = 'var(--theme-bg-surface)';

/** A key's colours, in CSS that the theme resolves. */
export function keyColours(tone: Tone = 'plain', active = false): KeyColours {
  const hue = TONE_HUE[tone];
  if (hue) {
    return active
      ? { base: SURFACE, bg: `var(--tint-${hue}-solid)`, fg: `var(--tint-${hue}-solid-fg)`, border: 'transparent', edge: `color-mix(in srgb, var(--tint-${hue}-solid) 62%, black)` }
      : { base: SURFACE, bg: `var(--tint-${hue}-bg)`, fg: `var(--tint-${hue}-text)`, border: `var(--tint-${hue}-border)`, edge: `color-mix(in srgb, var(--tint-${hue}-solid) 45%, var(--theme-bg-surface))` };
  }
  if (tone === 'go') return { base: SURFACE, bg: 'var(--theme-accent)', fg: 'var(--theme-accent-fg)', border: 'transparent', edge: 'var(--theme-accent-active)' };
  if (tone === 'back') return { base: SURFACE, bg: SURFACE, fg: 'var(--theme-text-secondary)', border: 'var(--theme-border-input)', edge: 'color-mix(in srgb, var(--theme-text-primary) 30%, var(--theme-bg-surface))' };
  return active
    ? { base: SURFACE, bg: 'var(--theme-text-primary)', fg: 'var(--theme-bg-base)', border: 'transparent', edge: 'color-mix(in srgb, var(--theme-text-primary) 62%, black)' }
    : { base: SURFACE, bg: 'var(--theme-bg-overlay)', fg: 'var(--theme-text-primary)', border: 'var(--theme-border-input)', edge: 'color-mix(in srgb, var(--theme-text-primary) 30%, var(--theme-bg-surface))' };
}

/** The colours of what is drawn on every key whatever its family: the badge, and a slot with nothing on it. */
export const SHARED_COLOURS = {
  badgeBg: 'var(--theme-danger)',
  badgeFg: 'var(--theme-danger-fg)',
  empty: 'color-mix(in srgb, var(--theme-bg-surface) 55%, black)',
  emptyLine: 'color-mix(in srgb, var(--theme-text-primary) 9%, transparent)',
} as const;
export type SharedColours = Record<keyof typeof SHARED_COLOURS, string>;

let probe: HTMLElement | null = null;
const resolved = new Map<string, string>();

/** A CSS colour as the theme makes it now, in a form that stands alone (`rgb(…)`, `color(srgb …)`). Kept until `forgetColours`. */
export function resolveCss(expr: string): string {
  const known = resolved.get(expr);
  if (known !== undefined) return known;
  if (!probe || !probe.isConnected) {
    probe = document.createElement('span');
    probe.style.display = 'none';
    probe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(probe);
  }
  probe.style.color = '';
  probe.style.color = expr;
  const out = getComputedStyle(probe).color || expr;
  resolved.set(expr, out);
  return out;
}
/** The theme changed: every colour is asked again. */
export function forgetColours(): void { resolved.clear(); }

/** Each colour of a set, resolved. */
export function resolveAll<T extends { [K in keyof T]: string }>(set: T, resolve: (expr: string) => string = resolveCss): { [K in keyof T]: string } {
  return Object.fromEntries(Object.entries<string>(set).map(([k, v]) => [k, v === 'transparent' ? v : resolve(v)])) as { [K in keyof T]: string };
}
