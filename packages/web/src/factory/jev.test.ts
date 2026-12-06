import { describe, expect, it } from 'vitest';
import { JEV_STARTER, jevGap, jevOutcomes, jevRoute, jevSummary, normaliseJev, rulesFrom } from './jev';
import { LaneTally } from './laneTally';
import type { FactoryStats, FactoryTicket } from './types';
import { specFor } from './layoutOps';
import { machineParts } from './machineArt';
import { isUnset } from './stationConsole';
import type { StationSpec } from './types';

describe('a Jev station on the page', () => {
  const placed = specFor('jev', 10, 10, 0) as StationSpec;

  it('is placed set up, with the lanes of its starter table as its doors', () => {
    expect(placed.exec).toBe('jev');
    expect(placed.outcomes).toEqual(['clarify', 'bug', 'feature', 'unsure']);
    expect(placed.jev!.slug).toBe('jev');
    expect(isUnset(placed)).toBe(false);
    expect(jevSummary(placed.jev)).toBe('2 questions');
    expect(placed.w).toBe(7);
  });

  it('is unset without a question', () => {
    const empty = { ...placed, jev: normaliseJev({}, 'Tri') };
    expect(jevGap(empty.jev)).toBe('no question');
    expect(isUnset(empty)).toBe(true);
  });

  it('routes as the server does: first rule that holds, else the fallback', () => {
    const spec = normaliseJev(JEV_STARTER, 'Jev');
    const kind = { type: 'choice' as const, answer: 'bug', prob: 0.8, confidence: 0.6, margin: 0.7, probs: {} };
    expect(jevRoute(spec, { kind, clear: { type: 'noul', p: 0.9 } }).lane).toBe('bug');
    expect(jevRoute(spec, { kind, clear: { type: 'noul', p: 0.1 } }).lane).toBe('clarify');
    expect(jevRoute(spec, { kind: { ...kind, confidence: 0.1 }, clear: { type: 'noul', p: 0.9 } }).lane).toBe('unsure');
    expect(jevOutcomes(spec)).toContain('unsure');
  });

  it('gives its places under half its width, and keeps its board of lanes clear of the arms on its edge', () => {
    for (const s of [placed, { ...placed, w: 5 }, { ...placed, cap: 6 }]) {
      const P = machineParts(s);
      expect(P.places).toHaveLength(Math.min(6, s.cap));
      expect(P.work.w).toBeLessThan(s.w / 2);
      expect(P.lanes!.x).toBeGreaterThan(P.work.x + P.work.w);
      expect(P.lanes!.w).toBeGreaterThan(P.work.w);
      expect(s.x + s.w - (P.lanes!.x + P.lanes!.w)).toBeGreaterThanOrEqual(0.85 - 1e-9);
    }
    const P = machineParts(placed);
    expect(P.aside).not.toBeNull();
    expect(machineParts({ ...placed, exec: 'agent' }).lanes).toBeNull();
  });

  it('writes one rule per option, or yes and no lanes, for what no rule covers yet', () => {
    const spec = normaliseJev({ questions: [
      { key: 'kind', type: 'choice', ins: 'x', opts: [{ name: 'dev', desc: '' }, { name: 'people', desc: '' }, { name: 'leadership', desc: '' }] },
      { key: 'clear', type: 'noul', ins: 'y', opts: [] },
    ], rules: [{ when: [{ q: 'kind', field: 'answer', op: 'is', values: ['dev'] }], to: 'build' }] }, 'Tri');
    const rules = rulesFrom(spec, 'kind');
    expect(rules.map((r) => r.to)).toEqual(['build', 'people', 'leadership']);
    expect(rulesFrom({ ...spec, rules }, 'kind')).toHaveLength(3);
    expect(rulesFrom(spec, 'kind', 0.3)[1]!.when).toEqual([{ q: 'kind', field: 'answer', op: 'is', values: ['people'] }, { q: 'kind', field: 'confidence', op: 'gte', n: 0.3 }]);
    expect(rulesFrom(spec, 'clear').slice(1).map((r) => r.to)).toEqual(['clear-yes', 'clear-no']);
    expect(normaliseJev({ ...spec, rules: rulesFrom(spec, 'kind', 0.3) }).rules).toHaveLength(3);
  });
});

describe('the lane counts of a station', () => {
  const stats = (until: string, outcomes: Record<string, number>) => ({ since: '', until, days: 7, machines: [{ machineId: 'j', outcomes }] }) as unknown as FactoryStats;
  const out = (runId: string, outcome: string) => ({ ticketId: runId, machineId: 'j', phase: 'out', outcome, runId }) as unknown as FactoryTicket;

  it('keeps a ticket counted once it has left, until the stats count it themselves', () => {
    const tally = new LaneTally();
    tally.note([out('r1', 'people')], '2026-12-05T10:00:01Z');
    tally.note([out('r1', 'people')], '2026-12-05T10:00:02Z');
    tally.note([], '2026-12-05T10:00:03Z');
    expect(tally.counts('j', stats('2026-12-05T10:00:00Z', { dev: 2 }))).toEqual({ dev: 2, people: 1 });
    expect(tally.counts('j', stats('2026-12-05T10:01:00Z', { dev: 2, people: 1 }))).toEqual({ dev: 2, people: 1 });
    expect(tally.counts('other', null)).toEqual({});
  });
});
