import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

/* painting is the browser's: here a drawing's "PNG" is a mark of the drawing itself */
vi.mock('./raster', () => ({ rasterise: (svg: string) => Promise.resolve(`data:image/png;base64,${svg.length}:${/>([^<>]+)<\/text>/.exec(svg)?.[1] ?? ''}`) }));
/* the theme's colours are the browser's too */
vi.mock('./keyLook', async (orig) => ({ ...(await orig<typeof import('./keyLook')>()), resolveCss: (e: string) => e }));

import StreamDeckKeys from './StreamDeckKeys';
import { useDeckStore } from './deckStore';
import { useFactoryStore } from '../factory/factoryStore';
import { useUIStore } from '../stores/uiStore';
import type { StreamDeckBridge } from './bridge';

type State = { keys: (string | null)[] } | null;
function fakeDeck(startsFront = true) {
  const published: State[] = [];
  let press: ((slot: number) => void) | null = null, ready: (() => void) | null = null, front: ((f: boolean) => void) | null = null;
  const bridge: StreamDeckBridge = {
    publish: (s) => { published.push(s); },
    onPress: (cb) => { press = cb; return () => { press = null; }; },
    onReady: (cb) => { ready = cb; return () => { ready = null; }; },
    focusWindow: vi.fn(),
    isFront: () => Promise.resolve(startsFront),
    onFront: (cb) => { front = cb; return () => { front = null; }; },
  };
  return { bridge, published, front: (f: boolean) => act(() => front?.(f)), press: (slot: number) => act(() => press?.(slot)), ready: () => act(() => ready?.()), last: () => published.at(-1) ?? null };
}
/** What a published key says: the label its drawing was made with. */
const label = (key: string | null | undefined) => (key ? key.split(':').slice(2).join(':') : null);
const labels = (s: State) => s?.keys.map(label) ?? null;

function Where({ at }: { at: { path: string } }) { at.path = useLocation().pathname; return null; }
const setHidden = (hidden: boolean) => act(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
});

