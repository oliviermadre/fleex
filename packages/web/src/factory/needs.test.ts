import { describe, expect, it } from 'vitest';
import { needKind, needsOf, standing, stepNeed } from './needs';
import { humanCall, needsHuman, type FactoryTicket, type MachineSpec } from './types';

const now = '2026-01-01T12:00:00.000Z';
const t = (id: string, phase: FactoryTicket['phase'], minutesAgo: number, over: Partial<FactoryTicket> = {}): FactoryTicket =>
  ({ ticketId: id, machineId: 'build', info: null, x: 0, y: 0, phase, p: 0, fx: 1, fy: 0, outcome: '', released: false, since: new Date(Date.parse(now) - minutesAgo * 60_000).toISOString(), runId: null, note: '', handedAt: '', ...over });
const machines: MachineSpec[] = [
  { id: 'build', kind: 'station', x: 0, y: 0, w: 5, h: 4, name: 'Build', exec: 'agent', outcomes: ['ok'], cap: 2 },
  { id: 'gate', kind: 'station', x: 9, y: 0, w: 5, h: 4, exec: 'human_gate', outcomes: ['approve', 'reject'], cap: 8 },
  { id: 'belt', kind: 'belt', x: 6, y: 1, w: 1, h: 1, dir: 0 },
];

describe('the tickets that wait for someone', () => {
  it('says what each one waits for, and leaves out the ones the floor is dealing with', () => {
    expect(needKind(t('a', 'review', 1))).toBe('decision');
    expect(needKind(t('a', 'question', 1))).toBe('question');
    expect(needKind(t('a', 'failed', 1))).toBe('failed');
    expect(needKind(t('a', 'aside', 1))).toBe('aside');
    expect(needKind(t('a', 'loose', 1))).toBe('floor');
    expect(needKind(t('a', 'belt', 1, { outcome: 'question' }))).toBe('question');     // an unanswered question travels with its ticket
    for (const p of ['wait', 'running', 'out', 'zone', 'belt', 'arm'] as const) expect(needKind(t('a', p, 1))).toBeNull();
  });

  it('lists them longest wait first, with where they are', () => {
    const list = needsOf([
      t('run', 'running', 90), t('q', 'question', 5), t('g', 'review', 40, { machineId: 'gate' }), t('f', 'failed', 12),
      t('trav', 'belt', 2, { machineId: 'belt', outcome: 'question' }), t('lost', 'loose', 1, { machineId: null }),
    ], machines, now);
    expect(list.map((n) => [n.ticket.ticketId, n.kind, n.where])).toEqual([
      ['g', 'decision', 'Gate'], ['f', 'failed', 'Build'], ['q', 'question', 'Build'], ['trav', 'question', 'On a belt'], ['lost', 'floor', 'Floor'],
    ]);
    expect(list[0]!.waitMs).toBe(40 * 60_000);
  });

  it('leaves out a ticket an agent launched by hand works on, whatever it waited for, until it ends (#955)', () => {
    // WHY: an @mention running on a ticket left it "waiting for you" at the top of Needs you, though it was being worked on.
    const zones: MachineSpec[] = [...machines, { id: 'z', kind: 'zone', x: 0, y: 6, w: 2, h: 2, name: 'By hand', needsYou: true } as MachineSpec];
    const agentRun = { executionId: 'm1', startedAt: now };
    const kept = [t('z1', 'zone', 30, { machineId: 'z' }), t('q', 'question', 20), t('g', 'review', 10, { machineId: 'gate' })];
    expect(needsOf(kept, zones, now).map((n) => n.ticket.ticketId)).toEqual(['z1', 'q', 'g']);
    expect(needsOf(kept.map((k) => ({ ...k, agentRun })), zones, now)).toEqual([]);
    expect(standing({ ...kept[0]!, agentRun }, zones[3]).state).toMatch(/launched by hand is running/);
  });

  it('walks them round and round, starting at an end when the current ticket is not one of them', () => {
    const list = needsOf([t('a', 'review', 3), t('b', 'failed', 2), t('c', 'aside', 1)], machines, now);
    expect(stepNeed(list, 'a', 1)).toBe('b');
    expect(stepNeed(list, 'c', 1)).toBe('a');
    expect(stepNeed(list, 'a', -1)).toBe('c');
    expect(stepNeed(list, null, 1)).toBe('a');
    expect(stepNeed(list, 'elsewhere', -1)).toBe('c');
    expect(stepNeed([], 'a', 1)).toBeNull();
  });
});

