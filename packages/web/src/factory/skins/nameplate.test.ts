import { describe, expect, it } from 'vitest';
import { EDGE, fitLabel, GAP, isTruncated, nameplateWidth, OPEN_MS, openings, openWidth, plateAbove, plateX, unfolding } from './nameplate';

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

  it('hangs above its machine, centred on it, not over the card nor spilling to its right', () => {
    /* a card from x 100 to 300 (middle 200), its top at y 120: a plate 80 × 18 */
    expect(plateAbove(200, 120, 80, 18, 800)).toEqual({ x: 160, y: 120 - GAP - 18 });
  });

  it('stays on screen above a machine at the top or the side of it', () => {
    expect(plateAbove(200, 10, 80, 18, 800).y).toBe(EDGE);
    expect(plateAbove(790, 120, 80, 18, 800).x).toBe(800 - EDGE - 80);
    expect(plateAbove(10, 120, 80, 18, 800).x).toBe(EDGE);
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

describe('fitLabel: a name shrinks down to 80 % before it is cut', () => {
  /* every character 0.6 of the size of the letters wide, whatever the font: what the canvas would measure */
  const measure = (s: string, px: number) => s.length * 0.6 * px;

  it('leaves a name that fits at its own size as it is: nothing on the floor moves', () => {
    expect(fitLabel('ABC', 100, 10, measure)).toEqual({ px: 10, text: 'ABC' });
  });

  it('writes a name short of a letter or two whole, smaller, rather than "INBOU…"', () => {
    /* INBOUND: 42 wide at 10 px, 38 of room */
    const { px, text } = fitLabel('INBOUND', 38, 10, measure);
    expect(text).toBe('INBOUND');
    expect(px).toBeLessThan(10);
    expect(px).toBeGreaterThanOrEqual(8);
    expect(measure(text, px)).toBeLessThanOrEqual(38);
  });

  it('takes the largest size that fits, rounded down to the 0.1 px the font is written at, so it never spills', () => {
    const { px } = fitLabel('INBOUND', 38, 10, measure);
    expect(px).toBe(9);
    expect(Math.round(px * 10) / 10).toBe(px);
  });

  it('keeps a name that fits just at 80 % whole', () => {
    /* 60 wide at 10 px: exactly 48 at 8 px */
    const { px, text } = fitLabel('ABCDEFGHIJ', 48, 10, measure);
    expect(text).toBe('ABCDEFGHIJ');
    expect(px).toBeCloseTo(8, 1);
    expect(measure(text, px)).toBeLessThanOrEqual(48);
  });

  it('cuts a name too long even at 80 %, at 80 %, and the nameplate is left to write it whole', () => {
    /* EXTERNAL REVIEW: 90 wide at 10 px, 72 at 8 px, 40 of room */
    const { px, text } = fitLabel('EXTERNAL REVIEW', 40, 10, measure);
    expect(px).toBe(8);
    expect(text.endsWith('…')).toBe(true);
    expect(text).not.toBe('EXTERNAL REVIEW');
    expect(measure(text, 8)).toBeLessThanOrEqual(40);
  });

  it('keeps three letters and the ellipsis in a zone with no room at all', () => {
    expect(fitLabel('INBOUND', 0, 10, measure)).toEqual({ px: 8, text: 'INB…' });
    expect(fitLabel('INBOUND', -5, 10, measure)).toEqual({ px: 8, text: 'INB…' });
  });

  it('only cuts, as before, when shrinking is not allowed (minScale 1: the Neon and 3D skins)', () => {
    expect(fitLabel('INBOUND', 38, 10, measure, 1)).toEqual({ px: 10, text: 'INBOU…' });
  });
});
