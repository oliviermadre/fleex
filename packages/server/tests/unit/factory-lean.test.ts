/**
 * The three lean additions to the Factory: arms that read the clock (`waited`, `clock`), the splitter (a station that
 * makes several tickets of one) and the zones that let out by lots, whose members are frozen when the lot forms.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FactoryEngine, normaliseLayout } from '../../src/factory/engine.js';
import { evaluate, inClockWindow, normaliseList, durationMs, waitedUntil } from '../../src/factory/conditions.js';
import { applySplit, readPlan, normaliseSplit, bornOfSplit, type SplitOrigin, type SplitWrites } from '../../src/factory/split.js';
import { dueLot, lotBrief, lotComment, normaliseBatch, normaliseHours, releaseBrief, zoneGap } from '../../src/factory/lots.js';
import { slotCron } from '../../src/factory/zoneHours.js';
import { normaliseRules } from '../../src/factory/dispatch.js';
import type { FactoryStorePort, LotStorePort } from '../../src/factory/factory-store.port.js';
import type { StationRunResult } from '../../src/factory/station-runner.js';
import type { ArmCondition, FactoryLayout, FactoryLotRow, FactoryTicketInfo, FactoryTicketRow, MachineSpec, StationSpec, ZoneSpec } from '../../src/factory/types.js';

const at = (iso: string) => Date.parse(iso);

describe('arm conditions on time', () => {
  it('reads a duration', () => {
    expect([durationMs('90s'), durationMs('45m'), durationMs('2h'), durationMs('3d'), durationMs('2 h'), durationMs('0m'), durationMs('h')]).toEqual([90_000, 2_700_000, 7_200_000, 259_200_000, null, null, null]);
  });

  it('waited holds once the ticket has stood long enough, and never without a since', () => {
    const c: ArmCondition = { field: 'waited', op: 'gte', values: ['1h'] }, since = '2026-03-02T10:00:00.000Z';
    expect(evaluate(c, null, '', at('2026-03-02T10:59:59Z'), since)).toBe('no');
    expect(evaluate(c, null, '', at('2026-03-02T11:00:00Z'), since)).toBe('yes');
    expect(evaluate(c, null, '', at('2026-03-03T11:00:00Z'))).toBe('no');
    expect(waitedUntil([c], since, at('2026-03-02T10:30:00Z'))).toBe(at('2026-03-02T11:00:00Z'));
    expect(waitedUntil([c], since, at('2026-03-02T12:00:00Z'))).toBeNull();
  });

  it('clock holds inside its window, on its days, in its time zone', () => {
    /* Monday 2 March 2026, 09:30 in Paris (08:30 UTC) */
    const monday = at('2026-03-02T08:30:00Z');
    expect(inClockWindow(['mon,tue,wed,thu,fri', '09:00', '18:00', 'Europe/Paris'], monday)).toBe(true);
    expect(inClockWindow(['mon,tue,wed,thu,fri', '09:00', '18:00', 'UTC'], monday)).toBe(false);
    expect(inClockWindow(['sat,sun', '09:00', '18:00', 'Europe/Paris'], monday)).toBe(false);
    expect(inClockWindow(['*', '09:00', '18:00', 'Europe/Paris'], at('2026-03-02T17:00:00Z'))).toBe(false);   // 18:00: shut
    expect(evaluate({ field: 'clock', op: 'is_not', values: ['*', '09:00', '18:00', 'Europe/Paris'] }, null, '', monday)).toBe('no');
  });

  it('a window that shuts before it opens runs past midnight, and belongs to the day it opened on', () => {
    const night = ['fri', '22:00', '06:00', 'UTC'];
    expect(inClockWindow(night, at('2026-03-06T23:00:00Z'))).toBe(true);    // Friday night
    expect(inClockWindow(night, at('2026-03-07T05:00:00Z'))).toBe(true);    // Saturday, before it shuts
    expect(inClockWindow(night, at('2026-03-07T23:00:00Z'))).toBe(false);   // Saturday night
    expect(inClockWindow(night, at('2026-03-06T05:00:00Z'))).toBe(false);   // Friday morning: Thursday's night is not on
  });

  it('keeps what can be evaluated', () => {
    expect(normaliseList([
      { field: 'waited', op: 'is', values: ['2H'] }, { field: 'waited', op: 'gte', values: ['soon'] },
      { field: 'clock', op: 'is', values: ['fri,mon,nope', '09:00', '18:00', 'Europe/Paris'] },
      { field: 'clock', op: 'is', values: ['*', '9h', '18:00', 'UTC'] }, { field: 'clock', op: 'is', values: ['*', '09:00', '18:00', 'Mars/Olympus'] },
      { field: 'clock', op: 'is_not', values: ['mon,tue,wed,thu,fri,sat,sun', '00:00', '00:00'] },
    ] as ArmCondition[])).toEqual([
      { field: 'waited', op: 'gte', values: ['2h'] },
      { field: 'clock', op: 'is', values: ['mon,fri', '09:00', '18:00', 'Europe/Paris'] },
      { field: 'clock', op: 'is_not', values: ['*', '00:00', '00:00', 'UTC'] },
    ]);
  });

  it('a toll and a dispatch rule cannot wait: waited is dropped from them, the clock is kept', () => {
    const when = [{ field: 'waited', op: 'gte', values: ['1h'] }, { field: 'clock', op: 'is', values: ['*', '09:00', '18:00', 'UTC'] }] as ArmCondition[];
    expect(normaliseRules([{ when, to: 'day' }])[0]!.when.map((c) => c.field)).toEqual(['clock']);
    const layout = normaliseLayout({ w: 10, h: 10, machines: [{ id: 'b', kind: 'belt', x: 1, y: 1, w: 1, h: 1, dir: 0, toll: { when, out: 1 } }] } as FactoryLayout);
    expect((layout.machines[0] as { toll: { when: ArmCondition[] } }).toll.when.map((c) => c.field)).toEqual(['clock']);
  });
});

// ---------- the splitter ----------

const origin: SplitOrigin = { id: 'T1', displayId: 12, boardId: 'b1', title: 'Rebuild billing', description: 'Everything about billing.', type: 'build', priority: 'high', tags: ['billing'], repos: ['acme/api'] };
const two = [{ title: 'Invoices', description: 'Build invoices.' }, { title: 'Refunds', description: 'Build refunds.', type: 'fix', priority: 'nope' }];

