/**
 * The Factory's command card, put on the deck while the floor is on screen: the same fifteen commands at the same
 * places, and a key pressed on the deck runs what the key of its place runs on the keyboard, the tile sinking on
 * screen the same way.
 *
 * Without a deck (the shell was not started with one) this does nothing at all.
 */
import { useEffect, useRef, useState } from 'react';
import { FIcon } from '../factory/icons';
import { pressSlot } from '../factory/cardPress';
import type { Command, Menu } from '../factory/menu';
import { streamDeck, type DeckKey } from './bridge';
import { useDeckStore } from './deckStore';

/** The card's commands as keys of the deck; all of them dimmed while a dialog has the floor's keys (`blocked`). */
export function factoryKeys(menu: Menu, blocked: boolean): (DeckKey | null)[] {
  return menu.slots.map((c) => (c ? {
    id: c.id, label: c.label, icon: <FIcon name={c.icon} size={24} />, iconKey: `f:${c.icon}`,
    ...(c.tone ? { tone: c.tone } : {}), ...(c.active ? { active: true } : {}), ...(c.disabled || blocked ? { disabled: true } : {}), ...(c.menu ? { more: true } : {}),
  } : null));
}

/**
 * Whether a dialog that takes the keys is open over the page (`data-overlay-top`: a modal, a reading overlay…). They
 * are put straight under the body, so only its own children are watched. Watches nothing when `on` is false.
 */
function useTopOverlay(on: boolean): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!on) return;
    const read = () => setOpen(!!document.querySelector('[data-overlay-top]'));
    read();
    const seen = new MutationObserver(read);
    seen.observe(document.body, { childList: true });
    return () => seen.disconnect();
  }, [on]);
  return open;
}

/**
 * Show `menu` on the deck for as long as the calling page is mounted. `blocked`: a dialog is open over the floor, the
 * card's keys do nothing on the keyboard and nothing on the deck either.
 */
export function useFactoryDeck(menu: Menu, run: (c: Command) => void, dialogOpen: boolean): void {
  const on = !!streamDeck();
  /* the page's own dialogs, and those anything else opened over it (the list of tickets, a picker…) */
  const blocked = useTopOverlay(on) || dialogOpen;
  const now = useRef({ menu, run, blocked });
  now.current = { menu, run, blocked };
  useEffect(() => {
    if (!on) return;
    useDeckStore.getState().setLayer({
      keys: factoryKeys(menu, blocked),
      press: (slot) => {
        const { menu: m, run: r, blocked: b } = now.current, c = m.slots[slot];
        /* as the keyboard: nothing while a dialog is open, whoever opened it */
        if (!c || c.disabled || b || document.querySelector('[data-overlay-top]')) return;
        pressSlot(slot);
        r(c);
      },
    });
  }, [on, menu, blocked]);
  useEffect(() => () => { if (on) useDeckStore.getState().setLayer(null); }, [on]);
}
