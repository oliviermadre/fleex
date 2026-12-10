import { describe, it, expect } from 'vitest';
import { dispatchDrum, drumRows, easeOut, LANDED_MS, ruleCondition, SPIN_MS, type DrumMemo } from './dispatchDrum';
import type { FactoryTicket, StationSpec } from './types';

const M = {
  id: 'd', kind: 'station', x: 0, y: 0, w: 4, h: 4, name: 'Dispatch', exec: 'dispatch', ref: '', outcomes: ['human', 'spec', 'triage'], cap: 1,
  rules: [
    { when: [{ field: 'outcome', op: 'is', values: ['unsure'] }], to: 'human' },
    { when: [{ field: 'tag', op: 'is', values: ['needs:spec'] }], to: 'spec' },
  ],
  fallback: 'triage',
} as unknown as StationSpec;
const NOW = Date.parse('2026-12-10T10:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const ticket = (id: string, over: Partial<FactoryTicket>): FactoryTicket => ({
  ticketId: id, machineId: 'd', info: { displayId: 482 } as FactoryTicket['info'], x: 0, y: 0, phase: 'out', p: 0, fx: 0, fy: 0,
  outcome: 'spec', released: false, since: iso(NOW), runId: null, note: '', handedAt: iso(NOW), ...over,
});

describe('the drum of a dispatch station', () => {
  it('lists its rules in order, then its fallback', () => {
    expect(drumRows(M).map((r) => [r.index, r.lane])).toEqual([[1, 'human'], [2, 'spec'], [-1, 'triage']]);
  });

  it('writes the condition of each rule in words', () => {
    expect(drumRows(M).map((r) => r.cond)).toEqual(['outcome is unsure', 'has needs:spec', 'else']);
    expect(ruleCondition({ field: 'type', op: 'is', values: ['build'] })).toBe('type is build');
    expect(ruleCondition({ field: 'complexity', op: 'between', values: ['0', '3'] })).toBe('complexity 0–3');
    expect(ruleCondition({ field: 'complexity', op: 'gte', values: ['13'] })).toBe('complexity ≥ 13');
  });

  it('says it is not set up, and how many tickets it holds, without a rule', () => {
    const { drum } = dispatchDrum({ ...M, rules: [] }, [ticket('a', { phase: 'wait' }), ticket('b', { phase: 'wait' })], [], undefined, NOW);
    expect(drum).toMatchObject({ face: 'unset', head: 'NOT SET UP · HOLDS 2', rows: [] });
  });

  it('rests on its first rule before any ticket', () => {
    expect(dispatchDrum(M, [], [], undefined, NOW).drum).toMatchObject({ face: 'idle', pos: 0, pick: null, head: '2 RULES · FIRST MATCH WINS', line: 'WAITING FOR A TICKET' });
  });

  it('runs at least once round from where it stood, slows down, and stops on the rule the server says held', () => {
    const t = ticket('a', { dispatchRule: 1 });
    const first = dispatchDrum(M, [t], [], undefined, NOW);
    expect(first.drum).toMatchObject({ face: 'spin', pos: 0 });
    const memo = first.memo!;
    const mid = dispatchDrum(M, [t], [], memo, NOW + SPIN_MS / 2).drum;
    expect(mid.face).toBe('spin');
    expect(mid.pos).toBeCloseTo(4 * easeOut(0.5));            // 3 rows round, then 1 more to rule 2
    const landed = dispatchDrum(M, [t], [], memo, NOW + SPIN_MS + 10).drum;
    expect(landed).toMatchObject({ face: 'landed', pos: 1, pick: 1, head: '#482 → SPEC · RULE 2', line: 'RULE 2 · HAS NEEDS:SPEC ✓' });
    /* then it rests there, even once the ticket has been taken */
    expect(dispatchDrum(M, [], [], memo, NOW + SPIN_MS + LANDED_MS).drum).toMatchObject({ face: 'idle', pos: 1, line: 'LAST · #482 → SPEC' });
  });

  it('says no rule held when the ticket went to the fallback', () => {
    const t = ticket('a', { outcome: 'triage', dispatchRule: -1 });
    const { memo } = dispatchDrum(M, [t], [], undefined, NOW);
    expect(dispatchDrum(M, [t], [], memo, NOW + SPIN_MS).drum).toMatchObject({ face: 'landed', pick: 2, line: 'NO RULE HELD · ELSE' });
  });

  it('throws the next ticket from where the last one left it', () => {
    const prev: DrumMemo = { key: 'old', from: 0, to: 1, at: NOW - 60_000, label: '#1' };
    const { memo } = dispatchDrum(M, [ticket('b', { outcome: 'human', dispatchRule: 0 })], [], prev, NOW);
    expect(memo).toMatchObject({ from: 1, to: 0, at: NOW });
  });

  it('does not play again a decision taken long before the page saw it', () => {
    const { drum } = dispatchDrum(M, [ticket('a', { dispatchRule: 1, since: iso(NOW - 60_000) })], [], undefined, NOW);
    expect(drum).toMatchObject({ face: 'idle', pos: 1 });
  });

  it('stops at once when motion is to be reduced', () => {
    expect(dispatchDrum(M, [ticket('a', { dispatchRule: 1 })], [], undefined, NOW, true).drum).toMatchObject({ face: 'landed', pos: 1 });
  });

  it('finds the rule by its lane on a server that does not say which held', () => {
    expect(dispatchDrum(M, [ticket('a', { outcome: 'human' })], [], undefined, NOW, true).drum.pick).toBe(0);
  });

  it('shows the lane no arm takes, and how many wait for it', () => {
    const s = ticket('a', { dispatchRule: 1, since: iso(NOW - 60_000) });
    expect(dispatchDrum(M, [s], [s], undefined, NOW).drum).toMatchObject({ face: 'stuck', pos: 1, head: '1 STUCK · NO ARM TAKES SPEC' });
  });
});
