import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_SHOW, loadConsoleHidden, loadShow, saveConsoleHidden, saveShow, TOGGLES } from './viewToggles';

beforeEach(() => window.localStorage.clear());

describe('what the floor shows', () => {
  it('starts with the arm rules and the grid, without every name and number', () => {
    expect(loadShow()).toEqual({ names: false, arms: true, numbers: false, grid: true, arrows: true });
    expect(TOGGLES.map((t) => t.key)).toEqual(['names', 'arms', 'numbers', 'grid', 'arrows']);
  });

  it('remembers what was chosen', () => {
    saveShow({ ...DEFAULT_SHOW, names: true, grid: false });
    expect(loadShow()).toEqual({ names: true, arms: true, numbers: false, grid: false, arrows: true });
  });

  it('falls back to the defaults for whatever it cannot read', () => {
    window.localStorage.setItem('fleex.factory.show', '{not json');
    expect(loadShow()).toEqual(DEFAULT_SHOW);
    window.localStorage.setItem('fleex.factory.show', JSON.stringify({ names: 'yes', arms: false, other: true }));
    expect(loadShow()).toEqual({ ...DEFAULT_SHOW, arms: false });
    window.localStorage.setItem('fleex.factory.show', '"a string"');
    expect(loadShow()).toEqual(DEFAULT_SHOW);
  });

  it('remembers that the console was put away, and shows it when nothing was kept', () => {
    expect(loadConsoleHidden()).toBe(false);
    saveConsoleHidden(true);
    expect(loadConsoleHidden()).toBe(true);
    saveConsoleHidden(false);
    expect(loadConsoleHidden()).toBe(false);
    expect(loadShow()).toEqual(DEFAULT_SHOW);                                       // one does not touch the other
  });

  it('shows the off-screen arrows to whoever kept their choices before the arrows existed, and remembers them off', () => {
    window.localStorage.setItem('fleex.factory.show', JSON.stringify({ names: true }));
    expect(loadShow().arrows).toBe(true);
    saveShow({ ...DEFAULT_SHOW, arrows: false });
    expect(loadShow().arrows).toBe(false);
  });

  it('gives a fresh copy each time', () => {
    const a = loadShow(); a.names = true;
    expect(loadShow().names).toBe(false);
    expect(DEFAULT_SHOW.names).toBe(false);
  });
});
