import { describe, expect, it } from 'vitest';
import { lensLayer, WHO_COLOR } from './lens';
import type { ChiefView, FactoryLayout } from './types';

const layout: FactoryLayout = { machines: [
  { id: 'a', kind: 'station', exec: 'agent', x: 0, y: 0, w: 3, h: 3, outcomes: ['done'], cap: 1, name: 'Spec' },
  { id: 'g', kind: 'station', exec: 'human_gate', x: 4, y: 0, w: 3, h: 3, outcomes: ['approve', 'reject'], cap: 2, name: 'Review' },
  { id: 'n', kind: 'station', exec: 'native', x: 8, y: 0, w: 1, h: 1, outcomes: ['done'], cap: 1 },
] } as unknown as FactoryLayout;
const view = (on: boolean, deciders: ChiefView['deciders']): ChiefView => ({ on, deciders, chiefs: [], drafts: {}, shadows: {}, thinking: {}, trials: {}, proposals: [] });

describe('the "Who decides" lens', () => {
  it('chief mode off (or a server that says nothing): every station is yours, as before chiefs', () => {
    for (const chief of [null, view(false, { a: { who: 'you' }, g: { who: 'you' } })]) {
      const l = lensLayer('who', layout, [], null, '2026-01-01T00:00:00Z', chief)!;
      expect(l.colors?.get('a')).toBe(WHO_COLOR.you);
      expect(l.colors?.get('g')).toBe(WHO_COLOR.you);
      expect(l.colors?.has('n')).toBe(false);
      expect(l.legend).toContain('every decision is yours');
    }
  });
  it('paints each station by who decides there, and counts them in the legend', () => {
    const l = lensLayer('who', layout, [], null, '2026-01-01T00:00:00Z', view(true, { a: { who: 'chief', chief: 'Ada' }, g: { who: 'shadow', chief: 'Ada' } }))!;
    expect(l.colors?.get('a')).toBe(WHO_COLOR.chief);
    expect(l.colors?.get('g')).toBe(WHO_COLOR.shadow);
    expect(l.text.get('a')).toBe('CHIEF');
    expect(l.sub?.get('a')).toBe('Ada');
    expect(l.legend).toMatch(/Chiefs on · chief 1 · shadow 1/);
  });
});