describe('a zone whose tickets wait for someone', () => {
  it('lists every ticket in it, released or not, as waiting for you since it came in; another zone lists none', () => {
    const zones: MachineSpec[] = [
      { id: 'doing', kind: 'zone', x: 0, y: 6, w: 4, h: 4, name: 'Doing', release: 'manual', needsYou: true },
      { id: 'todo', kind: 'zone', x: 6, y: 6, w: 4, h: 4, name: 'Todo', release: 'manual' },
    ];
    const list = needsOf([
      t('a', 'zone', 30, { machineId: 'doing' }), t('b', 'zone', 90, { machineId: 'doing', released: true }), t('c', 'zone', 200, { machineId: 'todo' }),
    ], zones, now);
    expect(list.map((n) => [n.ticket.ticketId, n.kind, n.where, n.waitMs / 60_000])).toEqual([['b', 'zone', 'Doing', 90], ['a', 'zone', 'Doing', 30]]);
  });
});

describe('a ticket whose run on its way out of a zone failed', () => {
  // WHY: set aside after three tries, it was only visible inside its zone's console: held without the floor saying why.
  const zones: MachineSpec[] = [{ id: 'z', kind: 'zone', x: 0, y: 6, w: 4, h: 4, name: 'Ship', release: 'auto', onRelease: { persona: 'writer', prompt: 'p' } } as MachineSpec];
  const run = (status: 'open' | 'running' | 'failed') => ({ status, attempts: status === 'failed' ? 3 : 1, error: status === 'failed' ? 'boom' : null });
  it('waits for you as a failed run does, on the floor, in Needs you and in its context', () => {
    const f = t('f', 'zone', 10, { machineId: 'z', releaseRun: run('failed') });
    expect(humanCall(f)).toBe('failed');
    expect(needsHuman(f)).toBe("Its zone's agent failed: retry it or let it out");
    expect(needKind(f)).toBe('failed');
    expect(needsOf([f], zones, now).map((n) => [n.ticket.ticketId, n.kind, n.where])).toEqual([['f', 'failed', 'Ship']]);
    expect(standing(f, zones[0]).state).toBe("Its zone's agent failed: retry it or let it out");
  });
  it('waits for no one while its run is queued or running', () => {
    for (const s of ['open', 'running'] as const) {
      const r = t('r', 'zone', 10, { machineId: 'z', releaseRun: run(s) });
      expect(humanCall(r)).toBeNull();
      expect(needKind(r)).toBeNull();
      expect(needsOf([r], zones, now)).toEqual([]);
    }
    expect(standing(t('r', 'zone', 1, { releaseRun: run('open') }), zones[0]).state).toBe("Waiting for its zone's agent");
    expect(standing(t('r', 'zone', 1, { releaseRun: run('running') }), zones[0]).state).toBe("Its zone's agent is running on it");
  });
});

describe('standing', () => {
  const build = machines[0]!, gate = machines[1]!, belt = machines[2]!;
  it('names the machine and what happens to the ticket there', () => {
    expect(standing(t('a', 'running', 1), build)).toEqual({ where: 'Build', state: 'Running' });
    expect(standing(t('a', 'out', 1, { outcome: 'ok' }), build)).toEqual({ where: 'Build', state: 'Done as ok, waiting to be taken' });
    expect(standing(t('a', 'review', 1), gate)).toEqual({ where: 'Gate', state: 'Waiting for your decision' });
    expect(standing(t('a', 'aside', 1), build).state).toBe('Set aside by you');
    expect(standing(t('a', 'belt', 1), belt)).toEqual({ where: 'On a belt', state: 'On its way' });
    expect(standing(t('a', 'loose', 1), null).where).toBe('Floor');
  });
  it('says why a ticket waits when its station says so, and that a travelling question is still open', () => {
    expect(standing(t('a', 'wait', 1, { note: 'Dev is switched off' }), build).state).toBe('Dev is switched off');
    expect(standing(t('a', 'wait', 1), build).state).toBe('Waiting to start');
    expect(standing(t('a', 'belt', 1, { outcome: 'question' }), belt).state).toBe('Carries a question for you');
  });
});
