/**
 * The floors of the factory from the command line: how one is named (its number from the ground, its name, its id),
 * which floor each command reads or writes, and what a ticket's change of floor sends.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { apiGet, apiPost, apiCall, apiPatch, apiPut } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiCall: vi.fn(), apiPatch: vi.fn(), apiPut: vi.fn() }));
vi.mock('../../src/core/api.ts', () => ({ apiBase: () => 'http://localhost:9999', apiGet, apiPost, apiCall, apiPatch, apiPut, apiDelete: vi.fn(), LLM_TIMEOUT_MS: 1 }));

import { setJsonMode } from '../../src/core/colors.ts';
import { onFloor, pickFloor, spansFloors, tokenHeaders, tokenRows, type FactoryFloor, type FloorMachine, type FloorToken } from '../../src/commands/factory/_shared.ts';
import { mergeStats } from '../../src/commands/factory/stats/index.ts';
import moveDef from '../../src/commands/factory/ticket/move/index.ts';
import releaseDef from '../../src/commands/factory/ticket/release/index.ts';
import listDef from '../../src/commands/factory/ticket/list/index.ts';
import addDef from '../../src/commands/factory/machine/add/index.ts';
import editDef from '../../src/commands/factory/floor/edit/index.ts';
import removeDef from '../../src/commands/factory/floor/remove/index.ts';
import importDef from '../../src/commands/factory/layout/import/index.ts';
import statusDef from '../../src/commands/factory/status/index.ts';

const API = 'http://localhost:9999/api/factory';
const floor = (over: Partial<FactoryFloor>): FactoryFloor => ({ id: 'default', name: 'Product', color: '#60a5fa', position: 1, home: true, machines: 4, tickets: 2, items: 0, running: 0, needs: 0, ...over });
const FLOORS = [floor({}), floor({ id: 'f-11111111', name: 'Dev', position: 2, home: false }), floor({ id: 'f-22222222', name: 'Dev QA', position: 3, home: false, tickets: 3, items: 1 })];
const token = (over: Partial<FloorToken>): FloorToken => ({
  id: 'aaaaaaaa-0000-0000-0000-000000000001', kind: 'ticket', displayId: 42, title: 'A ticket', type: 'fix', priority: 'high', status: 'todo', tags: [],
  machineId: 'm1', where: 'Inbound', phase: 'zone', state: 'Waiting', outcome: '', released: false, note: '', since: '2026-01-01T00:00:00Z', handedAt: '2026-01-01T00:00:00Z',
  need: null, actions: ['move'], outcomes: [], floorId: 'default', floor: 'Product', ...over,
});
const machine = (over: Partial<FloorMachine>): FloorMachine => ({ id: 'bbbbbbbb-0000-0000-0000-000000000001', kind: 'station', name: 'Triage', x: 0, y: 0, w: 5, h: 5, holds: 0, needs: 0, floorId: 'default', floor: 'Product', ...over });

function exits(): { stderr: () => string; restore: () => void } {
  const out: string[] = [];
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit'); }) as never);
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => { out.push(String(chunk)); return true; }) as never);
  return { stderr: () => out.join(''), restore: () => { exit.mockRestore(); err.mockRestore(); } };
}
async function captureStdout(fn: () => Promise<void>): Promise<string> {
  const chunks: string[] = [], original = process.stdout.write;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  process.stdout.write = ((chunk: any) => { chunks.push(String(chunk)); return true; }) as any;
  try { await fn(); } finally { process.stdout.write = original; }
  return chunks.join('');
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (def: { action: unknown }, ...args: unknown[]): Promise<void> => (def.action as any)(...args);

/** The routes a command reads, by the end of their address. */
function serve(routes: Record<string, unknown>): void {
  apiGet.mockImplementation(async (url: string) => {
    const path = url.slice(API.length);
    if (!(path in routes)) throw new Error(`unexpected GET ${path}`);
    return routes[path];
  });
}

