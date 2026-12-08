import { describe, expect, it } from 'vitest';
import { MinimapPings, PING_MS, RING_TO, STILL_PING_MS, rings, waiting } from './minimapPing';
import { QUESTION_OUTCOME, type TicketPhase } from './types';

const t = (ticketId: string, phase: TicketPhase, outcome = '') => ({ ticketId, phase, outcome });
const ids = (m: Map<string, unknown>) => [...m.keys()];

/** A floor seen once (the reference), with T1 at work. */
function watched(): MinimapPings {
  const p = new MinimapPings();
  p.observe('A', [t('t1', 'running')], 0);
  return p;
}

describe('waiting', () => {
  it('is the minimap\'s hot ticket: a decision, a question, a failed run, lying on the floor; not one set aside', () => {
    expect(waiting(t('x', 'review'))).toBe(true);
    expect(waiting(t('x', 'question'))).toBe(true);
    expect(waiting(t('x', 'wait', QUESTION_OUTCOME))).toBe(true);
    expect(waiting(t('x', 'failed'))).toBe(true);
    expect(waiting(t('x', 'loose'))).toBe(true);
    expect(waiting(t('x', 'running'))).toBe(false);
    expect(waiting(t('x', 'aside'))).toBe(false);
  });
});

describe('MinimapPings', () => {
  it('pings a ticket that starts to wait, from the time its snapshot was received (CA1)', () => {
    const p = watched();
    p.observe('A', [t('t1', 'review')], 1000);
    expect(p.active(1300, false).get('t1')?.startedAt).toBe(1000);
  });

  it('pings a ticket that shows up already waiting after the reference: put down on the floor, come from another (CA2)', () => {
    const p = watched();
    p.observe('A', [t('t1', 'running'), t('u', 'loose')], 500);
    expect(ids(p.active(600, false))).toEqual(['u']);
  });

  it('pings nothing on the first snapshot: what waits as the page opens is not news, no fireworks (CA3)', () => {
    const p = new MinimapPings();
    p.observe('A', [t('t1', 'failed'), t('t2', 'review')], 0);
    expect(p.active(100, false).size).toBe(0);
    expect(p.busy(100, false)).toBe(false);
  });

  it('takes a new reference on each floor gone to, so the waits piled up there do not all ping (CA4)', () => {
    const p = new MinimapPings();
    p.observe('A', [t('t1', 'review')], 0);
    p.observe('B', [t('t9', 'failed')], 100);
    p.observe('A', [t('t1', 'review'), t('t2', 'loose')], 200);
    expect(p.active(300, false).size).toBe(0);
  });

  it('takes a new reference after a reset (the snapshot read again from scratch)', () => {
    const p = watched();
    p.reset();
    p.observe('A', [t('t1', 'review')], 100);
    expect(p.active(200, false).size).toBe(0);
  });

  it('pings once per wait, even if its reason changes or the same snapshot comes again (CA5)', () => {
    const p = watched();
    p.observe('A', [t('t1', 'question')], 1000);
    for (let i = 1; i <= 5; i++) p.observe('A', [t('t1', i < 3 ? 'question' : 'failed')], 1000 + i * 600);
    expect(p.active(2000, false).get('t1')?.startedAt).toBe(1000);
    p.observe('A', [t('t1', 'failed')], 5000);
    expect(p.active(5100, false).size).toBe(0);
  });

  it('pings again a ticket that left the wait and came back to it (CA6)', () => {
    const p = watched();
    p.observe('A', [t('t1', 'review')], 1000);
    p.observe('A', [t('t1', 'running')], 5000);
    p.observe('A', [t('t1', 'review')], 6000);
    expect(p.active(6100, false).get('t1')?.startedAt).toBe(6000);
  });

  it('pings again a ticket that went off the floor and came back waiting', () => {
    const p = watched();
    p.observe('A', [t('t1', 'review')], 1000);
    p.observe('A', [], 5000);
    p.observe('A', [t('t1', 'loose')], 6000);
    expect(p.active(6100, false).get('t1')?.startedAt).toBe(6000);
  });

  it('stops a ping at once when its ticket is no longer waiting: a ticket dealt with does not pulse (CA7)', () => {
    const p = watched();
    p.observe('A', [t('t1', 'review')], 1000);
    p.observe('A', [t('t1', 'running')], 1500);
    expect(p.active(1600, false).size).toBe(0);
    expect(p.busy(1600, false)).toBe(false);
  });

  it('ends a ping after 2.5 s, or 1.5 s held still (CA8)', () => {
    const p = watched();
    p.observe('A', [t('t1', 'review')], 0);
    expect(p.active(PING_MS - 1, false).has('t1')).toBe(true);
    expect(p.active(PING_MS, false).has('t1')).toBe(false);
    expect(p.busy(PING_MS - 1, false)).toBe(true);
    expect(p.busy(PING_MS, false)).toBe(false);
    expect(p.active(STILL_PING_MS - 1, true).has('t1')).toBe(true);
    expect(p.active(STILL_PING_MS, true).has('t1')).toBe(false);
  });

  it('keeps several pings at once', () => {
    const p = new MinimapPings();
    p.observe('A', [t('t1', 'running'), t('t2', 'running')], 0);
    p.observe('A', [t('t1', 'review'), t('t2', 'failed')], 100);
    expect(ids(p.active(200, false)).sort()).toEqual(['t1', 't2']);
  });
});

describe('rings (CA9)', () => {
  it('starts with one small, solid ring', () => {
    expect(rings(0, false)).toEqual([{ r: 3, alpha: 1 }]);
  });

  it('sends the next rings 350 ms apart', () => {
    expect(rings(400, false)).toHaveLength(2);
    expect(rings(800, false)).toHaveLength(3);
  });

  it('grows each ring as it fades', () => {
    const [first, second] = rings(800, false);
    expect(first!.r).toBeGreaterThan(second!.r);
    expect(first!.alpha).toBeLessThan(second!.alpha);
  });

  it('ends on one wide, all but gone ring, then nothing', () => {
    const last = rings(PING_MS - 1, false);
    expect(last).toHaveLength(1);
    expect(last[0]!.r).toBeCloseTo(RING_TO, 1);
    expect(last[0]!.alpha).toBeLessThan(0.01);
    expect(rings(PING_MS, false)).toEqual([]);
  });

  it('holds one ring still for whoever asked for less motion', () => {
    expect(rings(0, true)).toEqual([{ r: 8, alpha: 1 }]);
    expect(rings(1200, true)).toEqual([{ r: 8, alpha: 1 }]);
    expect(rings(STILL_PING_MS, true)).toEqual([]);
  });
});
