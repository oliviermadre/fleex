/**
 * The deck while the Factory's command card is not in front of the user (another page of Fleex is shown, or the
 * Fleex window is not the one in front: another application has the focus, or it is hidden): the keys that lead back to it and say what goes on there, then the places of the app.
 *
 *   Factory (what waits) · Next call · Running · —        · —
 *   the places of the navigation, in its order, the one shown lit
 *
 * Every key brings the Fleex window forward: a key pressed is a place one wants to see.
 */
import type { ReactNode } from 'react';
import { FIcon } from '../factory/icons';
import { FactoryIcon } from '../factory/FactoryIcon';
import { SLOTS } from '../factory/menu';
import type { DeckKey } from './bridge';

export interface AwayPlace { id: string; label: string; path: string; icon: ReactNode; active: boolean; badge?: string }

export interface AwayInput {
  /** The Factory, when it is switched on: what waits for someone over all its floors, what runs, the ticket that waited longest. */
  factory: { shown: boolean; needs: number; running: number; nextTicket: string | null } | null;
  /** The places of the navigation, in its order, the Factory left out. */
  places: readonly AwayPlace[];
}

/** What a key of the away deck does, for whoever runs it. */
export type AwayAction = { kind: 'factory' } | { kind: 'ticket'; ticketId: string } | { kind: 'place'; path: string };

const count = (n: number): string => (n > 99 ? '99+' : String(n));
/* the places start on the second row: the first is the Factory's */
const PLACES_FROM = 5;

/** The fifteen keys, and what each does (by slot). */
export function awayDeck({ factory, places }: AwayInput): { keys: (DeckKey | null)[]; actions: (AwayAction | null)[] } {
  const keys: (DeckKey | null)[] = Array.from({ length: SLOTS }, () => null), actions: (AwayAction | null)[] = Array.from({ length: SLOTS }, () => null);
  const put = (slot: number, key: DeckKey, action: AwayAction | null) => { keys[slot] = key; actions[slot] = action; };
  if (factory) {
    put(0, { id: 'factory', label: 'Factory', icon: <FactoryIcon size={24} />, iconKey: 'factory', tone: 'go', active: factory.shown, ...(factory.needs > 0 ? { badge: count(factory.needs) } : {}) }, { kind: 'factory' });
    /* something waits: the key goes to the ticket that waited longest, or to the floor while which one is not known yet */
    put(1, factory.needs > 0 || factory.nextTicket
      ? { id: 'next', label: 'Next call', icon: <FIcon name="person" size={24} />, iconKey: 'f:person', tone: 'plan', active: true }
      : { id: 'next', label: 'All clear', icon: <FIcon name="check" size={24} />, iconKey: 'f:check', tone: 'plan', disabled: true },
      factory.nextTicket ? { kind: 'ticket', ticketId: factory.nextTicket } : factory.needs > 0 ? { kind: 'factory' } : null);
    put(2, { id: 'running', label: `${count(factory.running)} running`, icon: <FIcon name="play" size={24} />, iconKey: 'f:play', tone: 'station', active: factory.running > 0 }, { kind: 'factory' });
  }
  places.slice(0, SLOTS - PLACES_FROM).forEach((p, i) => put(PLACES_FROM + i,
    { id: `place:${p.id}`, label: p.label, icon: p.icon, iconKey: `place:${p.id}:${p.active ? 1 : 0}`, active: p.active, ...(p.badge ? { badge: p.badge } : {}) },
    { kind: 'place', path: p.path }));
  return { keys, actions };
}
