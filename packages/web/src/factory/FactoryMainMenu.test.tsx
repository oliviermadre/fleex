import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../stores/focusStore', () => ({ useFocusCount: () => 3 }));
vi.mock('../stores/routineStore', () => ({
  useRoutineStore: (sel: (s: unknown) => unknown) => sel({ routines: [], load: async () => {} }),
}));
vi.mock('./factoryStore', () => ({
  useFactoryStore: (sel: (s: unknown) => unknown) => sel({ enabled: true, loadStatus: async () => {} }),
}));
/* the skins' previews paint a floor on a canvas: not here */
vi.mock('./FactorySkinPicker', () => ({ SkinPreview: () => null }));

import { FactoryMainMenu } from './FactoryMainMenu';
import { MAIN_MENU } from './gamemenu/registry';
import { OPTIONS } from './gamemenu/options';
import { isScreen } from './gamemenu/types';
import { loadForcedLayout, saveForcedLayout } from './keys';
import { useSettingsStore } from '../stores/settingsStore';
import { useUIStore } from '../stores/uiStore';

afterEach(() => { cleanup(); delete window.fleexDesktop; saveForcedLayout(null); });

function Where() { return <output data-testid="where">{useLocation().pathname}</output>; }

const mount = (onClose = vi.fn()) => {
  render(
    <MemoryRouter initialEntries={['/factory']}>
      <Routes><Route path="*" element={<><FactoryMainMenu open onClose={onClose} /><Where /></>} /></Routes>
    </MemoryRouter>,
  );
  return onClose;
};

const open = (label: RegExp) => fireEvent.click(within(screen.getByRole('navigation', { name: 'Menu' })).getByRole('button', { name: label }));

