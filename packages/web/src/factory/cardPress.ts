/**
 * A command of the card sinks for 120ms when it runs, from its key or from a click: the key is learnt by seeing it.
 *
 * The press is a CSS animation (`.fx-card-press` in `index.css`) restarted on the tile's DOM node: no state, no render
 * of the page, nothing drawn on the floor. It goes with the place (0 to 14) and not with the command: a command that
 * opens another menu runs at once, and the tile that then stands at its place is the one seen sinking (B → Done).
 */

export const PRESS_CLASS = 'fx-card-press';

const tileAt = (root: ParentNode, slot: number): HTMLElement | null => {
  const el = root.querySelector<HTMLElement>(`[data-card-slot="${slot}"]`);
  return el && !(el as HTMLButtonElement).disabled ? el : null;
};

/* the animation starts again from its first frame: the class taken off, the style read, the class put back */
function restart(el: HTMLElement): void {
  el.classList.remove(PRESS_CLASS);
  void el.offsetWidth;
  el.classList.add(PRESS_CLASS);
}

/**
 * Sink the tile at `slot`. A console put away has no tiles: nothing sinks and nothing waits for it to come back. Once
 * the command has had its effect (the next frame, after React has drawn the menu it opened), the tile that stands at
 * the place then is pressed too, if it is another one.
 */
export function pressSlot(slot: number, root: ParentNode = document, nextFrame: (f: () => void) => void = requestAnimationFrame): void {
  if (slot < 0) return;
  const now = tileAt(root, slot);
  if (now) restart(now);
  nextFrame(() => {
    const then = tileAt(root, slot);
    if (then && then !== now) restart(then);
  });
}
