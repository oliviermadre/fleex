import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { menu, SLOTS, type Command } from '../factory/menu';
import { awayDeck } from './awayDeck';
import { factoryKeys, useFactoryDeck } from './useFactoryDeck';
import { useDeckStore } from './deckStore';

const cmd = (id: string, more: Partial<Command> = {}): Command => ({ id, label: id, icon: 'build', ...more });

describe('awayDeck', () => {
  const places = [
    { id: 'agenda', label: 'Agenda', path: '/agenda', icon: null, active: false },
    { id: 'focus', label: 'Focus', path: '/focus', icon: null, active: true, badge: '4' },
  ];
  it('leads back to the Factory first: what waits there as a count, the ticket that waited longest, what runs', () => {
    const { keys, actions } = awayDeck({ factory: { shown: false, needs: 3, running: 2, nextTicket: 't1' }, places });
    expect(keys).toHaveLength(SLOTS);
    expect(keys[0]).toMatchObject({ label: 'Factory', badge: '3', tone: 'go' });
    expect(actions[0]).toEqual({ kind: 'factory' });
    expect(keys[1]).toMatchObject({ label: 'Next call' });
    expect(actions[1]).toEqual({ kind: 'ticket', ticketId: 't1' });
    expect(keys[2]).toMatchObject({ label: '2 running', active: true });
  });
  it('says so when nothing waits: no count, and a key that does nothing', () => {
    const { keys, actions } = awayDeck({ factory: { shown: true, needs: 0, running: 0, nextTicket: null }, places });
    expect(keys[0]!.badge).toBeUndefined();
    expect(keys[0]!.active).toBe(true);
    expect(keys[1]).toMatchObject({ label: 'All clear', disabled: true });
    expect(actions[1]).toBeNull();
    expect(keys[2]!.active).toBe(false);
  });
  it('still leads to the floor when something waits there and which ticket is not known yet', () => {
    const { keys, actions } = awayDeck({ factory: { shown: false, needs: 4, running: 0, nextTicket: null }, places });
    expect(keys[1]).toMatchObject({ label: 'Next call' });
    expect(actions[1]).toEqual({ kind: 'factory' });
  });
  it('lays the places of the navigation from the second row, the one shown lit, with their own counts', () => {
    const { keys, actions } = awayDeck({ factory: null, places });
    expect(keys.slice(0, 5).every((k) => k === null)).toBe(true);
    expect(keys[5]).toMatchObject({ label: 'Agenda', active: false });
    expect(keys[6]).toMatchObject({ label: 'Focus', active: true, badge: '4' });
    expect(actions[6]).toEqual({ kind: 'place', path: '/focus' });
  });
  it('never lays more places than the deck has keys', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, label: `P${i}`, path: `/p${i}`, icon: null, active: false }));
    const { keys } = awayDeck({ factory: null, places: many });
    expect(keys).toHaveLength(SLOTS);
    expect(keys.filter(Boolean)).toHaveLength(10);
  });
});

describe('factoryKeys', () => {
  it('puts each command at its place, with what the tile shows of it', () => {
    const m = menu('Factory', { 0: cmd('build', { tone: 'go', menu: menu('Build', {}) }), 3: cmd('move', { active: true }), 14: cmd('back', { disabled: true }) });
    const keys = factoryKeys(m, false);
    expect(keys).toHaveLength(SLOTS);
    expect(keys[0]).toMatchObject({ id: 'build', tone: 'go', more: true });
    expect(keys[0]!.disabled).toBeUndefined();
    expect(keys[3]).toMatchObject({ active: true });
    expect(keys[14]).toMatchObject({ disabled: true });
    expect(keys[1]).toBeNull();
  });
  it('dims every command while a dialog has the keys', () => {
    expect(factoryKeys(menu('Factory', { 0: cmd('build') }), true)[0]).toMatchObject({ disabled: true });
  });
});

describe('useFactoryDeck', () => {
  beforeEach(() => { useDeckStore.setState({ layer: null }); });
  afterEach(() => { delete window.fleexStreamDeck; document.body.innerHTML = ''; });
  const withDeck = () => { window.fleexStreamDeck = { publish: vi.fn(), onPress: () => () => {}, onReady: () => () => {}, focusWindow: vi.fn(), isFront: () => Promise.resolve(true), onFront: () => () => {} }; };

  it('does nothing at all without a deck', () => {
    renderHook(() => useFactoryDeck(menu('Factory', { 0: cmd('build') }), vi.fn(), false));
    expect(useDeckStore.getState().layer).toBeNull();
  });
  it('shows the card while the page is mounted, and takes it away with it', () => {
    withDeck();
    const { unmount } = renderHook(() => useFactoryDeck(menu('Factory', { 0: cmd('build') }), vi.fn(), false));
    expect(useDeckStore.getState().layer!.keys[0]).toMatchObject({ id: 'build' });
    unmount();
    expect(useDeckStore.getState().layer).toBeNull();
  });
  it('runs the command of the slot pressed, as the card stands now', () => {
    withDeck();
    const run = vi.fn(), first = menu('Factory', { 0: cmd('build') }), second = menu('Build', { 0: cmd('belt') });
    const { rerender } = renderHook(({ m }) => useFactoryDeck(m, run, false), { initialProps: { m: first } });
    useDeckStore.getState().layer!.press(0);
    expect(run).toHaveBeenLastCalledWith(first.slots[0]);
    rerender({ m: second });
    useDeckStore.getState().layer!.press(0);
    expect(run).toHaveBeenLastCalledWith(second.slots[0]);
  });
  it('dims the card while an overlay opened by anything stands over the page, and lights it again after', async () => {
    withDeck();
    renderHook(() => useFactoryDeck(menu('Factory', { 0: cmd('build') }), vi.fn(), false));
    expect(useDeckStore.getState().layer!.keys[0]!.disabled).toBeUndefined();
    const overlay = document.createElement('div');
    overlay.setAttribute('data-overlay-top', '');
    document.body.appendChild(overlay);
    await waitFor(() => expect(useDeckStore.getState().layer!.keys[0]!.disabled).toBe(true));
    overlay.remove();
    await waitFor(() => expect(useDeckStore.getState().layer!.keys[0]!.disabled).toBeUndefined());
  });
  it('runs nothing for an empty slot, a disabled command, or while a dialog is open', () => {
    withDeck();
    const run = vi.fn(), m = menu('Factory', { 0: cmd('build'), 1: cmd('off', { disabled: true }) });
    const { rerender } = renderHook(({ blocked }) => useFactoryDeck(m, run, blocked), { initialProps: { blocked: false } });
    useDeckStore.getState().layer!.press(1);
    useDeckStore.getState().layer!.press(7);
    expect(run).not.toHaveBeenCalled();
    rerender({ blocked: true });
    useDeckStore.getState().layer!.press(0);
    expect(run).not.toHaveBeenCalled();
    rerender({ blocked: false });
    document.body.innerHTML = '<div data-overlay-top></div>';
    useDeckStore.getState().layer!.press(0);
    expect(run).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    useDeckStore.getState().layer!.press(0);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
