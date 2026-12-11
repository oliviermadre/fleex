import { describe, expect, it } from 'vitest';
import { LIGHT_COLOR, lightOf } from './ticketLight';
import type { FactoryTicket } from './types';

const T = (phase: string, outcome?: string) => ({ ticketId: 't', phase, outcome }) as unknown as FactoryTicket;

describe('lightOf', () => {
  it('failed', () => { expect(lightOf(T('failed'))).toBe('failed'); });
  it('failed when the run on its way out of a zone failed', () => { expect(lightOf({ ...T('zone'), releaseRun: { status: 'failed', attempts: 3, error: 'x' } })).toBe('failed'); });
  it('waits for you: a question, a decision, set aside, lying on the floor', () => {
    for (const p of ['question', 'review', 'aside', 'loose']) expect(lightOf(T(p))).toBe('you');
  });
  it('running', () => { expect(lightOf(T('running'))).toBe('running'); });
  it('running while an agent launched by hand works on it, whatever it waited for (#955)', () => {
    for (const p of ['zone', 'question', 'aside', 'failed']) expect(lightOf({ ...T(p), agentRun: { executionId: 'm1', startedAt: '' } })).toBe('running');
  });
  it('otherwise idle', () => {
    for (const p of ['wait', 'belt', 'zone']) expect(lightOf(T(p))).toBe('idle');
  });
  it('colours', () => {
    expect(LIGHT_COLOR).toEqual({ failed: '#ef4444', you: '#f59e0b', running: '#2fbf65', idle: '#9ca3af' });
  });
});
