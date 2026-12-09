/**
 * The ground of the Fleex skin tells floors apart (ticket "sol en dalles teintées"): it takes a hint of the floor's
 * colour, and at work and close it is cut into slabs every four tiles, like poured concrete. The skins built on it
 * (neon, 3D) keep their plain ground: they are not asked to change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryView, type ViewState } from '../renderer';
import type { FactoryLayout, MachineSpec } from '../types';
import { channels, contrast, FLOOR_TINT, slabInk, slabSide, tintedFloor } from '../floorLook';
import { BUILT_IN_THEMES } from '../../lib/themes';
import { FleexSkin } from './fleex';
import { NeonSkin } from './neon';
import { Fleex3DSkin } from './fleex3d';
import type { Skin } from './skin';

/** The theme's floor when none is applied (jsdom): `--theme-bg-surface` falls back to it. */
const FLOOR = '#18181b';
const ATELIER = '#60a5fa', DELIVERY = '#34d399';

describe('the ground of a floor', () => {
  it('takes a hint of the floor colour: a blue floor reads bluer, by no more than FLOOR_TINT of the way', () => {
    const t = channels(tintedFloor(FLOOR, ATELIER))!, f = channels(FLOOR)!, c = channels(ATELIER)!;
    expect(t[2] - t[0]).toBeGreaterThan(f[2] - f[0]);
    for (let i = 0; i < 3; i++) expect(Math.abs(t[i]! - f[i]!)).toBeLessThanOrEqual(Math.abs(c[i]! - f[i]!) * FLOOR_TINT + 0.5);
    /* still recognisably the theme's ground, not a coloured one */
    expect(t).not.toEqual(f);
  });

  it('is the theme floor exactly when the factory has one floor, or the colour cannot be read', () => {
    for (const c of [null, undefined, '', 'bogus', 'hsl(10 20% 30%)']) expect(tintedFloor(FLOOR, c)).toBe(FLOOR);
  });

  it('keeps every label that read at AA on the theme floor readable on the tinted one, in every built-in theme', () => {
    const fails: string[] = [];
    for (const theme of BUILT_IN_THEMES) for (const color of [ATELIER, DELIVERY, '#f472b6', '#ff0000']) {
      const floor = theme.colors.bgSurface, ground = tintedFloor(floor, color);
      for (const ink of [theme.colors.textPrimary, theme.colors.textSecondary]) {
        if (contrast(ink, floor) >= 4.5 && contrast(ink, ground) < 4.5) fails.push(`${theme.id} ${color} ${ink}`);
      }
    }
    expect(fails).toEqual([]);
  });
});

describe('the size of a slab picture', () => {
  it('keeps a one-pixel joint between 1 and 2 pixels once stretched, at every zoom the slabs show at', () => {
    for (const d of [1, 2]) for (let z = 22; z <= 300; z += 0.5) {
      const px = 4 * z * d, k = px / slabSide(px);
      expect(k).toBeGreaterThanOrEqual(1); expect(k).toBeLessThan(2);
    }
  });
  it('is the same picture through a whole zoom band: zooming a little does not make a new one', () => {
    expect(slabSide(4 * 33 * 2)).toBe(slabSide(4 * 40 * 2));
  });
  it('joins slabs in black on a light floor, in white on a dark one, at 5 %', () => {
    expect(slabInk(true)).toBe('rgba(0,0,0,0.05)');
    expect(slabInk(false)).toBe('rgba(255,255,255,0.05)');
  });
});

/** A canvas that remembers the colours it is given to fill with, and the repeating pictures made on it. */
function recording() {
  const fills: unknown[] = [], patterns: { transforms: number }[] = [], patternFills: number[] = [];
  const make = () => {
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (t, k) => {
        if (k in t) return t[k];
        if (k === 'measureText') return (s: string) => ({ width: s.length * 7 });
        if (k === 'getTransform') return () => ({});
        if (k === 'createPattern') return () => { const p = { transforms: 0, setTransform: () => { p.transforms++; } }; patterns.push(p); return p; };
        if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createConicGradient') return () => ({ addColorStop: () => undefined });
        if (k === 'fillRect') return () => { if (patterns.includes(t.fillStyle as never)) patternFills.push(t.globalAlpha as number); };
        return () => undefined;
      },
      set: (t, k, v) => { t[k] = v; if (k === 'fillStyle') fills.push(v); return true; },
    }) as unknown as CanvasRenderingContext2D;
    return { getContext: () => ctx, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  };
  return { make, fills, patterns, patternFills };
}