function fakeWrites(over: Partial<SplitWrites> = {}) {
  const log: string[] = [], tickets = new Map<string, { displayId: number; tags: string[]; repos: string[]; type: string; priority: string; title: string }>(), epics = new Map<string, { name: string; description: string; members: string[] }>(), comments: [string, string][] = [];
  let n = 100;
  const w: SplitWrites = {
    ticketsTagged: async (_b, tag) => [...tickets].filter(([, t]) => t.tags.includes(tag)).map(([id, t]) => ({ id, displayId: t.displayId })),
    createEpic: async (i) => { const id = `E${epics.size + 1}`; epics.set(id, { name: i.name, description: i.description, members: [] }); log.push(`epic ${i.name}`); return { id, name: i.name }; },
    removeEpic: async (id) => { epics.delete(id); log.push(`-epic ${id}`); },
    createTicket: async (i) => { const id = `N${++n}`; tickets.set(id, { displayId: n, tags: i.tags, repos: i.repos, type: i.type, priority: i.priority, title: i.title }); log.push(`ticket ${i.title}`); return { id, displayId: n }; },
    removeTicket: async (id) => { tickets.delete(id); log.push(`-ticket ${id}`); },
    addToEpic: async (t, e) => { epics.get(e)!.members.push(t); },
    comment: async (t, _a, body) => { comments.push([t, body]); },
    cancel: async (t) => { log.push(`cancel ${t}`); },
    ...over,
  };
  return { w, log, tickets, epics, comments };
}

describe('the splitter', () => {
  it('reads a plan whole, or not at all', () => {
    const s = normaliseSplit({ max: 3 });
    expect(readPlan({ decision: 'pass', reason: 'small' }, s, origin)).toEqual({ kind: 'pass', reason: 'small' });
    expect(readPlan({ decision: 'split', tickets: [two[0]] }, s, origin).kind).toBe('invalid');
    expect(readPlan({ decision: 'split', tickets: [...two, ...two] }, s, origin)).toMatchObject({ kind: 'invalid', reason: expect.stringContaining('3 at most') });
    expect(readPlan({ decision: 'split', tickets: [two[0], { title: 'No text' }] }, s, origin).kind).toBe('invalid');
    expect(readPlan({ decision: 'split', tickets: [two[0], two[0]] }, s, origin).kind).toBe('invalid');
    expect(readPlan({ decision: 'epic', tickets: two }, s, origin)).toMatchObject({ kind: 'invalid', reason: 'the epic has no name' });
    const plan = readPlan({ decision: 'epic', reason: 'big', epic: { name: 'Billing v2', description: 'Shared context' }, tickets: two }, s, origin);
    expect(plan).toMatchObject({ kind: 'epic', epic: { name: 'Billing v2' }, tickets: [{ title: 'Invoices', type: null }, { title: 'Refunds', type: 'fix', priority: null }] });
  });

  it('follows the station: always an epic, or never', () => {
    expect(readPlan({ decision: 'split', tickets: two }, normaliseSplit({ epic: 'always' }), origin)).toMatchObject({ kind: 'epic', epic: { name: 'Rebuild billing', description: 'Everything about billing.' } });
    expect(readPlan({ decision: 'epic', epic: { name: 'X' }, tickets: two }, normaliseSplit({ epic: 'never' }), origin).kind).toBe('split');
    expect(normaliseSplit({ max: 500, epic: 'sometimes' })).toEqual({ max: 20, epic: 'auto' });
  });

  it('promotes a ticket to an epic: the tickets carry where they come from, the origin is cancelled last', async () => {
    const f = fakeWrites();
    const plan = readPlan({ decision: 'epic', reason: 'Too big for one ticket.', epic: { name: 'Billing v2', description: 'Shared context' }, tickets: two }, normaliseSplit({}), origin);
    const res = await applySplit(f.w, { name: 'Splitter' }, origin, plan as never);
    expect(res.outcome).toBe('promoted');
    expect(res.born).toEqual(['N101', 'N102']);
    expect(f.log).toEqual(['epic Billing v2', 'ticket Invoices', 'ticket Refunds', 'cancel T1']);
    expect([...f.epics.values()][0]).toMatchObject({ members: ['N101', 'N102'], description: expect.stringContaining('Source: Ticket #12 — Rebuild billing') });
    expect(f.tickets.get('N101')).toMatchObject({ tags: ['billing', 'from:12'], repos: ['acme/api'], type: 'build', priority: 'high' });
    expect(f.tickets.get('N102')).toMatchObject({ type: 'fix', priority: 'high' });
    const [first, , last] = f.comments;
    expect(first![1]).toContain('Generated by Splitter from ticket #12');
    expect(first![1]).toContain('source of the epic **Billing v2**');
    expect(last![0]).toBe('T1');
    expect(last![1]).toContain('#101 Invoices');
    expect(bornOfSplit(f.tickets.get('N101')!.tags)).toBe(true);
  });

  it('a plain split makes no epic', async () => {
    const f = fakeWrites();
    const res = await applySplit(f.w, { name: 'S' }, origin, { kind: 'split', reason: '', tickets: two.map((t) => ({ ...t, type: null, priority: null })) });
    expect(res).toMatchObject({ outcome: 'split', epicId: null });
    expect(f.epics.size).toBe(0);
  });

  it('undoes what it created when it cannot finish, and leaves the origin as it was', async () => {
    let calls = 0;
    const f = fakeWrites();
    const create = f.w.createTicket;
    f.w.createTicket = async (i) => { if (++calls === 2) throw new Error('board is gone'); return create(i); };
    await expect(applySplit(f.w, { name: 'S' }, origin, readPlan({ decision: 'epic', epic: { name: 'E' }, tickets: two }, normaliseSplit({}), origin) as never)).rejects.toThrow('board is gone');
    expect(f.tickets.size).toBe(0);
    expect(f.epics.size).toBe(0);
    expect(f.log).not.toContain('cancel T1');
  });

  it('refuses to split again a ticket whose first split left tickets behind', async () => {
    const f = fakeWrites();
    f.tickets.set('old', { displayId: 40, tags: ['from:12'], repos: [], type: '', priority: '', title: 'old' });
    await expect(applySplit(f.w, { name: 'S' }, origin, { kind: 'split', reason: '', tickets: [] })).rejects.toThrow('already split: #40');
  });

  it('is a station with its own ways out', () => {
    const layout = normaliseLayout({ w: 20, h: 20, machines: [{ id: 's', kind: 'station', x: 1, y: 1, w: 5, h: 4, name: 'Splitter', exec: 'split', ref: 'architect', outcomes: ['whatever'], cap: 2, split: { max: 4 }, model: 'm' } as StationSpec] });
    expect(layout.machines[0]).toMatchObject({ exec: 'split', outcomes: ['promoted', 'split', 'pass'], split: { max: 4, epic: 'auto' }, model: 'm' });
  });
});

// ---------- a floor to run them on ----------

