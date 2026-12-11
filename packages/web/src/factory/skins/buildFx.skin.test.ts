/**
 * What building shows, painted by the flat skins (`buildFx.ts`): a machine that warps in is cut above its fill line and
 * framed, one taken off leaves a dashed outline. At rest none of it is painted, so the floor is as it was (RG17).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryView, type ViewState } from '../renderer';
import type { ActiveFx } from '../buildFx';
import type { FactoryLayout, MachineSpec } from '../types';
import { FleexSkin } from './fleex';
import { NeonSkin } from './neon';

/** A canvas that remembers its clips, the rectangles it strokes and the dashes it sets. */
function recording() {
  const clips: unknown[] = [], strokes: number[][] = [], dashes: number[][] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => {
      if (k in t) return t[k];
      if (k === 'measureText') return (s: string) => ({ width: s.length * 7 });
      if (k === 'getTransform') return () => ({});
      if (k === 'clip') return (rule?: string) => { clips.push(rule); };
      if (k === 'strokeRect') return (...a: number[]) => { strokes.push(a); };
      if (k === 'setLineDash') return (d: number[]) => { if (d.length) dashes.push(d); };
      if (k === 'createConicGradient' || k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop: () => undefined });
      return () => undefined;
    },
    set: (t, k, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const cv = { getContext: () => ctx, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  return { cv, clips, strokes, dashes };
}

const station: MachineSpec = { id: 's', kind: 'station', x: 0, y: 0, w: 2, h: 2, name: 'Build', exec: 'agent', outcomes: ['ok'], cap: 1 };
const layout: FactoryLayout = { version: 2, w: 0, h: 0, machines: [station] };
const state = (fx: ActiveFx[] | null): ViewState => ({ layout, tickets: [], arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: true, ghost: null, drag: null, fx });
const paint = (fx: ActiveFx[] | null, skin: FleexSkin = new FleexSkin()) => {
  const r = recording(), v = new FactoryView(r.cv, skin);
  Object.assign(v.cam, { x: 1, y: 1, z: 40 });
  v.draw(state(fx), 0);
  return { ...r, view: v };
};
const warp = (progress: number, fills = true): ActiveFx => ({ kind: 'warp', id: 's', box: { x: 0, y: 0, w: 2, h: 2 }, fills, grains: [], startedAt: 0, progress });
const dust: ActiveFx = { kind: 'dust', id: 'gone', box: { x: 4, y: 1, w: 1, h: 1 }, fills: false, grains: [{ angle: 0, size: 0.1, reach: 0.5 }], startedAt: 0, progress: 0.5 };

describe('build effects on a flat skin', () => {
  beforeEach(() => { vi.spyOn(document, 'createElement').mockImplementation(() => recording().cv as unknown as HTMLElement); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('paints nothing of them at rest: no cut, no wire frame, no dashed outline', () => {
    const r = paint(null);
    expect(r.clips).not.toContain('evenodd');
    expect(r.strokes.some((s) => s.join() === '0,0,2,2')).toBe(false);
  });

  it('cuts a machine that fills above its fill line and frames it in the accent', () => {
    const r = paint([warp(0.3)]);
    expect(r.clips).toContain('evenodd');
    expect(r.strokes.some((s) => s.join() === '0,0,2,2')).toBe(true);
  });

  it('does not cut a belt that warps in, but still frames it in the accent', () => {
    const r = paint([warp(0.3, false)]);
    expect(r.clips).not.toContain('evenodd');
    expect(r.strokes.some((s) => s.join() === '0,0,2,2')).toBe(true);
  });

  it('no longer cuts it once it has filled (the ring is drawn round it)', () => {
    expect(paint([warp(0.8)]).clips).not.toContain('evenodd');
  });

  it('leaves a dashed outline where a machine stood', () => {
    const r = paint([dust]);
    expect(r.strokes.some((s) => s.join() === '4,1,1,1')).toBe(true);
    expect(r.dashes.some((d) => d.join() === '0.15,0.1')).toBe(true);
  });

  it('paints the floor anew at every frame while one runs, as when something moves (RG18)', () => {
    const r = paint([dust]);
    expect(r.view.painted).toBe('straight');
    expect(r.view.moving).toBe(true);
  });

  it('is painted by the neon skin too', () => {
    expect(paint([warp(0.3)], new NeonSkin()).clips).toContain('evenodd');
  });
});