const station: MachineSpec = { id: 's', kind: 'station', x: 0, y: 0, w: 5, h: 4, name: 'Build', exec: 'agent', outcomes: ['ok'], cap: 2 };
const layout: FactoryLayout = { version: 2, w: 0, h: 0, machines: [station] };
const state = (more: Partial<ViewState> = {}): ViewState => ({ layout, tickets: [], arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null, ...more });

let r: ReturnType<typeof recording>;
const view = (skin: Skin, z: number) => { const v = new FactoryView(r.make(), skin); Object.assign(v.cam, { x: 2.5, y: 2, z }); return v; };

describe('the Fleex skin ground', () => {
  beforeEach(() => {
    r = recording();
    vi.spyOn(document, 'createElement').mockImplementation(() => r.make() as unknown as HTMLElement);
    vi.stubGlobal('DOMMatrix', class { scale() { return this; } translate() { return this; } });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('is painted in the floor colour hint, and cut into slabs at working zoom', () => {
    view(new FleexSkin(), 38).draw(state({ floorColor: ATELIER }), 0);
    expect(r.fills).toContain(tintedFloor(FLOOR, ATELIER));
    expect(r.patternFills).toEqual([1]);
  });

  it('keeps the theme floor with one floor, slabs still there', () => {
    view(new FleexSkin(), 38).draw(state({ floorColor: null }), 0);
    expect(r.fills).toContain(FLOOR);
    expect(r.patternFills).toEqual([1]);
  });

  it('shows no slabs at the map, fades them in just above it, and shows them close', () => {
    view(new FleexSkin(), 18).draw(state({ floorColor: ATELIER }), 0);
    expect(r.patternFills).toEqual([]);
    r.patternFills.length = 0;
    view(new FleexSkin(), 24).draw(state({ floorColor: ATELIER }), 0);
    expect(r.patternFills).toEqual([0.5]);
    r.patternFills.length = 0;
    view(new FleexSkin(), 72).draw(state({ floorColor: ATELIER }), 0);
    expect(r.patternFills).toEqual([1]);
  });

  it('has no slabs in build mode (its own grid is the only one) but keeps the tint, nor when the grid is off', () => {
    view(new FleexSkin(), 38).draw(state({ edit: true, floorColor: ATELIER }), 0);
    expect(r.patternFills).toEqual([]);
    expect(r.fills).toContain(tintedFloor(FLOOR, ATELIER));
    view(new FleexSkin(), 38).draw(state({ grid: false }), 0);
    expect(r.patternFills).toEqual([]);
  });

  it('makes the slab picture once: panning repaints the floor, never the picture', () => {
    const v = view(new FleexSkin(), 38);
    for (let i = 0; i < 30; i++) { v.cam.x = 2.5 + i * 0.1; v.draw(state({ floorColor: ATELIER }), 1 / 60); }
    expect(r.patterns.length).toBe(1);
    expect(r.patternFills.length).toBe(30);
  });

  it('does not repaint the floor while nothing moves, and repaints it in the new tint when the floor changes', () => {
    const v = view(new FleexSkin(), 38);
    for (let i = 0; i < 5; i++) v.draw(state({ floorColor: ATELIER }), 1 / 60);
    expect(r.patternFills.length).toBe(1);
    v.draw(state({ floorColor: DELIVERY }), 1 / 60);
    expect(r.patternFills.length).toBe(2);
    expect(r.fills).toContain(tintedFloor(FLOOR, DELIVERY));
  });

  it('is left as it was to the skins built on it: neon and 3D keep a plain ground, no tint, no slabs', () => {
    for (const skin of [new NeonSkin(), new Fleex3DSkin()]) {
      view(skin, 38).draw(state({ floorColor: ATELIER }), 0);
      expect(r.fills).not.toContain(tintedFloor(FLOOR, ATELIER));
      expect(r.patterns).toEqual([]);
    }
  });
});
