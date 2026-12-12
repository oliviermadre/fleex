/**
 * Draws the deck's fifteen keys and runs what is pressed on them. Mounted only when the desktop shell was started
 * with `--with-stream-deck` (`App.tsx` loads this file then, and not otherwise).
 *
 * What is shown: the layer the page on screen put on the deck (the Factory's command card) while the Fleex window is
 * the one in front; the away deck otherwise (`awayDeck.tsx`). Each key is drawn as an SVG (`keyImage.ts`), painted as a PNG
 * (`raster.ts`) and sent to the plugin through the shell; only a deck that changed is sent.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useNavigate } from 'react-router-dom';
import { useNavDestinations } from '../components/sidebar/navDestinations';
import { useUIStore } from '../stores/uiStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useFactoryStore } from '../factory/factoryStore';
import { floorViews, needsEverywhere } from '../factory/floors';
import { streamDeck, type DeckKey, type DeckLayer, type StreamDeckBridge } from './bridge';
import { useDeckStore } from './deckStore';
import { awayDeck, type AwayAction } from './awayDeck';
import { emptyKeySvg, keySvg } from './keyImage';
import { forgetColours, keyColours, resolveAll, SHARED_COLOURS } from './keyLook';
import { rasterise } from './raster';

/** How often the Factory's counts are read again while its page is not the one that keeps them. */
const FACTORY_EVERY_MS = 15_000;
/** A burst of changes (a patch of the floor, a menu opened) is drawn once. */
const DRAW_AFTER_MS = 16;

const markup = new Map<string, string>();
/** An icon as SVG markup; made once for an icon that has a name. */
function iconMarkup(icon: ReactNode, key?: string): string {
  const known = key ? markup.get(key) : undefined;
  if (known !== undefined) return known;
  const made = renderToStaticMarkup(<>{icon}</>);
  if (key) markup.set(key, made);
  return made;
}

/** The drawings of a deck, by slot, in the theme's colours as they are now. */
export function drawKeys(keys: readonly (DeckKey | null)[]): string[] {
  const shared = resolveAll(SHARED_COLOURS);
  return keys.map((k) => (k
    ? keySvg({ label: k.label, icon: iconMarkup(k.icon, k.iconKey), ...(k.disabled ? { disabled: true } : {}), ...(k.more ? { more: true } : {}), ...(k.badge ? { badge: k.badge } : {}) }, resolveAll(keyColours(k.tone, k.active)), shared)
    : emptyKeySvg(shared)));
}

/**
 * Whether the Fleex window is away: not the one in front (another application or window has the focus), or not to be
 * seen at all. The shell says which window is in front; until it has answered, the window is taken for in front.
 */
function useWindowAway(deck: StreamDeckBridge): boolean {
  const [hidden, setHidden] = useState(() => document.hidden);
  const [front, setFront] = useState(true);
  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  useEffect(() => {
    /* a window opened before the shell knew to say it (not restarted since): its visibility alone decides */
    if (typeof deck.onFront !== 'function' || typeof deck.isFront !== 'function') return;
    let live = true, told = false;
    const stop = deck.onFront((f) => { told = true; setFront(f); });
    /* what the shell says after is newer than this answer */
    void deck.isFront().then((f) => { if (live && !told) setFront(f); }).catch(() => { /* no answer: taken for in front */ });
    return () => { live = false; stop(); };
  }, [deck]);
  return hidden || !front;
}

/** The away deck, kept up to date; `live`: it is the one shown, the Factory's counts are read for it. */
function useAwayLayer(deck: StreamDeckBridge, live: boolean): DeckLayer {
  const navigate = useNavigate();
  const { main } = useNavDestinations();
  const enabled = useFactoryStore((s) => s.enabled);
  const floors = useFactoryStore((s) => s.floors), floorStates = useFactoryStore((s) => s.floorStates), snapshot = useFactoryStore((s) => s.snapshot);
  const onFactory = useUIStore((s) => s.activePanel === 'factory');

  useEffect(() => {
    if (!enabled || !live) return;
    void useFactoryStore.getState().loadFloors();
    const id = window.setInterval(() => void useFactoryStore.getState().loadFloors(), FACTORY_EVERY_MS);
    return () => window.clearInterval(id);
  }, [enabled, live]);

  const factory = useMemo(() => {
    if (!enabled) return null;
    const views = floorViews(floors, floorStates, snapshot);
    return { shown: onFactory, needs: views.reduce((n, f) => n + f.needs, 0), running: views.reduce((n, f) => n + f.running, 0), nextTicket: needsEverywhere(views)[0]?.ticket.ticketId ?? null };
  }, [enabled, floors, floorStates, snapshot, onFactory]);

  return useMemo(() => {
    const places = main.flat().filter((d) => d.id !== 'factory').map((d) => ({ id: d.id, label: d.shortLabel, path: d.path, icon: d.icon, active: d.active, ...(d.badge ? { badge: d.badge } : {}) }));
    const { keys, actions } = awayDeck({ factory, places });
    const run = (a: AwayAction) => {
      if (a.kind === 'ticket') useFactoryStore.getState().requestFocus(a.ticketId);
      if (a.kind === 'place') navigate(a.path); else useUIStore.getState().setActivePanel('factory');
    };
    return { keys, press: (slot) => { const a = actions[slot]; if (!a) return; run(a); deck.focusWindow(); } };
  }, [main, factory, navigate, deck]);
}

function Keys({ deck }: { deck: StreamDeckBridge }) {
  const layer = useDeckStore((s) => s.layer);
  const awayNow = useWindowAway(deck);
  const own = !!layer && !awayNow;
  const away = useAwayLayer(deck, !own);
  const shown = own ? layer : away;

  const pressed = useRef(shown);
  pressed.current = shown;
  useEffect(() => deck.onPress((slot) => pressed.current.press(slot)), [deck]);

  /* the theme's colours are part of the drawing: another theme, and every colour is asked again */
  const theme = useSettingsStore((s) => s.settings.activeThemeId), customThemes = useSettingsStore((s) => s.settings.customThemes);
  const themed = useRef<unknown[]>([theme, customThemes]);
  /* the bridge came up after the keys were drawn: the same deck is sent again */
  const [again, setAgain] = useState(0);
  useEffect(() => deck.onReady(() => setAgain((n) => n + 1)), [deck]);

  const sent = useRef<{ svgs: string[]; again: number } | null>(null), turn = useRef(0);
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (themed.current[0] !== theme || themed.current[1] !== customThemes) { themed.current = [theme, customThemes]; forgetColours(); }
      const svgs = drawKeys(shown.keys), was = sent.current;
      if (was && was.again === again && was.svgs.length === svgs.length && was.svgs.every((s, i) => s === svgs[i])) return;
      const mine = ++turn.current;
      void Promise.all(svgs.map((s) => rasterise(s).catch(() => null))).then((keys) => {
        /* a later deck was drawn meanwhile: this one is already out of date */
        if (mine !== turn.current) return;
        sent.current = { svgs, again };
        deck.publish({ keys });
      });
    }, DRAW_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [shown, theme, customThemes, again, deck]);

  /* the page goes (the mobile layout takes over, say): the keys rest */
  useEffect(() => () => deck.publish(null), [deck]);
  return null;
}

/** The deck's keys, for the shell's Stream Deck bridge. Renders nothing. */
export default function StreamDeckKeys() {
  const deck = streamDeck();
  return deck ? <Keys deck={deck} /> : null;
}
