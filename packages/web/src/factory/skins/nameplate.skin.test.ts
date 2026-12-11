import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryView, type ViewState } from '../renderer';
import type { FactoryLayout, MachineSpec } from '../types';
import { FleexSkin } from './fleex';
import { NeonSkin } from './neon';

/** A canvas that measures every character 7 px wide and remembers what it writes. */
function recording() {
  const written: string[] = [], at = new Map<string, [number, number]>();
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => {
      if (k in t) return t[k];
      if (k === 'measureText') return (s: string) => ({ width: s.length * 7 });
      if (k === 'fillText') return (s: string, x: number, y: number) => { written.push(s); at.set(s, [x, y]); };
      if (k === 'getTransform') return () => ({});
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop: () => undefined });
      return () => undefined;
    },
    set: (t, k, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const cv = { getContext: () => ctx, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  return { cv, written, at };
}

const NAME = 'Manual - Janvier et février réunis';
const station: MachineSpec = { id: 's', kind: 'station', x: 0, y: 0, w: 3, h: 3, name: NAME, exec: 'agent', outcomes: ['ok'], cap: 1 };
const zone: MachineSpec = { id: 'z', kind: 'zone', x: 6, y: 0, w: 3, h: 3, name: 'External reviewing and more', release: 'manual' } as MachineSpec;
const layout: FactoryLayout = { version: 2, w: 0, h: 0, machines: [station, zone] };
const state = (more: Partial<ViewState> = {}): ViewState => ({ layout, tickets: [], arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null, ...more });

function paint(more: Partial<ViewState>): string[] {
  return painted(more).written;
}
function painted(more: Partial<ViewState>) {
  const r = recording(), v = new FactoryView(r.cv, new FleexSkin());
  v.draw(state(more), 0);
  return r;
}

describe('a machine name cut on its card', () => {
  beforeEach(() => { vi.spyOn(document, 'createElement').mockImplementation(() => recording().cv as unknown as HTMLElement); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('stays cut while nothing points at it', () => {
    const w = paint({});
    expect(w).not.toContain(NAME);
    expect(w.some((t) => /^Man.*…$/.test(t))).toBe(true);
  });

  it('is written whole, and only once, while the pointer is on its machine; the card keeps its cut name', () => {
    const w = paint({ hoverMachine: 's' });
    expect(w.filter((t) => t === NAME)).toHaveLength(1);
    /* the plate hangs above the card: what is written on the card does not change */
    expect(w.filter((t) => /^Man.*…$/.test(t))).toHaveLength(1);
    /* the zone next to it, not pointed at, keeps its cut name */
    expect(w).not.toContain('EXTERNAL REVIEWING AND MORE');
    expect(w.some((t) => /^EXT.*…$/.test(t))).toBe(true);
  });

  it('hangs above its machine, centred on it, not on the card spilling to the right', () => {
    const { at } = painted({ hoverMachine: 's' });
    const cut = [...at.keys()].find((t) => /^Man.*…$/.test(t))!, [fx, fy] = at.get(NAME)!, [cx, cy] = at.get(cut)!;
    /* above the cut name on the card */
    expect(fy).toBeLessThan(cy);
    /* centred on the card: it starts left of the cut name, which starts near the card's left edge */
    expect(fx).toBeLessThan(cx);
  });

  it('is written whole while its machine is selected, a zone in capitals as on its card', () => {
    const w = paint({ selMachine: 'z' });
    expect(w).toContain('EXTERNAL REVIEWING AND MORE');
    expect(w).not.toContain(NAME);
  });
});

/** A canvas that measures every character 0.6 of the font's size wide, and remembers each text with the font it is written in. */
function sized() {
  const fonts = new Map<string, number>();
  const ctx = new Proxy({ font: '10px sans' } as Record<string | symbol, unknown>, {
    get: (t, k) => {
      const px = () => Number(/([\d.]+)px/.exec(String(t.font))?.[1] ?? 10);
      if (k === 'measureText') return (s: string) => ({ width: s.length * 0.6 * px() });
      if (k === 'fillText') return (s: string) => { fonts.set(s, px()); };
      if (k in t) return t[k];
      if (k === 'getTransform') return () => ({});
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop: () => undefined });
      return () => undefined;
    },
    set: (t, k, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const cv = { getContext: () => ctx, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  return { cv, fonts };
}

describe('a zone name short of a letter or two', () => {
  beforeEach(() => { vi.spyOn(document, 'createElement').mockImplementation(() => sized().cv as unknown as HTMLElement); });
  afterEach(() => { vi.restoreAllMocks(); });

  /* 2.8 tiles wide: "INBOUND" is a little too wide for it at its own size, but fits at 80 % */
  const short: MachineSpec = { id: 'i', kind: 'zone', x: 0, y: 0, w: 2.8, h: 3, name: 'Inbound', release: 'manual' } as MachineSpec;
  const roomy: MachineSpec = { id: 'r', kind: 'zone', x: 4, y: 0, w: 4, h: 3, name: 'Shipped', release: 'manual' } as MachineSpec;
  const floor: FactoryLayout = { version: 2, w: 0, h: 0, machines: [short, roomy] };
  const draw = (skin: FleexSkin, more: Partial<ViewState> = {}) => {
    const r = sized();
    new FactoryView(r.cv, skin).draw(state({ layout: floor, ...more }), 0);
    return r.fonts;
  };

  it('is written whole on Fleex 2D, in letters a little smaller than a name that fits, never under 80 % of them', () => {
    const fonts = draw(new FleexSkin());
    expect(fonts.has('INBOUND')).toBe(true);
    const shrunk = fonts.get('INBOUND')!, own = fonts.get('SHIPPED')!;
    expect(shrunk).toBeLessThan(own);
    expect(shrunk).toBeGreaterThanOrEqual(own * 0.8 - 0.1);
  });

  it('opens no nameplate under the pointer, since nothing of it is hidden', () => {
    const fonts = draw(new FleexSkin(), { hoverMachine: 'i' });
    /* written once: on the zone, not again on a plate above it */
    expect([...fonts.keys()].filter((t) => t === 'INBOUND')).toHaveLength(1);
    expect(fonts.get('INBOUND')).toBeLessThan(fonts.get('SHIPPED')!);
  });

  it('is still cut on the Neon skin, which keeps its names as they were', () => {
    const fonts = draw(new NeonSkin());
    expect(fonts.has('INBOUND')).toBe(false);
    expect([...fonts.keys()].some((t) => /^INB.*…$/.test(t))).toBe(true);
  });
});

describe('a zone name too long even at 80 %', () => {
  beforeEach(() => { vi.spyOn(document, 'createElement').mockImplementation(() => sized().cv as unknown as HTMLElement); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('is cut at 80 %, and its nameplate writes it whole at the size of a name that fits', () => {
    const long: MachineSpec = { id: 'x', kind: 'zone', x: 0, y: 0, w: 2, h: 3, name: 'External review', release: 'manual' } as MachineSpec;
    const roomy: MachineSpec = { id: 'r', kind: 'zone', x: 4, y: 0, w: 4, h: 3, name: 'Shipped', release: 'manual' } as MachineSpec;
    const r = sized();
    new FactoryView(r.cv, new FleexSkin()).draw(state({ layout: { version: 2, w: 0, h: 0, machines: [long, roomy] }, hoverMachine: 'x' }), 0);
    const cut = [...r.fonts.keys()].find((t) => /^EXT.*…$/.test(t))!, own = r.fonts.get('SHIPPED')!;
    expect(cut).toBeDefined();
    expect(r.fonts.get(cut)).toBeCloseTo(own * 0.8, 0);
    expect(r.fonts.get('EXTERNAL REVIEW')).toBe(own);
  });
});