describe('pickFloor', () => {
  it('reads a number as a position counted from the ground', () => {
    expect(pickFloor(FLOORS, '1').id).toBe('default');
    expect(pickFloor(FLOORS, '3').name).toBe('Dev QA');
  });

  it('finds a floor by its id, the start of it, or its name whatever the case, an exact name before a longer one', () => {
    expect(pickFloor(FLOORS, 'f-11111111').name).toBe('Dev');
    expect(pickFloor(FLOORS, 'f-2').name).toBe('Dev QA');
    expect(pickFloor(FLOORS, 'dev').id).toBe('f-11111111');
    expect(pickFloor(FLOORS, 'dev q').id).toBe('f-22222222');
    expect(pickFloor(FLOORS, 'PRODUCT').home).toBe(true);
  });

  it('refuses what matches no floor or several, with the floors to choose from', () => {
    const x = exits();
    expect(() => pickFloor(FLOORS, '9')).toThrow('exit');
    expect(x.stderr()).toContain('fleex factory floor list');
    expect(() => pickFloor(FLOORS, 'f-')).toThrow('exit');
    expect(x.stderr()).toContain('matches several floors');
    expect(() => pickFloor(FLOORS, '  ')).toThrow('exit');
    x.restore();
  });
});

describe('which floor a route is about', () => {
  it('names the floor in the address, after what the address already asks', () => {
    expect(onFloor('/tickets', 'f-11111111')).toBe('/tickets?floor=f-11111111');
    expect(onFloor('/stats?days=7', 'f-11111111')).toBe('/stats?days=7&floor=f-11111111');
    expect(onFloor('/tickets')).toBe('/tickets');
  });

  it('says the floor of each row only when the rows are of several', () => {
    const here = [token({}), token({ id: 'a2', displayId: 7 })], both = [...here, token({ id: 'a3', displayId: 8, floorId: 'f-11111111', floor: 'Dev' })];
    expect(spansFloors(here)).toBe(false);
    expect(spansFloors(both)).toBe(true);
    expect(tokenHeaders(true)).toContain('FLOOR');
    expect(tokenHeaders()).not.toContain('FLOOR');
    expect(tokenRows(both, true)[2]![2]).toBe('Dev');
    expect(tokenRows(here)[0]).toHaveLength(tokenHeaders().length);
  });
});

describe('a ticket from one floor to another', () => {
  beforeEach(() => { apiGet.mockReset(); apiPost.mockReset(); apiCall.mockReset(); apiPost.mockResolvedValue({}); setJsonMode(true); });
  afterEach(() => { setJsonMode(false); });

  it('sends it to the Inbound of the floor --floor names', async () => {
    serve({ '/floors': { floors: FLOORS }, '/tickets': [token({})] });
    apiCall.mockResolvedValue(token({ floorId: 'f-11111111', floor: 'Dev' }));
    const out = await captureStdout(() => run(moveDef, '42', { floor: 'Dev' }));
    expect(apiPost.mock.calls).toEqual([[`${API}/tickets/aaaaaaaa-0000-0000-0000-000000000001/send`, { floorId: 'f-11111111' }]]);
    expect(JSON.parse(out)).toMatchObject({ floor: 'Dev' });
  });

  it('changes floor first when the machine named stands on another one, then puts it there', async () => {
    const far = machine({ id: 'cccccccc-0000-0000-0000-000000000009', name: 'Build', floorId: 'f-11111111', floor: 'Dev' });
    serve({ '/machines': [machine({}), far], '/tickets': [token({})] });
    apiCall.mockResolvedValue(token({ floorId: 'f-11111111', floor: 'Dev', where: 'Build' }));
    await captureStdout(() => run(moveDef, '42', { to: 'Build' }));
    expect(apiPost.mock.calls.map((c) => c[0].slice(API.length))).toEqual(['/tickets/aaaaaaaa-0000-0000-0000-000000000001/send', '/tickets/aaaaaaaa-0000-0000-0000-000000000001/move']);
    expect(apiPost.mock.calls[0]![1]).toEqual({ floorId: 'f-11111111' });
    expect(apiPost.mock.calls[1]![1]).toMatchObject({ machineId: far.id });
  });

  it('release says by which arm with --arm, and nothing without it', async () => {
    serve({ '/tickets': [token({})] });
    apiCall.mockResolvedValue(token({}));
    await captureStdout(() => run(releaseDef, '42', { arm: 'B' }));
    await captureStdout(() => run(releaseDef, '42', {}));
    expect(apiPost.mock.calls).toEqual([
      [`${API}/tickets/aaaaaaaa-0000-0000-0000-000000000001/release`, { arm: 'B' }],
      [`${API}/tickets/aaaaaaaa-0000-0000-0000-000000000001/release`, {}],
    ]);
  });

  it('does not send it anywhere for a machine of its own floor', async () => {
    serve({ '/machines': [machine({})], '/tickets': [token({})] });
    apiCall.mockResolvedValue(token({ where: 'Triage' }));
    await captureStdout(() => run(moveDef, '42', { to: 'Triage' }));
    expect(apiPost.mock.calls.map((c) => c[0].slice(API.length))).toEqual(['/tickets/aaaaaaaa-0000-0000-0000-000000000001/move']);
  });

  it('refuses the floor it already stands on, and a move that says nowhere', async () => {
    serve({ '/floors': { floors: FLOORS }, '/tickets': [token({})] });
    setJsonMode(false);
    const x = exits();
    await expect(run(moveDef, '42', { floor: '1' })).rejects.toThrow('exit');
    expect(x.stderr()).toContain('already on this floor');
    await expect(run(moveDef, '42', {})).rejects.toThrow('exit');
    expect(apiPost).not.toHaveBeenCalled();
    x.restore();
  });
});

