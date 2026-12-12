/**
 * A key of the deck, drawn: an SVG of 144 pixels a side (a Stream Deck key at twice its 72 points), which the page
 * then turns into a PNG (`raster.ts`). The drawing is the command card's tile made for a small screen seen from an
 * arm's length: a cap in its family's colour over its skirt, a large icon, the label whole under it.
 *
 * Pure: the colours come in already resolved, the icon as markup.
 */
import type { KeyColours, SharedColours } from './keyLook';

export const KEY_PX = 144;
const FONT = "system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
/* the cap, and how far its skirt shows under it */
const CAP = { x: 4, y: 3, w: 136, h: 130, r: 20 }, SKIRT = 7;
/* the label: its width, and how wide a letter of it is for its size (semi-bold, on average) */
const LABEL_W = 124, LETTER = 0.56, LABEL_PX = 22, LABEL_MIN_PX = 14;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A label on one line or two: never cut, and broken where its two lines are closest in length. One word stays whole
 * on its line (the drawing shrinks it to fit).
 */
export function wrapLabel(label: string): string[] {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.join(' ').length <= 9) return [words.join(' ')];
  let best: string[] = [words.join(' ')], width = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), w = Math.max(a.length, b.length);
    if (w < width) { width = w; best = [a, b]; }
  }
  return best;
}

/** The size a line is written at: the label's own, or smaller when it would not fit across the key. */
export const labelPx = (line: string): number => Math.max(LABEL_MIN_PX, Math.min(LABEL_PX, Math.floor(LABEL_W / (Math.max(1, line.length) * LETTER))));

/** An icon's markup (an `<svg>` of any size), placed in a square of `size` at `x`, `y`, in the colour `fg`. */
function placeIcon(markup: string, x: number, y: number, size: number, fg: string): string {
  const own = Number(/^<svg[^>]*?\swidth="([\d.]+)"/.exec(markup)?.[1]) || 24;
  return `<g transform="translate(${x} ${y}) scale(${+(size / own).toFixed(4)})" style="color:${esc(fg)}" fill="none">${markup}</g>`;
}

export interface DrawnKey {
  label: string;
  /** Markup of the icon: an `<svg>` drawn with `currentColor`. */
  icon: string;
  disabled?: boolean;
  more?: boolean;
  badge?: string;
}

/** The drawing of a key. */
export function keySvg(key: DrawnKey, c: KeyColours, shared: SharedColours): string {
  const lines = wrapLabel(key.label), two = lines.length > 1;
  const px = Math.min(...lines.map(labelPx));
  /* two lines of label leave the icon less room; the second one stays clear of the cap's rounded foot */
  const icon = two ? 52 : 64, iconY = two ? 13 : 20;
  const baseline = two ? [94, 94 + px + 1] : [113];
  const text = lines.map((l, i) => `<text x="72" y="${baseline[i]}" text-anchor="middle" font-family="${FONT}" font-size="${px}" font-weight="600" fill="${esc(c.fg)}">${esc(l)}</text>`).join('');
  const stroke = c.border === 'transparent' ? '' : ` stroke="${esc(c.border)}" stroke-width="2"`;
  const cap = `x="${CAP.x}" y="${CAP.y}" width="${CAP.w}" height="${CAP.h}" rx="${CAP.r}"`;
  const more = key.more ? `<path d="M118 17l9 9-9 9" fill="none" stroke="${esc(c.fg)}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>` : '';
  const badge = key.badge ? badgeSvg(key.badge, shared) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY_PX}" height="${KEY_PX}" viewBox="0 0 ${KEY_PX} ${KEY_PX}">`
    + `<rect width="${KEY_PX}" height="${KEY_PX}" fill="#000"/>`
    + `<g${key.disabled ? ' opacity="0.35"' : ''}>`
    + `<rect x="${CAP.x}" y="${CAP.y + SKIRT}" width="${CAP.w}" height="${CAP.h}" rx="${CAP.r}" fill="${esc(c.edge)}"/>`
    + `<rect ${cap} fill="${esc(c.base)}"/>`
    + `<rect ${cap} fill="${esc(c.bg)}"${stroke}/>`
    + placeIcon(key.icon, 72 - icon / 2, iconY, icon, c.fg)
    + text + more
    + `</g>${badge}</svg>`;
}

/** A count in the key's top right corner: a pill as wide as what it says. */
function badgeSvg(badge: string, shared: SharedColours): string {
  const h = 40, w = Math.max(h, 18 + badge.length * 14), x = KEY_PX - w - 2;
  return `<rect x="${x}" y="2" width="${w}" height="${h}" rx="${h / 2}" fill="${esc(shared.badgeBg)}" stroke="#000" stroke-width="3"/>`
    + `<text x="${x + w / 2}" y="31" text-anchor="middle" font-family="${FONT}" font-size="25" font-weight="700" fill="${esc(shared.badgeFg)}">${esc(badge)}</text>`;
}

/** A slot with nothing on it: bare metal pressed in, as on the card. */
export function emptyKeySvg(shared: SharedColours): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${KEY_PX}" height="${KEY_PX}" viewBox="0 0 ${KEY_PX} ${KEY_PX}">`
    + `<rect width="${KEY_PX}" height="${KEY_PX}" fill="#000"/>`
    + `<rect x="${CAP.x + 4}" y="${CAP.y + 6}" width="${CAP.w - 8}" height="${CAP.h - 4}" rx="${CAP.r - 2}" fill="${esc(shared.empty)}" stroke="${esc(shared.emptyLine)}" stroke-width="2"/>`
    + `</svg>`;
}
