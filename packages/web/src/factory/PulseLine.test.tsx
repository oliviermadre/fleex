import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { isFlat, PulseLine, pulsePath } from './PulseLine';

afterEach(cleanup);

/** The heights of a path's points, from its `M`/`L` commands. */
const ys = (d: string) => d.split(' ').map((p) => Number(p.split(',')[1]));

describe('a line of activity', () => {
  it('rises where something happened, scaled to the busiest slice, and keeps its stroke inside the box', () => {
    const y = ys(pulsePath([0, 2, 0, 1], 100, 6));
    expect(y[1]).toBeCloseTo(0.75);
    expect(y[0]).toBeCloseTo(5.25);
    expect(y[3]!).toBeGreaterThan(y[1]!);
    expect(y[3]!).toBeLessThan(y[0]!);
  });

  it('is flat and faint when nothing happened, or when nothing is known', () => {
    for (const v of [[0, 0, 0], undefined, null]) {
      expect(isFlat(v)).toBe(true);
      expect(new Set(ys(pulsePath(v, 100, 6))).size).toBe(1);
    }
    render(<PulseLine values={[0, 0]} color="#f00" width={40} height={6} label="nothing" />);
    const svg = screen.getByRole('img', { name: 'nothing' });
    expect(svg.getAttribute('data-flat')).toBe('true');
    expect(svg.querySelector('path')!.getAttribute('stroke')).toBe('var(--theme-text-faint)');
  });

  it('is drawn in the colour it is given as soon as anything happened', () => {
    render(<PulseLine values={[0, 1]} color="#3b82f6" width="fill" height={6} label="one" />);
    const svg = screen.getByRole('img', { name: 'one' });
    expect(svg.getAttribute('data-flat')).toBeNull();
    expect(svg.getAttribute('width')).toBe('100%');
    expect(svg.querySelector('path')!.getAttribute('stroke')).toBe('#3b82f6');
  });
});