class Memory implements LotStorePort {
  tickets = new Map<string, FactoryTicketRow>(); floors = new Map<string, unknown>(); lots = new Map<string, FactoryLotRow>(); refuseLots = false;
  async getFloor(id: string) { return (this.floors.get(id) as never) ?? null; }
  async saveFloor(f: { id: string }) { this.floors.set(f.id, structuredClone(f)); }
  async listTickets() { return [...this.tickets.values()].map((t) => structuredClone(t)); }
  async saveTicket(t: FactoryTicketRow) { this.tickets.set(t.ticketId, structuredClone(t)); }
  async removeTicket(id: string) { this.tickets.delete(id); }
  async saveLot(l: FactoryLotRow) {
    if (this.refuseLots) throw new Error('a lot is already open for this zone');
    const kept = this.lots.get(l.id);
    this.lots.set(l.id, kept ? { ...structuredClone(l), ticketIds: kept.ticketIds } : structuredClone(l));
  }
  async listOpenLots() { return [...this.lots.values()].filter((l) => l.status !== 'done').map((l) => structuredClone(l)); }
  async listLots(machineId: string, _limit: number, withRelease = false) { return [...this.lots.values()].filter((l) => l.machineId === machineId && (withRelease || l.trigger !== 'release')); }
}
/** Everything the engine reads that these tests do not write answers "nothing". */
const asStore = (m: Memory): FactoryStorePort & LotStorePort => new Proxy(m, {
  get: (t, k: string) => (k in t ? (t as never)[k] : k.startsWith('count') ? async () => (k === 'countDropped' ? {} : 0) : k.startsWith('list') || k.startsWith('interrupt') ? async () => [] : async () => null),
}) as never;

let mem: Memory, clock: number, engine: FactoryEngine, infos: Map<string, FactoryTicketInfo>;
let pending: { station: string; ticketId: string; resolve: (r: StationRunResult) => void }[];
let cancelled: string[];
let lotRuns: { lot: FactoryLotRow; ticketIds: string[]; resolve: (r: { status: 'completed' | 'failed'; executionId: string | null; error: string | null; reply: string | null }) => void }[];
const info = (id: string, over: Partial<FactoryTicketInfo> = {}): FactoryTicketInfo => ({ id, displayId: 1, title: id, type: 'build', priority: 'medium', status: 'todo', tags: [], boardId: 'b1', complexity: null, favorite: false, blocked: false, ...over });
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const run = async (seconds: number) => { for (let i = 0; i < seconds * 10; i++) { clock += 100; engine.tick(0.1); await settle(); } };
const snap = (id: string) => engine.snapshot().tickets.find((t) => t.ticketId === id);
const where = (id: string) => { const t = snap(id); return t ? `${t.machineId ?? 'floor'}:${t.phase}` : 'gone'; };
const zone = (id: string, x: number, y: number, over: Partial<ZoneSpec> = {}): MachineSpec => ({ id, kind: 'zone', x, y, w: 2, h: 2, name: id, release: 'manual', ...over });
const arm = (id: string, x: number, y: number, when: ArmCondition[] = []): MachineSpec => ({ id, kind: 'arm', x, y, w: 1, h: 1, dir: 0, when });

async function boot(machines: MachineSpec[], withLotRuns = true): Promise<void> {
  engine = new FactoryEngine({
    store: asStore(mem), lots: asStore(mem), now: () => clock, logger: { warn: () => {}, info: () => {} }, timing: { armSwing: 0.3, stationRestMs: 0, teleportRestMs: 0 },
    loadTicket: async (id) => infos.get(id) ?? null, setStatus: async () => {},
    runner: { run: (s, ticketId) => new Promise((resolve) => { pending.push({ station: s.id, ticketId, resolve }); }) },
    cancelExecution: async (id: string) => { cancelled.push(id); },
    ...(withLotRuns ? { runLot: (_z, lot, ticketIds, started) => new Promise((resolve) => { lotRuns.push({ lot: structuredClone(lot), ticketIds, resolve }); started(`x${lotRuns.length}`); }) } : {}),
  });
  await engine.init();
  await engine.setLayout({ w: 40, h: 20, machines });
}
const put = async (id: string, machineId: string) => { infos.set(id, info(id)); await engine.transfer(id, { machineId }); };

beforeEach(() => { mem = new Memory(); clock = at('2026-03-02T08:00:00Z'); infos = new Map(); pending = []; lotRuns = []; cancelled = []; });

describe('the paces of the floor', () => {
  it('are all in the snapshot, the ones the engine was given included, so no page holds a copy of them', async () => {
    await boot([zone('a', 1, 1)]);
    const s = engine.snapshot();
    expect(s.pace).toEqual({ beltSpeed: 1.2, fastBelt: 2, armSwing: 0.3, fastArm: 2, tollSwing: 0.6, stationRestMs: 0, teleportRestMs: 0 });
    /* the three a page read on their own before, kept for it */
    expect([s.armSwing, s.beltSpeed, s.fastBelt]).toEqual([s.pace.armSwing, s.pace.beltSpeed, s.pace.fastBelt]);
  });
});

describe('an arm that waits', () => {
  it('takes a ticket from a zone only once it has stood there long enough', async () => {
    await boot([zone('cool', 1, 1, { release: 'auto' }), arm('a', 3, 1, [{ field: 'waited', op: 'gte', values: ['1h'] }]), zone('next', 4, 1)]);
    await put('t', 'cool');
    await run(5);
    expect(where('t')).toBe('cool:zone');
    expect(snap('t')!.released).toBe(false);          // an automatic zone lets nothing out that no arm wants yet
    clock += 3_600_000;
    await run(3);
    expect(where('t')).toBe('next:zone');
  });
});

describe('a splitter on the floor', () => {
  it('replaces the ticket by the tickets its run created: born in the station, done, and sent on by its arms', async () => {
    await boot([zone('in', 1, 1, { release: 'auto' }), arm('a0', 3, 1), { id: 'sp', kind: 'station', x: 4, y: 1, w: 3, h: 3, name: 'Splitter', exec: 'split', ref: 'architect', outcomes: [], cap: 4 } as StationSpec,
      arm('a1', 7, 1, [{ field: 'outcome', op: 'is', values: ['promoted', 'split'] }]), zone('backlog', 8, 1), arm('a2', 7, 3, [{ field: 'outcome', op: 'is', values: ['pass'] }]), zone('go', 8, 3)]);
    await put('big', 'in');
    await run(3);
    expect(where('big')).toBe('sp:running');
    infos.set('c1', info('c1', { tags: ['from:1'] })); infos.set('c2', info('c2', { tags: ['from:1'] }));
    pending.shift()!.resolve({ status: 'completed', outcome: 'promoted', executionId: 'x', error: null, born: ['c1', 'c2'] });
    await run(1);
    expect(where('big')).toBe('gone');
    expect(mem.tickets.has('big')).toBe(false);
    await run(6);
    expect([where('c1'), where('c2')]).toEqual(['backlog:zone', 'backlog:zone']);
  });

  it('lets through what it does not split', async () => {
    await boot([zone('in', 1, 1, { release: 'auto' }), arm('a0', 3, 1), { id: 'sp', kind: 'station', x: 4, y: 1, w: 3, h: 3, name: 'Splitter', exec: 'split', ref: 'architect', outcomes: [], cap: 4 } as StationSpec,
      arm('a2', 7, 3, [{ field: 'outcome', op: 'is', values: ['pass'] }]), zone('go', 8, 3)]);
    await put('small', 'in');
    await run(3);
    pending.shift()!.resolve({ status: 'completed', outcome: 'pass', executionId: null, error: null });
    await run(4);
    expect(where('small')).toBe('go:zone');
  });
});

