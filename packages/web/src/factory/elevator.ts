/**
 * The ride from one floor to another, as a lift does it: the floor left slides away, each floor passed goes by as a
 * band in its colour, and the floor arrived at slides in. Going up, the world goes down (what is above comes in from
 * the top); going down, the other way. Pictures only: the page shows the floor arrived at underneath all along, and
 * the ride lies over it until it is over. DOM, no React: whoever has a picture of each end can use it.
 */

/** A floor passed on the way, as its band says it. */
export interface Passed { n: number; name: string; color: string }

/** How long the ride takes: a little more for each floor passed, never long. */
export const rideMs = (passed: number): number => Math.min(1400, 420 + 200 * passed);
const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';

/** A still copy of a canvas as it is now, to show while the canvas itself moves on. */
export function stillOf(cv: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = cv.width; out.height = cv.height;
  out.getContext('2d')?.drawImage(cv, 0, 0);
  return out;
}

function band(f: Passed): HTMLElement {
  const el = document.createElement('div');
  el.style.cssText = `display:flex;align-items:center;justify-content:center;gap:12px;font:600 15px/1 ui-monospace,monospace;letter-spacing:0.12em;text-transform:uppercase;color:${f.color};`
    + `background:repeating-linear-gradient(135deg, color-mix(in srgb, ${f.color} 16%, var(--theme-bg-base)) 0 22px, color-mix(in srgb, ${f.color} 9%, var(--theme-bg-base)) 22px 44px);`;
  const num = document.createElement('span');
  num.textContent = String(f.n);
  num.style.cssText = `display:grid;place-items:center;min-width:34px;height:34px;padding:0 6px;border-radius:8px;border:2px solid ${f.color};font-size:18px;`;
  const name = document.createElement('span');
  name.textContent = f.name;
  el.append(num, name);
  return el;
}

/**
 * Ride over `under` (the canvas the floor is drawn on): from the picture `from` to the picture `to`, past the floors
 * `passed` in the order they are passed, up (`dir` 1) or down (-1). Resolves once the ride is gone.
 */
export async function ride(under: HTMLElement, from: HTMLCanvasElement, to: HTMLCanvasElement, passed: readonly Passed[], dir: 1 | -1): Promise<void> {
  const stage = document.createElement('div');
  stage.setAttribute('aria-hidden', 'true');
  stage.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;';
  /* top to bottom as they stand in the building: going up, the floor arrived at is the top one */
  const order: HTMLElement[] = [from, ...passed.map(band), to];
  if (dir === 1) order.reverse();
  const column = document.createElement('div');
  column.style.cssText = `position:absolute;left:0;top:0;width:100%;height:${order.length * 100}%;display:flex;flex-direction:column;will-change:transform;`;
  for (const el of order) {
    el.style.width = '100%'; el.style.flex = '1 1 0'; el.style.minHeight = '0'; el.style.display ||= 'block';
    /* the slab between two floors */
    el.style.borderTop = '6px solid var(--theme-bg-base)';
    column.append(el);
  }
  stage.append(column);
  /* right over the floor's canvas: what lies over the floor (the lists, the console) stays over the ride */
  under.after(stage);
  const last = `${(-100 * (order.length - 1)) / order.length}%`;
  const [start, end] = dir === 1 ? [last, '0%'] : ['0%', last];
  try {
    await column.animate([{ transform: `translateY(${start})` }, { transform: `translateY(${end})` }], { duration: rideMs(passed.length), easing: EASE, fill: 'forwards' }).finished;
  } catch { /* cancelled: nothing to wait for */ } finally {
    stage.remove();
  }
}
