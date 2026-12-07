import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FactorySkinPicker } from './FactorySkinPicker';
import { useFactoryStore } from './factoryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { decorOn, SKINS, skinInfo } from './skins';

/** The Fleex card, not the Fleex 3D one. */
const FLEEX = /^Fleex(?! 3D)/;

afterEach(() => { cleanup(); useFactoryStore.setState({ enabled: false }); });

describe('choosing the skin of the Factory', () => {
  it('is not offered while the Factory is off', () => {
    useFactoryStore.setState({ enabled: false });
    render(<FactorySkinPicker />);
    expect(screen.queryByRole('group', { name: 'Factory skin' })).toBeNull();
  });

  it('shows one card a skin, the one in use pressed, and saves the one clicked', () => {
    const save = vi.fn(async () => {});
    useFactoryStore.setState({ enabled: true });
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, factorySkin: undefined }, saveSettings: save }));
    render(<FactorySkinPicker />);
    expect(screen.getByRole('button', { name: FLEEX }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /Neon/ }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: /Neon/ }));
    expect(save).toHaveBeenCalledWith({ factorySkin: 'neon' });
    fireEvent.click(screen.getByRole('button', { name: /Fleex 3D/ }));
    expect(save).toHaveBeenCalledWith({ factorySkin: 'fleex-3d' });
  });

  it('switches the decor of the skin in use, off by default, and keeps it skin by skin', () => {
    const save = vi.fn(async () => {});
    useFactoryStore.setState({ enabled: true });
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, factorySkin: 'fleex', factoryDecor: undefined }, saveSettings: save }));
    const { unmount } = render(<FactorySkinPicker />);
    const sw = () => screen.getByRole('switch', { name: /Decor for/ });
    expect(sw().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw());
    expect(save).toHaveBeenCalledWith({ factoryDecor: { fleex: true } });
    unmount();
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, factorySkin: 'neon', factoryDecor: { fleex: true } } }));
    render(<FactorySkinPicker />);
    expect(sw().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw());
    expect(save).toHaveBeenLastCalledWith({ factoryDecor: { fleex: true, neon: true } });
  });

  it.each(['pixel', 'pixel-3d'])('shows Fleex as the skin in use for a saved %s, a skin that is no longer offered', (old) => {
    useFactoryStore.setState({ enabled: true });
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, factorySkin: old, factoryDecor: { [old]: true } }, saveSettings: vi.fn(async () => {}) }));
    render(<FactorySkinPicker />);
    expect(screen.getAllByRole('button', { name: /Fleex|Neon/ })).toHaveLength(3);
    expect(screen.getByRole('button', { name: FLEEX }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('switch', { name: /Decor for/ }).getAttribute('aria-checked')).toBe('false');
  });
});

describe('the skins offered', () => {
  it('are Fleex, neon and Fleex 3D', () => {
    expect(SKINS.map((s) => s.id)).toEqual(['fleex', 'neon', 'fleex-3d']);
  });

  it.each(['pixel', 'pixel-3d', 'nope', null, undefined])('fall back to Fleex for a saved skin that is not known: %s', (old) => {
    const skin = skinInfo(old);
    expect(skin.id).toBe('fleex');
    /* the decor set for the old skin is not carried over: the fallback reads its own */
    expect(decorOn(skin, old ? { [old]: true } : undefined)).toBe(false);
  });
});
