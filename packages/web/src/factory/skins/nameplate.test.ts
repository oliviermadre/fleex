import { describe, expect, it } from 'vitest';
import { EDGE, isTruncated, nameplateWidth, OPEN_MS, openings, openWidth, plateX, unfolding } from './nameplate';

describe('nameplate', () => {
  it('opens only a name the card cut: one that fits keeps its look under the pointer', () => {
    expect(isTruncated(120, 100)).toBe(true);
    expect(isTruncated(100, 100)).toBe(false);
    expect(isTruncated(80, 100)).toBe(false);
  });

  it('holds the whole name with the padding of every plate on both sides', () => {
    expect(nameplateWidth(200, 14)).toBeCloseTo(200 + 2 * 6.3);
  });

  it('keeps where the label is anchored, so the start of a name does not move when it opens', () => {
    expect(plateX(100, 'left', 50, 800)).toBe(100);
    expect(plateX(100, undefined, 50, 800)).toBe(100);
    expect(plateX(100, 'center', 50, 800)).toBe(75);
    expect(plateX(100, 'right', 50, 800)).toBe(50);
  });

  it('moves a plate in from the edge of the screen, so the whole name is seen', () => {
    expect(plateX(760, 'left', 100, 800)).toBe(800 - EDGE - 100);
    expect(plateX(20, 'center', 100, 800)).toBe(EDGE);
    expect(plateX(300, 'left', 800, 800)).toBe(EDGE);
  });

  it('opens from the cut width to the whole one in OPEN_MS, at once when motion is to be reduced', () => {
    expect(openWidth(60, 160, 0, false)).toBe(60);
    expect(openWidth(60, 160, OPEN_MS, false)).toBe(160);
    expect(openWidth(60, 160, OPEN_MS * 5, false)).toBe(160);
    const half = openWidth(60, 160, OPEN_MS / 2, false);
    expect(half).toBeGreaterThan(110); // ease-out: past halfway at half the time
    expect(half).toBeLessThan(160);
    expect(openWidth(60, 160, 0, true)).toBe(160);
  });

  it('opens the selected machine and the one under the pointer, the latter painted last', () => {
    expect(unfolding('b', 'a')).toEqual(['a', 'b']);
    expect(unfolding('a', 'a')).toEqual(['a']);
    expect(unfolding(null, null)).toEqual([]);
    /* a selection of several machines has no selected one (`selMachine` is null): it opens nothing */
    expect(unfolding(null, undefined)).toEqual([]);
  });

  it('keeps a plate open while it stays asked for, and opens one asked again from the start', () => {
    let o = openings(new Map(), ['a'], 1000);
    o = openings(o, ['a'], 1050);
    expect(o.get('a')).toBe(1000);
    /* the pointer slides from a to b: a closes, b opens now */
    o = openings(o, ['b'], 1100);
    expect(o.has('a')).toBe(false);
    expect(o.get('b')).toBe(1100);
    o = openings(o, ['a', 'b'], 1200);
    expect(o.get('a')).toBe(1200);
    expect(o.get('b')).toBe(1100);
  });
});