describe('a zone that lets out by lots', () => {
  it('reads its settings', () => {
    expect(normaliseBatch({ size: 10.7, schedule: { mode: 'daily', time: '09:00' }, timezone: 'Paris', run: { persona: ' writer ', prompt: 'Sum up' } }))
      .toEqual({ batch: { size: 10, slots: [{ kind: 'at', time: '09:00' }] }, legacy: { timezone: 'Paris', run: { persona: 'writer', prompt: 'Sum up' } } });
    const set = (spec: Partial<ZoneSpec>) => zoneGap({ release: 'batch', ...spec });
    /* no threshold and no slot: a lot forms by hand only, which is a setting of its own, not a gap */
    expect(set({})).toBeNull();
    expect(set({ batch: { size: 3 } })).toBeNull();
    expect(set({ batch: { size: 3 }, onRelease: { persona: '', prompt: 'x' } })).toBe('no persona for its action');
    expect(set({ batch: { slots: [{ kind: 'cron', cron: 'not a cron' }] }, timezone: 'UTC' })).not.toBeNull();
    /* opening hours read in a time zone the runtime does not know would never close: a gap, slots or not */
    const grid = ['0'.repeat(24), ...Array(6).fill('1'.repeat(24))];
    expect(zoneGap({ release: 'auto', hours: grid, timezone: 'Mars/Olympus' })).toBe('unknown time zone Mars/Olympus');
    expect(zoneGap({ release: 'auto', hours: grid, timezone: 'Europe/Paris' })).toBeNull();
    expect(zoneGap({ release: 'auto', hours: grid })).toBeNull();
    expect(zoneGap({ release: 'auto', timezone: 'Mars/Olympus' })).toBeNull();
    const layout = normaliseLayout({ w: 20, h: 20, machines: [zone('z', 1, 1, { release: 'batch', batch: { size: 3 } }), zone('y', 5, 1, { release: 'auto', batch: { size: 3 } })] });
    expect(layout.machines.map((m) => [(m as ZoneSpec).release, (m as ZoneSpec).batch])).toEqual([['batch', { size: 3 }], ['auto', undefined]]);
  });

  const layoutWith = (...machines: Record<string, unknown>[]) => ({ w: 20, h: 20, machines }) as unknown as Parameters<typeof normaliseLayout>[0];
  const zoneOf = (extra: Record<string, unknown>) => normaliseLayout(layoutWith(zone('z', 0, 0, extra))).machines[0] as ZoneSpec;

  it('reads the old lot settings as the new ones', () => {
    const z = zoneOf({ release: 'batch', batch: { size: 5, schedule: { mode: 'daily', time: '18:00' }, timezone: 'Europe/Paris', run: { persona: 'writer', prompt: 'Sum up' } } });
    expect(z).toMatchObject({ timezone: 'Europe/Paris', batch: { size: 5, slots: [{ kind: 'at', time: '18:00' }] }, onRelease: { persona: 'writer', prompt: 'Sum up' } });
    expect((z.batch as Record<string, unknown>).schedule).toBeUndefined();
  });
  it('reads a cron schedule as a cron slot', () => {
    expect(zoneOf({ release: 'batch', batch: { schedule: { mode: 'cron', cron: '0 9 * * 1' } } })).toMatchObject({ timezone: 'UTC', batch: { slots: [{ kind: 'cron', cron: '0 9 * * 1' }] } });
  });
  it('keeps an agent half written, and says what it lacks', () => {
    const z = zoneOf({ release: 'auto', onRelease: { persona: '', prompt: '' } });
    expect(z.onRelease).toEqual({ persona: '', prompt: '' });
    expect(zoneGap(z)).toBe('no persona for its action');
  });
  it('keeps opening hours as seven days of 24 hours, and none when always open', () => {
    expect(normaliseHours(['1'.repeat(24), ...Array(6).fill('0'.repeat(24))])).toHaveLength(7);
    expect(normaliseHours(Array(7).fill('1'.repeat(24)))).toBeUndefined();
    expect(normaliseHours(['10x'])).toBeUndefined();
  });
  it('keeps slots it can use', () => {
    expect(normaliseBatch({ slots: [{ kind: 'at', time: '18:00', days: ['mon', 'thu', 'xyz'] }, { kind: 'every', hours: 30 }, { kind: 'cron', cron: '' }] }).batch.slots)
      .toEqual([{ kind: 'at', time: '18:00', days: ['mon', 'thu'] }]);
  });
  it('keeps the agent of a zone whatever its release, and its lots only in batch', () => {
    const z = zoneOf({ release: 'auto', onRelease: { persona: 'writer', prompt: 'p' }, batch: { size: 3 } });
    expect(z.onRelease).toEqual({ persona: 'writer', prompt: 'p' });
    expect(z.batch).toBeUndefined();
  });
  it('writes a slot as a cron', () => {
    expect(slotCron({ kind: 'at', time: '18:05', days: ['sun', 'mon'] })).toBe('5 18 * * 0,1');
    expect(slotCron({ kind: 'at', time: '09:00' })).toBe('0 9 * * *');
    expect(slotCron({ kind: 'every', hours: 4 })).toBe('0 */4 * * *');
    expect(slotCron({ kind: 'cron', cron: '0 9 * * 1' })).toBe('0 9 * * 1');
  });

  it('forms a lot of every ticket waiting once the threshold is met, by schedule of what waited at the last green slot', () => {
    const w = [{ ticketId: 'a', since: '2026-03-02T07:00:00Z' }, { ticketId: 'b', since: '2026-03-02T07:30:00Z' }, { ticketId: 'c', since: '2026-03-02T09:00:00Z' }];
    expect(dueLot({ size: 4 }, w, true, null)).toBeNull();
    expect(dueLot({ size: 2 }, w, true, null)).toMatchObject({ trigger: 'size', ticketIds: ['a', 'b', 'c'] });
    expect(dueLot({ size: 2 }, w, false, null)).toBeNull();
    expect(dueLot({ slots: [{ kind: 'at', time: '08:00' }] }, w, false, at('2026-03-02T08:00:00Z'))).toBeNull();
    expect(dueLot({ slots: [{ kind: 'at', time: '08:00' }] }, w, true, at('2026-03-02T08:00:00Z'))).toMatchObject({ trigger: 'schedule', ticketIds: ['a', 'b'] });
    expect(dueLot({ slots: [{ kind: 'at', time: '06:00' }] }, w, true, at('2026-03-02T06:00:00Z'))).toBeNull();
  });

  it('writes the whole answer on a ticket run alone, and only a note on each ticket of a lot', () => {
    const one = lotComment({ zone: 'Review', persona: 'jarvis', members: [7], reply: 'All good', lot: false });
    expect(one).toBe('**Review: ticket #7**\n\nAll good');
    const many = lotComment({ zone: 'Merger', persona: 'jarvis', members: [7, 8, 9], reply: 'A long merged document', lot: true });
    expect(many).toContain('**Merger: lot of 3 tickets** (#7, #8, #9)');
    expect(many).toContain('jarvis');
    expect(many).toContain('Activity');
    expect(many).not.toContain('A long merged document');
    /* a lot of one ticket: nothing to repeat, its answer is written in full */
    expect(lotComment({ zone: 'Merger', persona: 'jarvis', members: [7], reply: 'Done', lot: true })).toBe('**Merger: lot of 1 ticket** (#7)\n\nDone');
  });

  it('tells its run which tickets, and not to look for others', () => {
    const brief = lotBrief({ name: 'Weekly' }, { trigger: 'size', createdAt: '2026-03-02T08:00:00Z', attempts: 1 }, [{ displayId: 7, title: 'Seven', description: 'Text of seven', type: 'bug', priority: 'high', status: 'done', tags: ['x'], repos: [] }]);
    expect(brief).toContain('Ticket #7 — Seven');
    expect(brief).toContain('Text of seven');
    expect(brief).toContain('Do not list the zone');
  });

  it('with no action, lets out the lot and leaves what comes after it to the next', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 3 } })]);
    await put('a', 'z'); clock += 1000; await put('b', 'z');
    await run(1);
    expect([snap('a')!.released, snap('b')!.released]).toEqual([false, false]);
    clock += 1000; await put('c', 'z');
    await run(1);
    clock += 1000; await put('d', 'z');
    expect(['a', 'b', 'c', 'd'].map((id) => snap(id)!.released)).toEqual([true, true, true, false]);
    const [lot] = [...mem.lots.values()];
    expect(lot).toMatchObject({ status: 'done', trigger: 'size', ticketIds: ['a', 'b', 'c'] });
  });

  it('freezes the lot when it forms: its run gets those tickets only, and only they leave when it is done', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 2 }, onRelease: { persona: 'writer', prompt: 'Sum up' } })]);
    await put('a', 'z'); clock += 1000; await put('b', 'z');
    await run(1);
    expect(lotRuns).toHaveLength(1);
    expect(lotRuns[0]!.ticketIds).toEqual(['a', 'b']);
    /* two more arrive while it runs: enough for a lot of their own, which does not form while this one is open */
    clock += 1000; await put('c', 'z'); clock += 1000; await put('d', 'z');
    await run(2);
    expect(lotRuns).toHaveLength(1);
    expect(engine.snapshot().lots!['z']!.lot).toMatchObject({ status: 'running', ticketIds: ['a', 'b'] });
    expect(['a', 'b', 'c', 'd'].map((id) => snap(id)!.released)).toEqual([false, false, false, false]);
    lotRuns[0]!.resolve({ status: 'completed', executionId: 'e1', error: null, reply: 'Weekly note' });
    await settle();
    expect(['a', 'b', 'c', 'd'].map((id) => snap(id)!.released)).toEqual([true, true, false, false]);
    /* and now the next lot forms, of the two that came meanwhile */
    await run(1);
    expect(lotRuns).toHaveLength(2);
    expect(lotRuns[1]!.ticketIds).toEqual(['c', 'd']);
    expect([...mem.lots.values()].find((l) => l.status === 'done')).toMatchObject({ ticketIds: ['a', 'b'], reply: 'Weekly note' });
  });

  it('keeps the lot shut when its run fails, tries again, then waits for a human', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 1 }, onRelease: { persona: 'writer', prompt: 'p' } })]);
    await put('a', 'z');
    await run(1);
    lotRuns[0]!.resolve({ status: 'failed', executionId: null, error: 'boom', reply: null });
    await settle(); await run(1);
    expect(lotRuns).toHaveLength(1);                                   // not at once
    clock += 31_000; await run(1);
    expect(lotRuns).toHaveLength(2);
    expect(lotRuns[1]!.ticketIds).toEqual(['a']);
    lotRuns[1]!.resolve({ status: 'failed', executionId: null, error: 'boom', reply: null });
    await settle(); clock += 121_000; await run(1);
    lotRuns[2]!.resolve({ status: 'failed', executionId: null, error: 'boom again', reply: null });
    await settle(); clock += 600_000; await run(1);
    expect(lotRuns).toHaveLength(3);
    expect(engine.snapshot().lots!['z']!.lot).toMatchObject({ status: 'failed', error: 'boom again', attempts: 3 });
    expect(snap('a')!.released).toBe(false);
    await engine.retryLot('z'); await run(1);
    expect(lotRuns).toHaveLength(4);
    await engine.releaseLot('z');
    expect(snap('a')!.released).toBe(true);
    expect(engine.snapshot().lots!['z']!.lot).toBeNull();
  });

  it('by schedule, takes what waited at the slot and leaves what came after', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', batch: { slots: [{ kind: 'at', time: '09:00' }] }, timezone: 'UTC' })]);
    await put('early', 'z');                                            // 08:00
    await run(1);
    expect(snap('early')!.released).toBe(false);
    clock = at('2026-03-02T09:00:05Z'); await put('late', 'z');
    await run(1);
    expect([snap('early')!.released, snap('late')!.released]).toEqual([true, false]);
    expect(engine.snapshot().lots!['z']!.nextAt).toBe('2026-03-03T09:00:00.000Z');
  });

  it('takes an open lot up again after a restart, with the same tickets', async () => {
    const machines = [zone('z', 1, 1, { release: 'batch', batch: { size: 2 }, onRelease: { persona: 'writer', prompt: 'p' } })];
    await boot(machines);
    await put('a', 'z'); clock += 1000; await put('b', 'z');
    await run(1);
    expect(lotRuns).toHaveLength(1);
    await engine.flush();
    clock += 1000; infos.set('c', info('c'));
    await engine.transfer('c', { machineId: 'z' });
    await engine.flush();
    /* the process dies with the run in flight; another one starts on the same storage */
    lotRuns = [];
    await boot(machines);
    await run(1);
    expect(lotRuns).toHaveLength(1);
    expect(lotRuns[0]!.ticketIds).toEqual(['a', 'b']);
    expect(lotRuns[0]!.lot.attempts).toBe(2);
  });

  it('lets a lot go when the storage refuses it: another instance holds the zone', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 1 } })]);
    mem.refuseLots = true;
    await put('a', 'z');
    await run(1);
    expect(snap('a')!.released).toBe(false);
    expect(engine.snapshot().lots!['z']!.lot).toBeNull();
  });

  it('a human forms a lot of what waits, whatever the threshold', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 50 } })]);
    await put('a', 'z');
    await run(1);
    await engine.formLot('z'); await run(1);
    expect(snap('a')!.released).toBe(true);
    expect([...mem.lots.values()][0]).toMatchObject({ trigger: 'manual', status: 'done' });
  });

  it('with no threshold and no slot, forms a lot by hand only, and runs its agent on it', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', onRelease: { persona: 'writer', prompt: 'Merge them' } })]);
    await put('a', 'z'); clock += 1000; await put('b', 'z'); clock += 1000; await put('c', 'z');
    await run(3);
    expect(lotRuns).toHaveLength(0);
    expect(engine.snapshot().lots!['z']).toMatchObject({ lot: null, gap: null });
    await engine.formLot('z'); await run(1);
    expect(lotRuns).toHaveLength(1);
    expect(lotRuns[0]!.ticketIds).toEqual(['a', 'b', 'c']);
    lotRuns[0]!.resolve({ status: 'completed', executionId: 'e1', error: null, reply: 'Merged' });
    await settle();
    expect(['a', 'b', 'c'].map((id) => snap(id)!.released)).toEqual([true, true, true]);
    expect([...mem.lots.values()][0]).toMatchObject({ trigger: 'manual', status: 'done', reply: 'Merged' });
  });

  it('keeps the answer of a run that ends after its lot was let out by hand', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', onRelease: { persona: 'writer', prompt: 'p' } })]);
    await put('a', 'z');
    await engine.formLot('z'); await run(1);
    await engine.releaseLot('z');
    lotRuns[0]!.resolve({ status: 'completed', executionId: 'e1', error: null, reply: 'Late answer' });
    await settle();
    expect([...mem.lots.values()][0]).toMatchObject({ status: 'done', reply: 'Late answer' });
  });

  it('says in its history that a lot was closed without letting its tickets out', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', onRelease: { persona: 'writer', prompt: 'p' } })]);
    await put('a', 'z');
    await engine.formLot('z');
    /* the zone stops letting out by lots before its lot ran: the lot is given back, its ticket stays */
    await engine.setLayout({ w: 40, h: 20, machines: [zone('z', 1, 1, { release: 'manual' })] });
    await run(1);
    expect(lotRuns).toHaveLength(0);
    expect(snap('a')!.released).toBe(false);
    expect([...mem.lots.values()][0]).toMatchObject({ status: 'done', error: 'Closed without letting its tickets out' });
  });

  describe('with opening hours', () => {
    /** Monday to Thursday, 09:00 to 19:00 (hours 9 to 18 open); no Friday. */
    const office = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d < 4 && h >= 9 && h < 19 ? '1' : '0')).join(''));

    it('forms no lot while closed, then one of every ticket waiting when it opens', async () => {
      clock = at('2026-03-05T12:00:00Z');                                // Thursday noon
      await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 2 }, hours: office, timezone: 'UTC' })]);
      clock = at('2026-03-05T19:30:00Z');                                // Thursday evening: closed
      await put('a', 'z'); await put('b', 'z'); await put('c', 'z');
      await run(1);
      expect(['a', 'b', 'c'].map((id) => snap(id)!.released)).toEqual([false, false, false]);
      expect(mem.lots.size).toBe(0);
      clock = at('2026-03-09T09:00:00Z');                                // Monday 09:00: it opens
      await run(1);
      expect(['a', 'b', 'c'].map((id) => snap(id)!.released)).toEqual([true, true, true]);
      expect([...mem.lots.values()][0]).toMatchObject({ trigger: 'size', ticketIds: ['a', 'b', 'c'] });
    });

    it('catches up a green slot missed while the server was down, not a red one, and forms the next lot at the next green slot', async () => {
      const machines = [zone('z', 1, 1, { release: 'batch', batch: { slots: [{ kind: 'every', hours: 2 }] }, hours: office, timezone: 'UTC' })];
      clock = at('2026-03-05T17:00:00Z');                                // Thursday 17:00
      await boot(machines);
      await put('a', 'z');
      clock = at('2026-03-05T18:30:00Z'); await put('c', 'z');           // after the 18:00 slot (green); the server then goes down
      await engine.flush();
      clock = at('2026-03-05T20:00:00Z');                                // restart: the 20:00 slot is red
      await boot(machines);
      await run(1);
      expect([snap('a')!.released, snap('c')!.released]).toEqual([false, false]);
      expect(mem.lots.size).toBe(0);
      expect(engine.snapshot().lots!['z']).toMatchObject({ skippedAt: '2026-03-05T20:00:00.000Z', nextAt: '2026-03-09T10:00:00.000Z' });
      clock = at('2026-03-09T09:00:00Z');                                // Monday 09:00: it opens, between two slots
      await run(1);
      expect([snap('a')!.released, snap('c')!.released]).toEqual([true, false]);   // the missed 18:00 slot is caught up, the red 20:00 one is not
      expect([...mem.lots.values()].map((l) => l.ticketIds)).toEqual([['a']]);
      expect(engine.snapshot().lots!['z']).toMatchObject({ skippedAt: '2026-03-09T08:00:00.000Z', last: { tickets: 1 } });
      clock = at('2026-03-09T10:00:00Z'); await run(1);                  // the 10:00 slot is green
      expect(snap('c')!.released).toBe(true);
      expect(mem.lots.size).toBe(2);
      clock = at('2026-03-09T10:30:00Z'); await put('b', 'z'); await run(1);   // same slot period: no second lot
      expect(snap('b')!.released).toBe(false);
      expect(mem.lots.size).toBe(2);
      clock = at('2026-03-09T12:00:00Z'); await run(1);                  // the next green slot
      expect(snap('b')!.released).toBe(true);
      expect(mem.lots.size).toBe(3);
    });

    it('tells the page whether a zone is open and when that changes', async () => {
      clock = at('2026-03-05T20:00:00Z');
      await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 2 }, hours: office, timezone: 'UTC' }), zone('n', 6, 1, { release: 'manual' }), zone('r', 11, 1, { release: 'manual', hours: Array(7).fill('0'.repeat(24)), timezone: 'UTC' })]);
      const zones = engine.snapshot().zones!;
      expect(Object.keys(zones).sort()).toEqual(['r', 'z']);
      expect(zones['z']).toEqual({ open: false, nextChange: '2026-03-09T09:00:00.000Z' });
      expect(zones['r']).toEqual({ open: false, nextChange: null });
    });
  });
});

