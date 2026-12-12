import { describe, it, expect, vi } from 'vitest';
import { createDeck, slotAt, KEY_ACTION } from '../dev.fleex.deck.sdPlugin/bin/deck.js';

const IMG = (n) => `data:image/png;base64,${n}`;
const appear = (context, column, row, more = {}) => ({ event: 'willAppear', action: KEY_ACTION, context, device: 'D1', payload: { coordinates: { column, row }, ...more } });
const images = () => Array.from({ length: 15 }, (_, i) => IMG(i));

describe('slotAt', () => {
  it('counts row after row, five a row', () => {
    expect(slotAt({ column: 0, row: 0 })).toBe(0);
    expect(slotAt({ column: 4, row: 0 })).toBe(4);
    expect(slotAt({ column: 0, row: 1 })).toBe(5);
    expect(slotAt({ column: 4, row: 2 })).toBe(14);
  });
  it('is no slot outside the grid of five by three (a larger deck), or with no place', () => {
    expect(slotAt({ column: 5, row: 0 })).toBe(-1);
    expect(slotAt({ column: 0, row: 3 })).toBe(-1);
    expect(slotAt(undefined)).toBe(-1);
  });
});

describe('the deck', () => {
  const make = (press = vi.fn(async () => true)) => { const send = vi.fn(); return { send, press, deck: createDeck({ send, press }) }; };
  const sent = (send, event) => send.mock.calls.map(([m]) => m).filter((m) => m.event === event);

  it('shows on a key the image of the slot it stands on, when Fleex draws one', async () => {
    const { deck, send } = make();
    await deck.event(appear('a', 1, 0));
    /* nothing drawn yet: the key is put at rest, once */
    expect(sent(send, 'setImage')).toEqual([{ event: 'setImage', context: 'a', payload: { target: 0 } }]);
    deck.show(images());
    expect(sent(send, 'setImage')[1]).toEqual({ event: 'setImage', context: 'a', payload: { image: IMG(1), target: 0 } });
  });
  it('shows a key that appears later what Fleex already drew', async () => {
    const { deck, send } = make();
    deck.show(images());
    await deck.event(appear('b', 4, 2));
    expect(sent(send, 'setImage')).toEqual([{ event: 'setImage', context: 'b', payload: { image: IMG(14), target: 0 } }]);
  });
  it('sends again only the keys whose image changed', async () => {
    const { deck, send } = make();
    await deck.event(appear('a', 0, 0)); await deck.event(appear('b', 1, 0));
    deck.show(images());
    send.mockClear();
    const next = images(); next[1] = IMG('lit');
    deck.show(next);
    expect(sent(send, 'setImage')).toEqual([{ event: 'setImage', context: 'b', payload: { image: IMG('lit'), target: 0 } }]);
    send.mockClear();
    deck.show(next);
    expect(send).not.toHaveBeenCalled();
  });
  it('puts every key at rest when Fleex has nothing to show', async () => {
    const { deck, send } = make();
    await deck.event(appear('a', 0, 0));
    deck.show(images());
    send.mockClear();
    deck.show(null);
    expect(sent(send, 'setImage')).toEqual([{ event: 'setImage', context: 'a', payload: { target: 0 } }]);
  });
  it('forgets a key that left the deck', async () => {
    const { deck, send } = make();
    await deck.event(appear('a', 0, 0));
    await deck.event({ event: 'willDisappear', action: KEY_ACTION, context: 'a' });
    send.mockClear();
    deck.show(images());
    expect(send).not.toHaveBeenCalled();
    expect(deck.size).toBe(0);
  });
  it('tells Fleex the slot of a key pressed', async () => {
    const { deck, send, press } = make();
    await deck.event(appear('a', 2, 1));
    await deck.event({ event: 'keyDown', action: KEY_ACTION, context: 'a', payload: { coordinates: { column: 2, row: 1 } } });
    expect(press).toHaveBeenCalledWith(7);
    expect(sent(send, 'showAlert')).toHaveLength(0);
  });
  it('shows an alert on a key pressed that Fleex did not hear, or that stands outside the grid', async () => {
    const { deck, send, press } = make(vi.fn(async () => false));
    await deck.event(appear('a', 0, 0)); await deck.event(appear('far', 7, 3));
    await deck.event({ event: 'keyDown', action: KEY_ACTION, context: 'a', payload: {} });
    await deck.event({ event: 'keyDown', action: KEY_ACTION, context: 'far', payload: {} });
    expect(press).toHaveBeenCalledTimes(1);
    expect(sent(send, 'showAlert').map((m) => m.context)).toEqual(['a', 'far']);
  });
  it('leaves alone the events of another action', async () => {
    const { deck, send } = make();
    await deck.event({ ...appear('x', 0, 0), action: 'com.other.thing' });
    expect(send).not.toHaveBeenCalled();
  });
  it('switches the device of the key asked from to the Fleex profile', async () => {
    const { deck, send } = make();
    await deck.event(appear('a', 0, 0));
    await deck.event({ event: 'sendToPlugin', action: KEY_ACTION, context: 'a', payload: { type: 'profile' } });
    expect(sent(send, 'switchToProfile')).toEqual([{ event: 'switchToProfile', device: 'D1', payload: { profile: 'Fleex' } }]);
  });
});