describe('what a command reads and writes, floor by floor', () => {
  beforeEach(() => { apiGet.mockReset(); apiPost.mockReset(); apiCall.mockReset(); apiPatch.mockReset(); apiPut.mockReset(); setJsonMode(true); });
  afterEach(() => { setJsonMode(false); });

  it('lists the tickets of every floor, or of the one named', async () => {
    serve({ '/floors': { floors: FLOORS }, '/tickets': [token({}), token({ id: 'a3', floorId: 'f-11111111', floor: 'Dev' })], '/tickets?floor=f-11111111': [token({ id: 'a3', floorId: 'f-11111111', floor: 'Dev' })] });
    expect(JSON.parse(await captureStdout(() => run(listDef, {})))).toHaveLength(2);
    expect(JSON.parse(await captureStdout(() => run(listDef, { floor: '2' }))).map((t: FloorToken) => t.floor)).toEqual(['Dev']);
  });

  it('builds a machine on the floor named, on the home floor when none is', async () => {
    serve({ '/floors': { floors: FLOORS } });
    apiPost.mockImplementation(async (_url: string, body: Record<string, unknown>) => ({ machines: [{ ...body, id: 'z1' }] }));
    await captureStdout(() => run(addDef, 'zone', { x: '2', y: '2', floor: 'Dev QA' }));
    await captureStdout(() => run(addDef, 'zone', { x: '2', y: '2' }));
    expect(apiPost.mock.calls.map((c) => c[0].slice(API.length))).toEqual(['/machines?floor=f-22222222', '/machines']);
  });

  it('moves a floor one place up or down, to the place given, and refuses two at once', async () => {
    serve({ '/floors': { floors: FLOORS } });
    apiPatch.mockResolvedValue({ floor: FLOORS[1], floors: FLOORS });
    await captureStdout(() => run(editDef, 'Dev', { up: true }));
    await captureStdout(() => run(editDef, '3', { down: true, name: 'Release' }));
    await captureStdout(() => run(editDef, 'f-22222222', { position: '1' }));
    expect(apiPatch.mock.calls).toEqual([
      [`${API}/floors/f-11111111`, { position: 3 }],
      [`${API}/floors/f-22222222`, { name: 'Release', position: 2 }],
      [`${API}/floors/f-22222222`, { position: 1 }],
    ]);
    const x = exits();
    await expect(run(editDef, 'Dev', { up: true, down: true })).rejects.toThrow('exit');
    await expect(run(editDef, 'Dev', {})).rejects.toThrow('exit');
    x.restore();
  });

  it('removes a floor and says how many went to the home floor', async () => {
    serve({ '/floors': { floors: FLOORS } });
    apiCall.mockResolvedValue({ removed: 'f-22222222', moved: 4 });
    const out = await captureStdout(() => run(removeDef, 'Dev QA', { force: true }));
    expect(apiCall).toHaveBeenCalledWith('DELETE', `${API}/floors/f-22222222`);
    expect(JSON.parse(out)).toEqual({ ok: true, removed: 'f-22222222', name: 'Dev QA', movedToHome: 4 });
  });

  it('replaces one floor on import, and counts that floor alone: the home floor when none is named', async () => {
    const one = { machines: { zone: 1 }, tickets: 0, items: 0, needsByKind: {} };
    serve({ '/floors': { floors: FLOORS }, '/overview?floor=default': one, '/overview?floor=f-11111111': one });
    apiPut.mockResolvedValue({});
    await captureStdout(() => run(importDef, undefined, { layout: '{"machines":[]}', force: true }));
    await captureStdout(() => run(importDef, undefined, { layout: '{"machines":[]}', force: true, floor: 'Dev' }));
    expect(apiPut.mock.calls.map((c) => c[0].slice(API.length))).toEqual(['/layout?floor=default', '/layout?floor=f-11111111']);
  });

  it('gives each floor in the status of a factory that has several', async () => {
    const o = { floor: { id: 'default', name: 'Product' }, halted: false, limits: { maxRunsPerHour: 20, maxConcurrentRuns: 3 }, runsLastHour: 0, running: 0, tickets: 5, items: 1, needs: 0, needsByKind: {}, machines: { zone: 3 }, idleStations: [], notice: null,
      floors: FLOORS.map((f) => ({ id: f.id, name: f.name, tickets: f.tickets, items: f.items, needs: 0, machines: 1 })) };
    serve({ '/status': { supported: true, enabled: true }, '/overview': o });
    setJsonMode(false);
    const out = await captureStdout(() => run(statusDef, {}));
    expect(out).toContain('Dev QA');
    expect(out).toContain('3 ticket(s), 1 item(s)');
  });
});