describe('the Factory\'s menu', () => {
  it('opens on a short list: every entry of the registry, then the way back to the floor, apart', () => {
    const onClose = mount();
    const rows = within(screen.getByRole('navigation', { name: 'Menu' })).getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual([...MAIN_MENU.map((e) => `${e.label}${e.hint ?? ''}${e.hotkey ?? ''}${isScreen(e) ? '›' : ''}`), 'Return to the floorEsc']);
    fireEvent.click(rows.at(-1)!);
    expect(onClose).toHaveBeenCalled();
  });

  it('opens an entry by its letter, goes back one level on Escape, then back to the floor', () => {
    const onClose = mount();
    fireEvent.keyDown(window, { key: 'o' });
    expect(screen.getByRole('tablist', { name: 'Options' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Menu' })).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('navigation', { name: 'Menu' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps every hotkey of the first level to one entry', () => {
    const keys = MAIN_MENU.map((e) => e.hotkey).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(MAIN_MENU.map((e) => e.id)).size).toBe(MAIN_MENU.length);
  });
});

describe('Menu › Go to', () => {
  it('leads to every place of the navigation, the Factory marked as where one is', () => {
    useUIStore.setState({ activePanel: 'factory' });
    mount();
    open(/^Go to/);
    const places = screen.getByRole('navigation', { name: 'Places of Fleex' });
    for (const label of ['Agenda', 'Assistant', 'Focus', 'Tasks', 'Kanban', 'Execution Log', 'Routines', 'Factory', 'Notes', 'Documents', 'Agentic', 'Analytics', 'Repositories', 'Settings']) {
      expect(places.textContent).toContain(label);
    }
    expect(screen.getByRole('button', { name: /^Factory/ }).getAttribute('aria-current')).toBe('page');
  });

  it('carries the badges of the navigation', () => {
    mount();
    open(/^Go to/);
    expect(screen.getByRole('button', { name: /^Focus/ }).textContent).toBe('Focus3');
  });

  it('goes where a tile says, and closes', () => {
    const onClose = mount();
    open(/^Go to/);
    fireEvent.click(screen.getByRole('button', { name: /^Kanban/ }));
    expect(screen.getByTestId('where').textContent).toBe('/tickets');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Menu › Options', () => {
  it('lists the sections of the registry down its side, the first one shown', () => {
    mount();
    open(/^Options/);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(OPTIONS.map((s) => s.label));
    expect(screen.getByRole('tab', { name: OPTIONS[0]!.label }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: OPTIONS[0]!.label })).toBeTruthy();
  });

  it('names every section, group and setting once', () => {
    const ids = OPTIONS.flatMap((s) => [s.id, ...s.groups.flatMap((g) => [`${s.id}/${g.id}`, ...g.settings.map((x) => `setting:${x.id}`)])]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('Video: asks the desktop shell for the whole screen, and shows what the window says', async () => {
    let told: ((m: 'windowed' | 'fullscreen') => void) | null = null;
    const set = vi.fn(async (m: 'windowed' | 'fullscreen') => m);
    window.fleexDesktop = { capture: async () => '', onOpenTab: () => () => {}, display: { get: async () => 'windowed', set, onChange: (cb) => { told = cb; return () => {}; } } };
    mount();
    open(/^Options/);
    const mode = screen.getByRole('radiogroup', { name: 'Display mode' });
    expect(within(mode).getByRole('radio', { name: 'Windowed' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(mode).getByRole('radio', { name: 'Fullscreen' }));
    expect(set).toHaveBeenCalledWith('fullscreen');
    await waitFor(() => expect(within(mode).getByRole('radio', { name: 'Fullscreen' }).getAttribute('aria-checked')).toBe('true'));
    /* the window left the whole screen by another way: the setting follows */
    act(() => told!('windowed'));
    expect(within(mode).getByRole('radio', { name: 'Windowed' }).getAttribute('aria-checked')).toBe('true');
  });

  it('Video: shows the display mode but lets nothing be chosen in a desktop window that cannot change it yet', () => {
    window.fleexDesktop = { capture: async () => '', onOpenTab: () => () => {} };
    mount();
    open(/^Options/);
    const fullscreen = within(screen.getByRole('radiogroup', { name: 'Display mode' })).getByRole('radio', { name: 'Fullscreen' }) as HTMLButtonElement;
    expect(fullscreen.disabled).toBe(true);
  });

  it('Video: takes another skin, and switches the decor of the skin in use', () => {
    const saveSettings = vi.fn(async () => {});
    useSettingsStore.setState({ saveSettings } as never);
    mount();
    open(/^Options/);
    const skins = within(screen.getByRole('radiogroup', { name: 'Skin' })).getAllByRole('radio');
    expect(skins.length).toBeGreaterThan(1);
    const other = skins.find((s) => s.getAttribute('aria-checked') === 'false')!;
    fireEvent.click(other);
    expect(saveSettings).toHaveBeenCalledWith({ factorySkin: expect.any(String) });
    const decor = screen.getByRole('radiogroup', { name: 'Decor' });
    fireEvent.click(within(decor).getAllByRole('radio').find((r) => r.getAttribute('aria-checked') === 'false')!);
    expect(saveSettings).toHaveBeenLastCalledWith({ factoryDecor: expect.any(Object) });
  });

  it('Keyboard: forces the layout printed on the card\'s keys, and lets Fleex find out again', () => {
    mount();
    open(/^Options/);
    fireEvent.click(screen.getByRole('tab', { name: 'Keyboard' }));
    const layout = screen.getByRole('radiogroup', { name: 'Layout' });
    expect(within(layout).getByRole('radio', { name: 'Auto' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(layout).getByRole('radio', { name: 'QWERTY' }));
    expect(loadForcedLayout()).toBe('qwerty');
    expect(within(layout).getByRole('radio', { name: 'QWERTY' }).getAttribute('aria-checked')).toBe('true');
    expect(layout.parentElement!.textContent).toContain('Q W E R T');
    fireEvent.click(within(layout).getByRole('radio', { name: 'Auto' }));
    expect(loadForcedLayout()).toBeNull();
  });
});
