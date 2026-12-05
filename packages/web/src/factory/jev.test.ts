import { describe, expect, it } from 'vitest';
import { JEV_STARTER, jevGap, jevOutcomes, jevRoute, jevSummary, normaliseJev } from './jev';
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
    expect(jevSummary(placed.jev)).toBe('2 questions · 4 lanes');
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

  it('has places and a board of lanes beside them, inside its body', () => {
    const P = machineParts(placed);
    expect(P.places).toHaveLength(2);
    expect(P.lanes).not.toBeNull();
    expect(P.lanes!.x).toBeGreaterThan(P.work.x + P.work.w);
    expect(P.lanes!.x + P.lanes!.w).toBeLessThanOrEqual(placed.x + placed.w);
    expect(P.aside).not.toBeNull();
    expect(machineParts({ ...placed, exec: 'agent' }).lanes).toBeNull();
  });
});