describe('the stats of several floors as one', () => {
  const stats = (runs: number, shipped: number, avgLeadMs: number | null, name: string) => ({
    since: 'a', until: 'b', days: 7, exits: { Shipped: shipped },
    machines: [{ machineId: name, name, executor: 'agent', onFloor: true, runs, completed: runs, failed: 0, questions: 0, avgRunMs: 1, avgHumanMs: null, humanWaits: 0, humanMs: 0, costUsd: 1, outcomes: {} }],
    totals: { runs, failed: 0, questions: 0, costUsd: runs, shipped, avgLeadMs, humanMs: 10 },
  });

  it('adds the totals up, weighs the lead time by what shipped, and says the floor of each machine', () => {
    const s = mergeStats([{ floor: { name: 'Product' }, value: stats(2, 1, 1000, 'Triage') }, { floor: { name: 'Dev' }, value: stats(4, 3, 3000, 'Build') }, { floor: { name: 'QA' }, value: stats(0, 0, null, 'Check') }]);
    expect(s.totals).toEqual({ runs: 6, failed: 0, questions: 0, costUsd: 6, shipped: 4, avgLeadMs: 2500, humanMs: 30 });
    expect(s.machines.map((m) => m.name)).toEqual(['Product › Triage', 'Dev › Build', 'QA › Check']);
    expect(s.exits).toEqual({ Shipped: 4 });
  });

  it('leaves the stats of a single floor as they are', () => {
    const one = stats(2, 1, 1000, 'Triage');
    expect(mergeStats([{ floor: null, value: one }])).toBe(one);
  });
});
