import { describe, it, expect } from 'vitest';
import { ARROW_SIZE, EDGE_MARGIN, GROUP_PX, TAB_ROOM, arrowLabel, edgeArrows, hudBoxes, inView } from './edgeArrows';
import { HUD } from './hudShape';

const W = 1600, H = 900, PAD = EDGE_MARGIN + ARROW_SIZE / 2;

describe('arrows at the edge of the view', () => {
  it('gives none to what is in view: the arrows are only for what one cannot see', () => {
    expect(edgeArrows([{ id: 'a', x: 800, y: 300 }, { id: 'b', x: 100, y: 100 }], W, H, HUD)).toEqual([]);
  });

  it('gives none to nothing selected', () => {
    expect(edgeArrows([], W, H, HUD)).toEqual([]);
  });

  it('puts the arrow of something far right against the right edge, pointing right', () => {
    const [a] = edgeArrows([{ id: 'a', x: 5000, y: H / 2 }], W, H, HUD);
    expect(a!.x).toBeCloseTo(W - PAD);                                        // the disc 12 px from the edge
    expect(a!.y).toBeCloseTo(H / 2);
    expect(a!.angle).toBeCloseTo(0);
  });

  it('puts it on the left, the top, or a corner, pointing that way', () => {
    const [l] = edgeArrows([{ id: 'l', x: -3000, y: H / 2 }], W, H, HUD);
    expect(l!.x).toBeCloseTo(PAD); expect(Math.abs(l!.angle)).toBeCloseTo(Math.PI);
    const [t] = edgeArrows([{ id: 't', x: W / 2, y: -2000 }], W, H, HUD);
    expect(t!.y).toBeCloseTo(PAD); expect(t!.angle).toBeCloseTo(-Math.PI / 2);
    /* up and to the right, along the diagonal of the view: it leaves by the top, on the way to the corner */
    const [d] = edgeArrows([{ id: 'd', x: W / 2 + 4 * W, y: H / 2 - 4 * H }], W, H, HUD);
    expect(d!.y).toBeCloseTo(PAD);
    expect(d!.x).toBeGreaterThan(W / 2); expect(d!.x).toBeLessThanOrEqual(W - PAD);
    expect(d!.angle).toBeLessThan(0); expect(d!.angle).toBeGreaterThan(-Math.PI / 2);
  });

  it('counts what the console covers as out of view, and keeps the arrow off the console', () => {
    /* under the minimap's block, though inside the canvas */
    const under = { id: 'u', x: 100, y: H - 20 };
    expect(inView(under.x, under.y, W, H, hudBoxes(W, H, HUD))).toBe(false);
    const [a] = edgeArrows([under], W, H, HUD);
    expect(a).toBeDefined();
    /* on top of the block (and of its tab), the disc's half and the margin clear of it */
    const top = H - HUD.step - TAB_ROOM;
    expect(a!.y + ARROW_SIZE / 2).toBeLessThanOrEqual(top - EDGE_MARGIN + 1e-6);
    for (const b of hudBoxes(W, H, HUD)) {
      const overlaps = a!.x + 14 > b.x && a!.x - 14 < b.x + b.w && a!.y + 14 > b.y && a!.y - 14 < b.y + b.h;
      expect(overlaps).toBe(false);
    }
  });

  it('lets an arrow go down to the foot of the view when the console is put away', () => {
    const far = { id: 'f', x: -6200, y: 4750 };                               // down and to the left, past the minimap's block
    const [shown] = edgeArrows([far], W, H, HUD), [hidden] = edgeArrows([far], W, H, null);
    expect(hidden!.y).toBeCloseTo(H - PAD);
    expect(shown!.y).toBeLessThan(H - HUD.step - TAB_ROOM);
    /* and what the console hid is in view again */
    expect(edgeArrows([{ id: 'u', x: 100, y: H - 20 }], W, H, null)).toEqual([]);
  });

  it('makes arrows closer than 44 px one, with all they point at, and keeps one 45 px off apart', () => {
    /* far right, so that the arrows all land on the right edge, as far apart as the targets' heights, scaled */
    const at = (dy: number) => H / 2 + dy;
    const far = 100_000, k = far / (W / 2 - PAD);                                    // on the right edge, y moves by dy / k
    const near = edgeArrows([{ id: 'a', x: far, y: at(0) }, { id: 'b', x: far, y: at((GROUP_PX - 1) * k) }], W, H, null);
    expect(near).toHaveLength(1);
    expect(near[0]!.ids.sort()).toEqual(['a', 'b']);
    const apart = edgeArrows([{ id: 'a', x: far, y: at(0) }, { id: 'b', x: far, y: at((GROUP_PX + 1) * k) }], W, H, null);
    expect(apart).toHaveLength(2);
  });

  it('groups one link at a time, and points a group at the middle of what it holds', () => {
    const far = 100_000, k = far / (W / 2 - PAD), y = (dy: number) => H / 2 + dy * k;
    const arrows = edgeArrows([
      { id: 'a', x: far, y: y(0) }, { id: 'b', x: far, y: y(30) }, { id: 'c', x: far, y: y(60) },   // a-b-c, each 30 px from the next
      { id: 'd', x: far, y: y(-120) },                                                              // well away
    ], W, H, null);
    expect(arrows).toHaveLength(2);
    const three = arrows.find((a) => a.ids.length === 3)!;
    expect(three.ids.sort()).toEqual(['a', 'b', 'c']);
    expect(three.y).toBeCloseTo(H / 2 + 30, 0);                               // aimed at the middle one
    expect(arrows.find((a) => a.ids.length === 1)!.ids).toEqual(['d']);
  });

  it('gives none to what is behind the camera', () => {
    expect(edgeArrows([{ id: 'a', x: 5000, y: 10, behind: true }], W, H, HUD)).toEqual([]);
  });

  it('gives none when the view is too small for a disc', () => {
    expect(edgeArrows([{ id: 'a', x: 5000, y: 10 }], 40, 40, null)).toEqual([]);
  });
});

describe('what an arrow says', () => {
  it('names what it points at, or how many and the first three', () => {
    expect(arrowLabel(['Code review'])).toBe('Go to Code review');
    expect(arrowLabel(['A', 'B'])).toBe('Go to 2 selected: A, B');
    expect(arrowLabel(['A', 'B', 'C', 'D'])).toBe('Go to 4 selected: A, B, C…');
  });
});
