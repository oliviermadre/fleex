import type { HudShape } from './hudShape';

/** How thick the floor's frame is: the line of the console's edge and of the floor's tab. */
export const FRAME = 2;

/**
 * The frame as a shape: a U `t` wide just inside the view's left, top and right edges. With the console shown it stops
 * on the tops of its two side blocks, whose own line in the floor's colour closes it at the foot; with the console
 * put away it runs down to the foot of the view. Measured from the view's own edges: it holds at any size.
 */
export function frameShape(hud: HudShape | null, t: number = FRAME): string {
  const foot = hud ? `calc(100% - ${hud.step}px)` : '100%', far = `calc(100% - ${t}px)`;
  return `polygon(0 ${foot}, 0 0, 100% 0, 100% ${foot}, ${far} ${foot}, ${far} ${t}px, ${t}px ${t}px, ${t}px ${foot})`;
}

/**
 * The floor shown, framed in its colour: a line up the left edge of the view, across its top and down its right
 * edge, that meets the console's edge at the foot. The tabs hung from the top (the floor's name, the counters) stand
 * over it, their own line in the same colour, so the whole reads as one window on the floor. Nothing here takes the
 * pointer. Build mode and the emergency stop put their tape there instead.
 */
export function FactoryFloorFrame({ color, hud }: { color: string; hud: HudShape | null }) {
  return <div className="pointer-events-none absolute inset-0 z-[4]" aria-hidden="true" data-floor-frame={hud ? 'contour' : 'full'} style={{ background: color, clipPath: frameShape(hud) }} />;
}
