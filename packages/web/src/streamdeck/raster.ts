/**
 * A key's drawing as the PNG the deck shows. The browser paints it: the SVG is loaded as an image and drawn on a
 * canvas, so what the theme's colours look like here is what they look like on the key.
 *
 * A drawing already painted is not painted again: a menu left and come back to costs nothing.
 */
import { KEY_PX } from './keyImage';

const KEPT = 400;
const painted = new Map<string, Promise<string>>();

async function paint(svg: string): Promise<string> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = KEY_PX; canvas.height = KEY_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2d canvas');
  ctx.drawImage(img, 0, 0, KEY_PX, KEY_PX);
  return canvas.toDataURL('image/png');
}

/** The PNG of a drawing, as a data URL. */
export function rasterise(svg: string): Promise<string> {
  const known = painted.get(svg);
  if (known) { painted.delete(svg); painted.set(svg, known); return known; }
  const made = paint(svg);
  painted.set(svg, made);
  /* a drawing that could not be painted is tried again the next time it is asked for */
  made.catch(() => { if (painted.get(svg) === made) painted.delete(svg); });
  if (painted.size > KEPT) painted.delete(painted.keys().next().value!);
  return made;
}