describe('a zone that runs its agent on each ticket it lets out', () => {
  const agent = { persona: 'writer', prompt: 'Tell them' };
  const ok = { status: 'completed' as const, executionId: 'e', error: null, reply: 'Done' };
  const boom = { status: 'failed' as const, executionId: null, error: 'boom', reply: null };
  const rows = () => [...mem.lots.values()].filter((l) => l.trigger === 'release');

  it('tells its run of this ticket alone', () => {
    const brief = releaseBrief({ name: 'Out' }, { displayId: 7, title: 'Seven', description: 'Text of seven', type: 'bug', priority: 'high', status: 'done', tags: [], repos: [] });
    expect(brief).toContain('Ticket #7 — Seven');
    expect(brief).toContain('Text of seven');
    expect(brief).toContain('being let out of the zone');
  });

  it('tells the page why a zone that is not a batch one picks nothing: its agent half written, or its hours in an unknown time zone', async () => {
    const office = ['1'.repeat(24), ...Array(6).fill('0'.repeat(24))];
    await boot([zone('half', 1, 1, { release: 'auto', onRelease: { persona: '', prompt: 'p' } }), zone('ok', 5, 1, { release: 'auto', onRelease: agent }),
      zone('mars', 9, 1, { release: 'auto', hours: office, timezone: 'Mars/Olympus' }), zone('plain', 13, 1, { release: 'auto' })]);
    const zones = engine.snapshot().zones!;
    expect(zones['half']).toMatchObject({ gap: 'no persona for its action' });
    expect(zones['ok']).toBeUndefined();
    expect(zones['plain']).toBeUndefined();
    expect(zones['mars']).toMatchObject({ gap: 'unknown time zone Mars/Olympus' });
  });

  it('in auto, the arm takes the ticket only once its run is done, and the run is given that ticket alone', async () => {
    await boot([zone('in', 1, 1, { release: 'auto', onRelease: agent }), arm('a', 3, 1), zone('next', 4, 1)]);
    await put('t', 'in'); await put('u', 'in');
    await run(2);
    expect(lotRuns).toHaveLength(1);                                    // one ticket in flight at a time
    expect(lotRuns[0]!.ticketIds).toEqual(['t']);
    expect(lotRuns[0]!.lot.trigger).toBe('release');
    expect(where('t')).toBe('in:zone');
    expect(snap('t')!.released).toBe(false);
    expect(snap('t')!.releaseRun).toEqual({ status: 'running', attempts: 1, error: null });
    lotRuns[0]!.resolve(ok);
    await run(3);
    expect(where('t')).toBe('next:zone');
    expect(snap('t')!.releaseRun).toBeUndefined();
    expect(rows().find((l) => l.ticketIds[0] === 't')).toMatchObject({ status: 'done', reply: 'Done' });
    expect(lotRuns).toHaveLength(2);
    expect(lotRuns[1]!.ticketIds).toEqual(['u']);
  });

  it('in auto, a ticket whose run failed three times is set aside, and the next one is let out with a run of its own', async () => {
    await boot([zone('in', 1, 1, { release: 'auto', onRelease: agent }), arm('a', 3, 1), zone('next', 4, 1)]);
    await put('t', 'in'); clock += 1000; await put('u', 'in');
    await run(1);
    lotRuns[0]!.resolve(boom); await settle(); clock += 31_000; await run(1);
    expect(lotRuns).toHaveLength(2);
    lotRuns[1]!.resolve(boom); await settle(); clock += 121_000; await run(1);
    expect(lotRuns.map((r) => r.ticketIds[0])).toEqual(['t', 't', 't']);
    lotRuns[2]!.resolve(boom); await settle(); await run(1);
    expect(snap('t')!.releaseRun).toEqual({ status: 'failed', attempts: 3, error: 'boom' });
    expect(lotRuns).toHaveLength(4);
    expect(lotRuns[3]!.ticketIds).toEqual(['u']);
    lotRuns[3]!.resolve(ok);
    await run(3);
    expect(where('u')).toBe('next:zone');
    expect(where('t')).toBe('in:zone');
    expect(snap('t')!.released).toBe(false);
  });

  it('a human lets out a ticket whose run failed without its run, or runs it again from scratch', async () => {
    await boot([zone('in', 1, 1, { release: 'auto', onRelease: agent }), arm('a', 3, 1), zone('next', 4, 1)]);
    await put('t', 'in');
    await run(1);
    lotRuns[0]!.resolve(boom); await settle(); clock += 31_000; await run(1);
    lotRuns[1]!.resolve(boom); await settle(); clock += 121_000; await run(1);
    lotRuns[2]!.resolve(boom); await settle(); await run(1);
    expect(snap('t')!.releaseRun!.status).toBe('failed');
    await engine.retryReleaseRun('t');
    expect(snap('t')!.releaseRun).toMatchObject({ status: 'open', attempts: 0 });
    await run(1);
    expect(lotRuns).toHaveLength(4);
    expect(snap('t')!.releaseRun).toMatchObject({ status: 'running', attempts: 1 });
    lotRuns[3]!.resolve(boom); await settle(); clock += 31_000; await run(1);
    lotRuns[4]!.resolve(boom); await settle(); clock += 121_000; await run(1);
    lotRuns[5]!.resolve(boom); await settle(); await run(1);
    await expect(engine.retryReleaseRun('nope')).rejects.toThrow();
    await engine.skipReleaseRun('t');
    await run(3);
    expect(lotRuns).toHaveLength(6);
    expect(where('t')).toBe('next:zone');
  });

  it('a human release in manual starts a run per ticket, as many at once as the floor allows', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: agent, w: 5, h: 5 } as Partial<ZoneSpec>)]);
    await engine.setSettings({ maxConcurrentRuns: 3, maxRunsPerHour: 100 });
    const ids = Array.from({ length: 15 }, (_, i) => `t${i}`);
    for (const id of ids) await put(id, 'm');
    for (const id of ids) await engine.release(id);
    await run(2);
    const states = ids.map((id) => snap(id)!.releaseRun!.status);
    expect(states.filter((s) => s === 'running')).toHaveLength(3);
    expect(states.filter((s) => s === 'open')).toHaveLength(12);
    expect(states.filter((s) => s === 'failed')).toHaveLength(0);
    expect(lotRuns.map((r) => r.ticketIds[0])).toEqual(['t0', 't1', 't2']);
    expect(ids.every((id) => !snap(id)!.released)).toBe(true);
    lotRuns[0]!.resolve(ok); await settle(); await run(1);
    expect(snap('t0')!.released).toBe(true);
    expect(lotRuns.map((r) => r.ticketIds[0])).toEqual(['t0', 't1', 't2', 't3']);
  });

  it('a human release keeps the arm picked by hand until the run lets the ticket out', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: agent }), arm('a', 3, 1), zone('next', 4, 1), arm('b', 1, 3, []), zone('down', 1, 4)]);
    await put('t', 'm');
    await engine.release('t', 'a');
    await run(1);
    expect(snap('t')).toMatchObject({ released: false, releasedTo: 'a' });
    lotRuns[0]!.resolve(ok);
    await run(3);
    expect(where('t')).toBe('next:zone');
  });

  it('in batch, a human release lets the ticket out at once, without a run', async () => {
    await boot([zone('z', 1, 1, { release: 'batch', batch: { size: 50 }, onRelease: agent })]);
    await put('a', 'z');
    await run(1);
    await engine.release('a');
    expect(snap('a')!.released).toBe(true);
    expect(rows()).toHaveLength(0);
    expect(lotRuns).toHaveLength(0);
  });

  it('a run that ends while the zone is closed still lets its ticket out', async () => {
    const office = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d < 4 && h >= 9 && h < 19 ? '1' : '0')).join(''));
    clock = at('2026-03-05T18:30:00Z');                                // Thursday 18:30: open
    await boot([zone('in', 1, 1, { release: 'auto', onRelease: agent, hours: office, timezone: 'UTC' }), arm('a', 3, 1), zone('next', 4, 1)]);
    await put('t', 'in');
    await run(1);
    expect(lotRuns).toHaveLength(1);
    clock = at('2026-03-05T19:30:00Z');                                // closed
    lotRuns[0]!.resolve(ok);
    await run(3);
    expect(where('t')).toBe('next:zone');
  });

  it('a ticket taken out of its zone during its run: the run is stopped, its row closed, and nothing is let out', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: agent }), zone('other', 6, 1)]);
    await put('t', 'm'); await put('u', 'm');
    await engine.release('t');
    await run(1);
    expect(lotRuns).toHaveLength(1);
    await engine.move('t', { machineId: 'other' });
    await run(1);
    expect(rows()[0]).toMatchObject({ status: 'done', ticketIds: ['t'] });
    expect(cancelled).toEqual(['x1']);
    expect(snap('t')!.releaseRun).toBeUndefined();
    lotRuns[0]!.resolve(ok);
    await run(1);
    expect([where('t'), snap('t')!.released]).toEqual(['other:zone', false]);
    expect(snap('u')!.released).toBe(false);
  });

  it('a zone that loses its agent closes its open rows without letting their tickets out', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: agent })]);
    await put('t', 'm');
    await engine.release('t');
    await run(1);
    expect(snap('t')!.releaseRun!.status).toBe('running');
    await engine.setLayout({ w: 40, h: 20, machines: [zone('m', 1, 1, { release: 'manual' })] });
    await run(1);
    expect(rows()[0]!.status).toBe('done');
    expect(cancelled).toEqual(['x1']);
    lotRuns[0]!.resolve(ok);
    await run(1);
    expect(snap('t')!.released).toBe(false);
  });

  it('takes the run of a ticket up again after a restart, and lets it out when it is done', async () => {
    const machines = [zone('m', 1, 1, { release: 'manual', onRelease: agent })];
    await boot(machines);
    await put('t', 'm');
    await engine.release('t');
    await run(1);
    await engine.flush();
    lotRuns = [];
    await boot(machines);
    await run(1);
    expect(lotRuns).toHaveLength(1);
    expect(lotRuns[0]!.lot).toMatchObject({ trigger: 'release', ticketIds: ['t'], attempts: 2 });
    lotRuns[0]!.resolve(ok); await settle();
    expect(snap('t')!.released).toBe(true);
  });

  it('a ticket moved to another zone with an agent and released there gets a new run, for that zone', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: agent }), zone('n', 6, 1, { release: 'manual', onRelease: agent })]);
    await put('t', 'm');
    await engine.release('t');
    await engine.move('t', { machineId: 'n' });
    await engine.release('t');
    expect(rows().map((r) => [r.machineId, r.status])).toEqual([['m', 'done'], ['n', 'open']]);
    await run(1);
    expect(lotRuns).toHaveLength(1);
    expect(lotRuns[0]!.lot.machineId).toBe('n');
  });

  it('while the floor is full, a stale row is still closed', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: agent, w: 3, h: 3 } as Partial<ZoneSpec>), zone('other', 8, 1)]);
    await engine.setSettings({ maxConcurrentRuns: 1, maxRunsPerHour: 100 });
    for (const id of ['a', 'b', 'c']) { await put(id, 'm'); await engine.release(id); }
    await run(1);
    expect(['a', 'b', 'c'].map((id) => snap(id)!.releaseRun!.status)).toEqual(['running', 'open', 'open']);
    await engine.move('c', { machineId: 'other' });
    await run(1);
    expect(rows().find((r) => r.ticketIds[0] === 'c')!.status).toBe('done');
    expect(snap('b')!.releaseRun!.status).toBe('open');
  });

  it('a human release on a ticket whose run failed runs it again from its first try, by the arm now picked', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: agent }), arm('a', 3, 1), zone('next', 4, 1), { ...arm('b', 1, 3), dir: 1 } as MachineSpec, zone('down', 1, 4)]);
    await put('t', 'm');
    await engine.release('t', 'b');
    expect(snap('t')!.releasedTo).toBe('b');
    await run(1);
    lotRuns[0]!.resolve(boom); await settle(); clock += 31_000; await run(1);
    lotRuns[1]!.resolve(boom); await settle(); clock += 121_000; await run(1);
    lotRuns[2]!.resolve(boom); await settle(); await run(1);
    expect(snap('t')!.releaseRun!.status).toBe('failed');
    await engine.release('t', 'a');
    expect(snap('t')!.releaseRun).toEqual({ status: 'open', attempts: 0, error: null });
    expect(snap('t')!.releasedTo).toBe('a');
    await run(1);
    lotRuns[3]!.resolve(ok);
    await run(3);
    expect(where('t')).toBe('next:zone');
  });

  it('an auto zone with an agent half written lets nothing out; a human release fails at once, saying why', async () => {
    await boot([zone('in', 1, 1, { release: 'auto', onRelease: { persona: '', prompt: 'p' } }), arm('a', 3, 1), zone('next', 4, 1)]);
    for (const id of ['t1', 't2', 't3']) await put(id, 'in');
    await run(3);
    expect(rows()).toHaveLength(0);
    expect(['t1', 't2', 't3'].map((id) => [snap(id)!.released, snap(id)!.releaseRun])).toEqual([[false, undefined], [false, undefined], [false, undefined]]);
    await engine.release('t1');
    await run(1);
    expect(snap('t1')!.releaseRun).toMatchObject({ status: 'failed', error: 'The zone is not set up: no persona for its action' });
    expect(rows()).toHaveLength(1);
  });

  it('a zone with an agent half written fails the row at once, saying what it lacks', async () => {
    await boot([zone('m', 1, 1, { release: 'manual', onRelease: { persona: '', prompt: 'p' } })]);
    await put('t', 'm');
    await engine.release('t');
    await run(1);
    expect(snap('t')!.releaseRun).toMatchObject({ status: 'failed', error: 'The zone is not set up: no persona for its action' });
    expect(lotRuns).toHaveLength(0);
  });
});
