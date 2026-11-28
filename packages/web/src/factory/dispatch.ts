import type { DispatchRule } from './types';

/**
 * A dispatch station on the page: the lanes its table names, then its fallback, are its outcomes. Mirrors the
 * server's `dispatch.ts`, so the doors are right before the floor is saved.
 */
export const DEFAULT_FALLBACK = 'triage';
export function dispatchOutcomes(rules: readonly DispatchRule[], fallback: string | undefined): string[] {
  const lanes = rules.map((r) => r.to.trim()).filter(Boolean);
  return [...new Set([...lanes, fallback?.trim() || DEFAULT_FALLBACK])];
}

/** A table to start from: the lanes a qualified ticket is sorted into, by complexity and by what it needs. */
export const STARTER_RULES: DispatchRule[] = [
  { when: [{ field: 'outcome', op: 'is', values: ['unsure'] }], to: 'human' },
  { when: [{ field: 'tag', op: 'is', values: ['needs:design'] }], to: 'design' },
  { when: [{ field: 'complexity', op: 'gte', values: ['13'] }], to: 'product' },
  { when: [{ field: 'tag', op: 'is', values: ['needs:spec'] }], to: 'spec' },
  { when: [{ field: 'complexity', op: 'between', values: ['0', '3'] }], to: 'direct' },
];
