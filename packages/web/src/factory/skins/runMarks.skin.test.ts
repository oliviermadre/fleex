/**
 * A station at work shows it (S3): a light sweeps round its edge and each place at work says how long its run has been going.
 * At rest nothing of it is painted, and the skins that paint their stations their own way are left as they were.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactoryView, type ViewState } from '../renderer';
import type { FactoryLayout, FactoryTicket, MachineSpec } from '../types';
import { FleexSkin, zoneCountAlpha } from './fleex';
import { NeonSkin } from './neon';

/** A canvas that remembers what it writes and the conic gradients made on it. */
function recording() {
  const written: string[] = [], conic: number[] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (t, k) => {
      if (k in t) return t[k];
      if (k === 'measureText') return (s: string) => ({ width: s.length * 7 });
      if (k === 'fillText') return (s: string) => { written.push(s); };
      if (k === 'getTransform') return () => ({});
      if (k === 'createConicGradient') return (a: number) => { conic.push(a); return { addColorStop: () => undefined }; };
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop: () => undefined });
      return () => undefined;
    },
    set: (t, k, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const cv = { getContext: () => ctx, clientWidth: 1200, clientHeight: 800, width: 0, height: 0 } as unknown as HTMLCanvasElement;
  return { cv, written, conic };
}

const NOW = Date.parse('2026-12-08T12:00:00Z');
const station: MachineSpec = { id: 's', kind: 'station', x: 0, y: 0, w: 5, h: 4, name: 'Build', exec: 'agent', outcomes: ['ok'], cap: 2 };
const layout: FactoryLayout = { version: 2, w: 0, h: 0, machines: [station] };
const ticket = (id: string, phase: FactoryTicket['phase'], more: Partial<FactoryTicket> = {}): FactoryTicket => ({
  ticketId: id, machineId: 's', info: null, x: 0, y: 0, phase, p: 0.5, fx: 1, fy: 0, outcome: '', released: false, since: '2026-12-08T11:00:00Z', runId: null, note: '', handedAt: '2026-12-08T11:00:00Z', ...more,
});
const state = (tickets: FactoryTicket[]): ViewState => ({ layout, tickets, arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null });
/** Seen close enough for the head's words to be read (the run clock is not written smaller than they are). */
const paint = (tickets: FactoryTicket[], skin: FleexSkin = new FleexSkin(), z = 60) => {
  const r = recording(), v = new FactoryView(r.cv, skin);
  Object.assign(v.cam, { x: 2.5, y: 2, z });
  v.draw(state(tickets), 0);
  return r;
};
const CLOCK = /^\d+(s|m|h \d\dm)$/;

describe('a station at work', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    vi.spyOn(document, 'createElement').mockImplementation(() => recording().cv as unknown as HTMLElement);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('sweeps a light round its edge, and each run says in its own place how long it has been going, the wait before it left out', () => {
    const r = paint([
      ticket('a', 'running', { since: '2026-12-08T11:40:00Z', runStartedAt: '2026-12-08T11:47:30Z' }),
      ticket('b', 'running', { runStartedAt: '2026-12-08T11:57:00Z' }),
    ]);
    expect(r.conic.length).toBeGreaterThan(0);
    /* one clock a run, none on the head: both places are shown */
    expect(r.written.filter((t) => CLOCK.test(t)).sort()).toEqual(['12m', '3m']);
  });

  it('puts no clock on a place whose ticket waits', () => {
    const r = paint([ticket('a', 'running', { runStartedAt: '2026-12-08T11:57:00Z' }), ticket('b', 'wait')]);
    expect(r.written.filter((t) => CLOCK.test(t))).toEqual(['3m']);
  });

  it('keeps a clock on its head for the runs no place shows: the oldest of them', () => {
    const r = paint([
      ticket('a', 'running', { runStartedAt: '2026-12-08T11:57:00Z' }),
      ticket('b', 'running', { runStartedAt: '2026-12-08T11:50:00Z' }),
      ticket('c', 'running', { runStartedAt: '2026-12-08T11:30:00Z' }),
    ]);
    const clocks = r.written.filter((t) => CLOCK.test(t));
    expect(clocks).toHaveLength(3);
    expect(clocks).toContain('30m');
  });

  it('keeps its sweep but not its clock when seen from too far to read it', () => {
    const r = paint([ticket('a', 'running', { runStartedAt: '2026-12-08T11:47:30Z' })], new FleexSkin(), 18);
    expect(r.conic.length).toBeGreaterThan(0);
    expect(r.written.some((t) => CLOCK.test(t))).toBe(false);
  });

  it('paints nothing of it at rest: no sweep, no run clock', () => {
    const r = paint([ticket('a', 'wait')]);
    expect(r.conic).toEqual([]);
    expect(r.written.some((t) => CLOCK.test(t))).toBe(false);
  });

  it('is left to the neon skin as it was: no sweep, no run clock', () => {
    const r = paint([ticket('a', 'running', { runStartedAt: '2026-12-08T11:47:30Z' })], new NeonSkin());
    expect(r.conic).toEqual([]);
    expect(r.written).not.toContain('12m');
  });
});

describe('a zone\'s count', () => {
  it('is a ghost at zero and plain, in the zone\'s colour, as soon as anything is in the zone, on either theme', () => {
    expect(zoneCountAlpha(0, false)).toBe(0.14);
    expect(zoneCountAlpha(0, true)).toBe(0.22);
    expect(zoneCountAlpha(1, false)).toBe(0.85);
    expect(zoneCountAlpha(2, true)).toBe(0.85);
  });
});
