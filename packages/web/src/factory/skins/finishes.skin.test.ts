/**
 * The end of a run over its station, as the Fleex skin paints it (#959): green sparks and « ✓ 4m · $0.42 » for a
 * success, grey smoke and « ✖ failed » for a failure; the words alone, still, for who asked for less motion. The skins
 * that paint their stations their own way (Neon, 3D) paint nothing of it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryView, type ViewState } from '../renderer';
import type { FactoryLayout, FactoryTicket, MachineSpec } from '../types';
import { FleexSkin } from './fleex';
import { NeonSkin } from './neon';
import { Fleex3DSkin } from './fleex3d';

/** A canvas that remembers what it writes and the dots it fills, with the colour they are filled in. */
function recording() {
  const written: string[] = [], dots: string[] = [];
  let arcs = 0;
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => {
      if (k in t) return t[k];
      if (k === 'measureText') return (s: string) => ({ width: s.length * 7 });
      if (k === 'fillText') return (s: string) => { written.push(s); };
      if (k === 'getTransform') return () => ({});
      if (k === 'beginPath') return () => { arcs = 0; };
      if (k === 'arc') return () => { arcs++; };
      if (k === 'fill') return () => { if (arcs) dots.push(String(t.fillStyle)); arcs = 0; };
      if (k === 'createConicGradient' || k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop: () => undefined });
      return () => undefined;
    },
    set: (t, k, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const cv = { getContext: () => ctx, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  return { cv, written, dots };
}

const NOW = Date.parse('2026-12-08T12:00:00Z');
const station: MachineSpec = { id: 's', kind: 'station', x: 0, y: 0, w: 5, h: 4, name: 'Build', exec: 'agent', outcomes: ['ok'], cap: 2 };
const layout: FactoryLayout = { version: 2, w: 0, h: 0, machines: [station] };
const ticket = (phase: FactoryTicket['phase'], more: Partial<FactoryTicket> = {}): FactoryTicket => ({
  ticketId: 'a', machineId: 's', info: null, x: 0, y: 0, phase, p: 0.5, fx: 1, fy: 0, outcome: '', released: false, since: '2026-12-08T11:00:00Z', runId: 'r1', note: '', handedAt: '2026-12-08T11:00:00Z', runStartedAt: '2026-12-08T11:56:00Z', ...more,
});
const state = (tickets: FactoryTicket[]): ViewState => ({ layout, tickets, arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null });
/** A run seen ending (`end`), its frame painted a tenth of a second later; and the same floor where nothing ended, to compare. */
const paint = (end: FactoryTicket, skin: () => FleexSkin = () => new FleexSkin(), z = 60) => {
  const shot = (frames: FactoryTicket[][]) => {
    const r = recording(), v = new FactoryView(r.cv, skin());
    Object.assign(v.cam, { x: 2.5, y: 2, z });
    /* only the last frame is looked at: the ones before only set the scene */
    frames.forEach((f, i) => { if (i === frames.length - 1) { r.written.length = 0; r.dots.length = 0; } v.draw(state(f), i ? 0.1 : 0); });
    return r;
  };
  return { ended: shot([[ticket('running')], [end], [end]]), calm: shot([[end], [end], [end]]) };
};
const okEnd = ticket('out', { lastRun: { ok: true, ms: 240_000, costUsd: 0.42 } });
const failEnd = ticket('failed', { lastRun: { ok: false, ms: 1000, costUsd: null } });
let reduced = false;

describe('the end of a run, painted', () => {
  beforeEach(() => {
    reduced = false;
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    vi.spyOn(document, 'createElement').mockImplementation(() => recording().cv as unknown as HTMLElement);
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced-motion') && reduced, addEventListener: () => undefined, removeEventListener: () => undefined }));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('a success: its time and cost over the station, and six to eight sparks in the success colour', () => {
    const { ended, calm } = paint(okEnd), ok = getComputedStyle(document.documentElement).getPropertyValue('--theme-success').trim() || '#22c55e';
    expect(ended.written).toContain('✓ 4m · $0.42');
    expect(calm.written).not.toContain('✓ 4m · $0.42');
    const sparks = ended.dots.filter((c) => c === ok).length - calm.dots.filter((c) => c === ok).length;
    expect(sparks).toBeGreaterThanOrEqual(6);
    expect(sparks).toBeLessThanOrEqual(8);
  });

  it('a failure: « ✖ failed » and grey puffs, no sparks', () => {
    const { ended, calm } = paint(failEnd);
    expect(ended.written).toContain('✖ failed');
    expect(ended.dots.length - calm.dots.length).toBeGreaterThanOrEqual(4);
    expect(ended.dots.length - calm.dots.length).toBeLessThanOrEqual(5);
  });

  it('for who asked for less motion: the words still, no spark nor smoke', () => {
    reduced = true;
    for (const end of [okEnd, failEnd]) {
      const { ended, calm } = paint(end);
      expect(ended.written).toContain(end.phase === 'out' ? '✓ 4m · $0.42' : '✖ failed');
      expect(ended.dots).toEqual(calm.dots);
    }
  });

  it('nothing from so far that the count of an exit would not be written either', () => {
    const { ended, calm } = paint(okEnd, undefined, 10);
    expect(ended.written).not.toContain('✓ 4m · $0.42');
    expect(ended.dots).toEqual(calm.dots);
  });

  it('nothing in the skins that paint their stations their own way', () => {
    for (const skin of [() => new NeonSkin(), () => new Fleex3DSkin() as unknown as FleexSkin]) {
      const { ended, calm } = paint(okEnd, skin);
      expect(ended.written).not.toContain('✓ 4m · $0.42');
      expect(ended.dots).toEqual(calm.dots);
    }
  });
});
