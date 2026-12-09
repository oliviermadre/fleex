/**
 * The end of a run, seen live over its station (#959): someone watching the floor sees that a station has just finished
 * a run and how it went. Only a run seen ending counts: a floor opened on tickets already done says nothing, and nor
 * does a run that ends in a question or a ticket that leaves the floor.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishText, FloorScene, GAIN_S, type Scene } from './scene';
import type { ViewState } from './renderer';
import type { FactoryLayout, FactoryTicket, MachineSpec } from './types';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const agent: MachineSpec = { id: 's', kind: 'station', x: 2, y: 0, w: 5, h: 4, name: 'Build', exec: 'agent', outcomes: ['ok'], cap: 2 };
const other: MachineSpec = { ...agent, id: 't', x: 10 };
const zone: MachineSpec = { id: 'z', kind: 'zone', x: 20, y: 0, w: 2, h: 2, name: 'Z', release: 'manual' } as MachineSpec;
const layout = (...machines: MachineSpec[]): FactoryLayout => ({ version: 2, w: 0, h: 0, machines });
const ticket = (id: string, machineId: string | null, phase: FactoryTicket['phase'], more: Partial<FactoryTicket> = {}): FactoryTicket => ({
  ticketId: id, machineId, info: null, x: 0, y: 0, phase, p: 0.5, fx: 1, fy: 0, outcome: '', released: false, since: '2026-12-08T11:00:00Z', runId: 'r1', note: '', handedAt: '2026-12-08T11:00:00Z', ...more,
});
const state = (L: FactoryLayout, tickets: FactoryTicket[]): ViewState => ({ layout: L, tickets, arms: new Map(), selMachine: null, selMany: [], marquee: null, selTicket: null, hoverMachine: null, edit: false, ghost: null, drag: null });
const running = (id = 'a', m = 's', more: Partial<FactoryTicket> = {}) => ticket(id, m, 'running', { runStartedAt: '2026-12-08T11:56:00Z', ...more });
/** A scene that saw these frames one after another, a sixtieth of a second apart: the last one. */
const frames = (L: FactoryLayout, ...seen: FactoryTicket[][]): { sc: FloorScene; S: Scene } => {
  const sc = new FloorScene();
  let S!: Scene;
  for (const tickets of seen) S = sc.build(state(L, tickets), 1 / 60);
  return { sc, S };
};

describe('the end of a run, in words', () => {
  it('says how long a run that succeeded took and what it cost, the cost left out when it is not known', () => {
    expect(finishText(true, 240_000, 0.42)).toBe('✓ 4m · $0.42');
    expect(finishText(true, 42_000, null)).toBe('✓ 42s');
    expect(finishText(true, 42_000, undefined)).toBe('✓ 42s');
    expect(finishText(true, 1000, 0.004)).toBe('✓ 1s · <$0.01');
  });
  it('says only that a run failed: no time, no cost', () => {
    expect(finishText(false, 240_000, 0.42)).toBe('✖ failed');
  });
});

describe('the end of a run, seen by the scene', () => {
  beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(NOW); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('sees a run end well over its station, with the time and the cost the server told', () => {
    const L = layout(agent), { S } = frames(L, [running()], [ticket('a', 's', 'out', { lastRun: { ok: true, ms: 240_000, costUsd: 0.42 } })]);
    expect(S.finishes).toEqual([{ m: agent, ok: true, text: '✓ 4m · $0.42', k: expect.any(Number), seed: expect.any(Number) }]);
    /* it keeps the floor moving while it lasts, so the loop draws it smoothly even on a floor that is stopped */
    expect(S.moving).toBe(true);
  });

  it('works the time out from when the run was seen starting when the server does not say (an older server), without a cost', () => {
    const { S } = frames(layout(agent), [running()], [ticket('a', 's', 'out')]);
    expect(S.finishes.map((f) => f.text)).toEqual(['✓ 4m']);
  });

  it('sees a run fail, and says so without time or cost', () => {
    const { S } = frames(layout(agent), [running()], [ticket('a', 's', 'failed', { note: 'Run interrupted', lastRun: { ok: false, ms: 1000, costUsd: 0.1 } })]);
    expect(S.finishes.map((f) => [f.ok, f.text])).toEqual([[false, '✖ failed']]);
  });

  it('says nothing of a run that asks a question, goes to review or aside', () => {
    for (const phase of ['question', 'review', 'aside'] as const) expect(frames(layout(agent), [running()], [ticket('a', 's', phase)]).S.finishes).toEqual([]);
  });

  it('says nothing of a ticket that left the floor during its run, or was moved out of its station', () => {
    expect(frames(layout(agent), [running()], []).S.finishes).toEqual([]);
    expect(frames(layout(agent, zone), [running()], [ticket('a', 'z', 'out')]).S.finishes).toEqual([]);
  });

  it('says nothing of tickets already done when the floor is first seen: only an end seen live counts', () => {
    expect(frames(layout(agent), [ticket('a', 's', 'out', { lastRun: { ok: true, ms: 1000, costUsd: 0.1 } })]).S.finishes).toEqual([]);
    expect(frames(layout(agent), [ticket('a', 's', 'out')], [ticket('a', 's', 'out')]).S.finishes).toEqual([]);
  });

  it('says nothing when the ticket seen done is in another run than the one seen running', () => {
    expect(frames(layout(agent), [running('a', 's', { runId: 'r1' })], [ticket('a', 's', 'out', { runId: 'r2' })]).S.finishes).toEqual([]);
  });

  it('lasts as long as a « +N » over an exit, then is gone', () => {
    const L = layout(agent), sc = new FloorScene();
    sc.build(state(L, [running()]), 1 / 60);
    const done = [ticket('a', 's', 'out')];
    expect(sc.build(state(L, done), 1 / 60).finishes).toHaveLength(1);
    expect(sc.build(state(L, done), GAIN_S / 2).finishes[0]!.k).toBeCloseTo(0.5, 1);
    expect(sc.build(state(L, done), GAIN_S / 2).finishes).toEqual([]);
  });

  it('holds one end a station: a second run that ends there replaces the first, started again', () => {
    const L = layout(agent), sc = new FloorScene();
    sc.build(state(L, [running('a'), running('b')]), 1 / 60);
    sc.build(state(L, [ticket('a', 's', 'out'), running('b')]), 1 / 60);
    sc.build(state(L, [ticket('a', 's', 'out'), running('b')]), 0.3);
    const S = sc.build(state(L, [ticket('a', 's', 'out'), ticket('b', 's', 'failed')]), 1 / 60);
    expect(S.finishes.map((f) => [f.text, f.k < 0.05])).toEqual([['✖ failed', true]]);
  });

  it('shows the ends of different stations side by side', () => {
    const { S } = frames(layout(agent, other), [running('a', 's'), running('b', 't')], [ticket('a', 's', 'out'), ticket('b', 't', 'failed')]);
    expect(S.finishes.map((f) => f.m.id)).toEqual(['s', 't']);
  });

  it('lets an end go once its station is no longer on the floor shown, and does not bring it back', () => {
    const L = layout(agent), elsewhere = layout(other), sc = new FloorScene();
    sc.build(state(L, [running()]), 1 / 60);
    sc.build(state(L, [ticket('a', 's', 'out')]), 1 / 60);
    expect(sc.build(state(elsewhere, []), 1 / 60).finishes).toEqual([]);
    expect(sc.build(state(L, [ticket('a', 's', 'out')]), 1 / 60).finishes).toEqual([]);
  });
});
