import { describe, expect, it, beforeEach, vi } from 'vitest';

describe('the hour the 3D floor is lit at', () => {
  beforeEach(() => { window.localStorage.clear(); vi.resetModules(); });

  it('follows the computer by default, its lights on', async () => {
    const { getSky, hourOf } = await import('./sky');
    expect(getSky()).toEqual({ hour: null, lights: true });
    expect(hourOf(getSky(), new Date(2026, 0, 1, 14, 30))).toBe(14.5);
  });

  it('keeps the hour chosen and the lights from one visit to the next', async () => {
    const a = await import('./sky');
    a.setSky({ hour: 23, lights: false });
    vi.resetModules();
    const b = await import('./sky');
    expect(b.getSky()).toEqual({ hour: 23, lights: false });
    expect(b.hourOf(b.getSky(), new Date(2026, 0, 1, 9, 0))).toBe(23);
  });

  it('drops what it cannot read', async () => {
    window.localStorage.setItem('fleex.factory.sky', JSON.stringify({ hour: 31, lights: 'yes' }));
    const { getSky } = await import('./sky');
    expect(getSky()).toEqual({ hour: null, lights: true });
  });
});