describe('StreamDeckKeys', () => {
  let deck: ReturnType<typeof fakeDeck>;
  const at = { path: '' };
  const mount = () => render(<MemoryRouter initialEntries={['/tickets']}><Where at={at} /><StreamDeckKeys /></MemoryRouter>);

  beforeEach(() => {
    deck = fakeDeck();
    window.fleexStreamDeck = deck.bridge;
    useDeckStore.setState({ layer: null });
    useUIStore.setState({ activePanel: 'tickets' });
    /* the Factory off, and nothing read from a server */
    useFactoryStore.setState({ enabled: false, floors: [], floorStates: {}, snapshot: null, loadStatus: async () => {}, loadFloors: async () => {} });
    setHidden(false);
  });
  afterEach(() => { delete window.fleexStreamDeck; setHidden(false); });

  it('draws nothing and listens to nothing without a deck', () => {
    delete window.fleexStreamDeck;
    mount();
    expect(deck.published).toHaveLength(0);
  });

  it('shows the places of the app while no page puts its own keys on the deck, and goes where a key says', async () => {
    mount();
    await waitFor(() => expect(deck.last()).not.toBeNull());
    const shown = labels(deck.last())!;
    expect(shown).toHaveLength(15);
    /* the Factory is off: its row is bare; the places start on the second */
    expect(shown.slice(0, 5)).toEqual([null, null, null, null, null].map(() => ''));
    expect(shown[5]).toBe('Agenda');
    deck.press(5);
    expect(at.path).toBe('/agenda');
    expect(deck.bridge.focusWindow).toHaveBeenCalled();
  });

  it('leads back to the Factory when it is on: a key for it, one for the ticket that waits', async () => {
    const requestFocus = vi.fn();
    useFactoryStore.setState({ enabled: true, requestFocus, floors: [{ id: 'f1', name: 'Ground', color: '#fff', position: 0, home: true, machines: 1, tickets: 3, items: 0, running: 2, needs: 4 }] as never });
    mount();
    await waitFor(() => expect(labels(deck.last())?.[0]).toBe('Factory'));
    expect(labels(deck.last())!.slice(1, 3)).toEqual(['Next call', '2 running']);
    deck.press(0);
    expect(useUIStore.getState().activePanel).toBe('factory');
    expect(deck.bridge.focusWindow).toHaveBeenCalled();
  });

  it('shows the keys of the page on screen, runs them, and sends a deck again only when it changed', async () => {
    mount();
    await waitFor(() => expect(labels(deck.last())?.[5]).toBe('Agenda'));
    const press = vi.fn();
    const key = (l: string) => ({ id: l, label: l, icon: null });
    act(() => useDeckStore.getState().setLayer({ keys: [key('Build'), ...Array.from({ length: 14 }, () => null)], press }));
    await waitFor(() => expect(labels(deck.last())?.[0]).toBe('Build'));
    deck.press(0);
    expect(press).toHaveBeenCalledWith(0);
    expect(deck.bridge.focusWindow).not.toHaveBeenCalled();

    /* the same keys set again (the floor was patched, nothing of the card moved): nothing is sent */
    const sent = deck.published.length;
    act(() => useDeckStore.getState().setLayer({ keys: [key('Build'), ...Array.from({ length: 14 }, () => null)], press }));
    await new Promise((r) => setTimeout(r, 60));
    expect(deck.published).toHaveLength(sent);

    /* the bridge came up late: the same deck is sent once more */
    deck.ready();
    await waitFor(() => expect(deck.published).toHaveLength(sent + 1));
    expect(labels(deck.last())?.[0]).toBe('Build');
  });

  it('goes back to the places of the app while the window cannot be seen, and to the page\'s keys when it can again', async () => {
    mount();
    const press = vi.fn();
    act(() => useDeckStore.getState().setLayer({ keys: [{ id: 'b', label: 'Build', icon: null }, ...Array.from({ length: 14 }, () => null)], press }));
    await waitFor(() => expect(labels(deck.last())?.[0]).toBe('Build'));
    setHidden(true);
    await waitFor(() => expect(labels(deck.last())?.[5]).toBe('Agenda'));
    /* a key pressed then is the away deck's, not the page's */
    deck.press(0);
    expect(press).not.toHaveBeenCalled();
    setHidden(false);
    await waitFor(() => expect(labels(deck.last())?.[0]).toBe('Build'));
  });

  it('goes back to the places of the app as soon as another application is in front, the window still in sight', async () => {
    mount();
    const press = vi.fn();
    act(() => useDeckStore.getState().setLayer({ keys: [{ id: 'b', label: 'Build', icon: null }, ...Array.from({ length: 14 }, () => null)], press }));
    await waitFor(() => expect(labels(deck.last())?.[0]).toBe('Build'));
    deck.front(false);
    await waitFor(() => expect(labels(deck.last())?.[5]).toBe('Agenda'));
    deck.press(0);
    expect(press).not.toHaveBeenCalled();
    deck.front(true);
    await waitFor(() => expect(labels(deck.last())?.[0]).toBe('Build'));
  });

  it('starts on the places of the app when the window is not in front as the page loads', async () => {
    deck = fakeDeck(false);
    window.fleexStreamDeck = deck.bridge;
    mount();
    act(() => useDeckStore.getState().setLayer({ keys: [{ id: 'b', label: 'Build', icon: null }, ...Array.from({ length: 14 }, () => null)], press: vi.fn() }));
    await waitFor(() => expect(labels(deck.last())?.[5]).toBe('Agenda'));
    await new Promise((r) => setTimeout(r, 60));
    expect(labels(deck.last())?.[0]).not.toBe('Build');
  });

  it('puts the keys at rest when it goes', async () => {
    const { unmount } = mount();
    await waitFor(() => expect(deck.last()).not.toBeNull());
    unmount();
    expect(deck.last()).toBeNull();
  });
});
