import { describe, expect, it } from 'vitest';
import { exitRows } from './FactoryExitLog';
import { greyOf, mergeShelf, shelfGrid, shelfHead, shelfHit, shelfView, shelvesOf, slotAt, SHELF_T, type ShelfEntry } from './exitShelf';
import type { ExitLog } from './types';

const ticket = (machineId: string, n: number, shippedAt: string, more: Partial<ExitLog['tickets'][number]> = {}): ExitLog['tickets'][number] => ({
  machineId, ticketId: `t${n}`, displayId: n, title: `Ticket ${n}`, type: 'build', priority: 'medium', boardId: 'b', status: 'done', archived: false, tags: [], handedAt: '2026-12-01T08:00:00Z', shippedAt, outcome: 'shipped', ...more,
});
const log = (tickets: ExitLog['tickets'], items: ExitLog['items'] = []): ExitLog => ({ machineId: null, days: 7, since: '2026-12-01T00:00:00Z', exits: [], tickets, items });
const entry = (id: string, shippedAt: string): ShelfEntry => ({ id, type: 'build', ref: `#${id}`, title: id, shippedAt });

describe('the shelves read from the exits\' log', () => {
  it('keeps all that left by each exit over the period, the latest first: the shelf fills the exit, the rest is counted', () => {
    const s = shelvesOf(exitRows(log([
      ticket('ex', 1, '2026-12-02T10:00:00Z'), ticket('ex', 2, '2026-12-03T10:00:00Z'), ticket('ex', 3, '2026-12-04T10:00:00Z'), ticket('ex', 4, '2026-12-05T10:00:00Z'),
      ticket('bin', 5, '2026-12-01T10:00:00Z', { outcome: 'cancelled', status: 'cancelled' }),
    ])));
    expect(s.ex!.map((e) => e.ref)).toEqual(['#4', '#3', '#2', '#1']);
    expect(s.bin!.map((e) => e.ref)).toEqual(['#5']);
  });

  it('counts an item as a ticket, as the exit\'s counter does, and names it by its source', () => {
    const s = shelvesOf(exitRows(log([ticket('ex', 1, '2026-12-02T10:00:00Z')], [
      { machineId: 'ex', itemId: 'i1', source: 'gmail', title: 'A mail', author: 'a', url: null, tags: [], handedAt: '2026-12-02T09:00:00Z', shippedAt: '2026-12-03T10:00:00Z' },
    ])));
    expect(s.ex!.map((e) => [e.ref, e.type])).toEqual([['Gmail', 'src:gmail'], ['#1', 'build']]);
    expect(shelfHead(s.ex![0]!)).toBe('Gmail A mail');
  });

  it('says a ticket deleted since is deleted, instead of a number that no longer leads anywhere', () => {
    const s = shelvesOf(exitRows(log([ticket('ex', 1, '2026-12-02T10:00:00Z', { displayId: null })])));
    expect(shelfHead(s.ex![0]!)).toBe('Deleted ticket Ticket 1');
  });
});

describe('a live departure on top of what the server said', () => {
  it('puts the one seen leaving on top, and shows a ticket once when the server already holds it', () => {
    const server = [entry('a', '2026-12-02T10:00:00Z'), entry('b', '2026-12-02T09:00:00Z'), entry('c', '2026-12-02T08:00:00Z')];
    expect(mergeShelf(server, [entry('d', '2026-12-02T11:00:00Z')]).map((e) => e.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(mergeShelf(server, [entry('a', '2026-12-02T10:00:01Z')]).map((e) => e.id)).toEqual(['a', 'b', 'c']);
    /* nothing seen leaving: what the server said, as it is (the view kept from frame to frame holds) */
    expect(mergeShelf(server, [])).toBe(server);
  });
});

describe('where the tokens stand in an exit', () => {
  const g = shelfGrid({ x: 0, y: 0, w: 3, h: 3 })!;

  it('fills the frame as a box is filled: the latest in the top left corner, then along the row, then the next row', () => {
    expect([g.cols, g.rows]).toEqual([4, 3]);
    const first = slotAt(g, 0), second = slotAt(g, 1), nextRow = slotAt(g, g.cols);
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThan(first.x);
    /* the next row starts back at the left, under the first */
    expect(nextRow.x).toBe(first.x);
    expect(nextRow.y).toBeGreaterThan(first.y);
    /* top left, not centred */
    expect(first.x).toBeLessThan(1);
    expect(first.y).toBeLessThan(1);
  });

  it('keeps the tokens smaller than a ticket on a belt, and apart', () => {
    expect(g.T).toBe(SHELF_T);
    expect(SHELF_T).toBeLessThan(0.55);
    expect(g.step).toBeGreaterThan(g.T);
  });

  it('stays inside the frame, clear of the name at the top and of the count at the bottom', () => {
    const last = slotAt(g, g.cols * g.rows - 1);
    expect(slotAt(g, 0).y - g.T / 2).toBeGreaterThanOrEqual(0.5);
    expect(last.x + g.T / 2).toBeLessThanOrEqual(3 - 0.06);
    expect(last.y + g.T / 2).toBeLessThanOrEqual(3 - 0.7);
  });

  it('holds more on a larger exit, the tokens keeping their size', () => {
    const big = shelfGrid({ x: 0, y: 0, w: 6, h: 4 })!;
    expect(big.cols * big.rows).toBeGreaterThan(g.cols * g.rows);
    expect(big.T).toBe(g.T);
  });

  it('gives no place at all when not even one token fits: the exit shows its mark alone (CA12)', () => {
    expect(shelfGrid({ x: 0, y: 0, w: 2, h: 1 })).toBeNull();
  });

  it('moves a token along a row, and from the end of a row to the start of the next', () => {
    expect(slotAt(g, 0.5).x).toBeCloseTo((slotAt(g, 0).x + slotAt(g, 1).x) / 2);
    const end = slotAt(g, g.cols - 1), start = slotAt(g, g.cols), mid = slotAt(g, g.cols - 0.5);
    expect(mid.y).toBeCloseTo((end.y + start.y) / 2);
  });
});

describe('the tokens of a shelf', () => {
  const ids = 'abcdefgh'.split('');
  const es = ids.map((id, i) => entry(id, `2026-12-02T1${9 - i}:00:00Z`));

  it('stands every one whole at its place, the latest first, when they fit (no fading: done is shown by grey and size)', () => {
    const v = shelfView(es.slice(0, 3), 12, null, 1);
    expect(v.tokens.map((t) => [t.e.id, t.slot, t.grow])).toEqual([['a', 0, 1], ['b', 1, 1], ['c', 2, 1]]);
    expect(v.more).toBe(0);
  });

  it('fills every place when exactly as many left', () => {
    const v = shelfView(es.slice(0, 4), 4, null, 1);
    expect(v.tokens).toHaveLength(4);
    expect(v.more).toBe(0);
  });

  it('says « +N » in the last place when more left than it has room for: the oldest are the ones counted', () => {
    const v = shelfView(es, 4, null, 1);
    expect(v.tokens.map((t) => t.e.id)).toEqual(['a', 'b', 'c']);
    expect(v.more).toBe(5);
  });

  it('swells a newcomer into the first place while the others move along a place (CA6)', () => {
    const start = shelfView(es.slice(0, 3), 12, 'a', 0), mid = shelfView(es.slice(0, 3), 12, 'a', 0.5);
    const of = (v: typeof mid, id: string) => v.tokens.find((t) => t.e.id === id)!;
    expect(of(start, 'a')).toMatchObject({ slot: 0, grow: 0 });
    expect(of(start, 'b')).toMatchObject({ slot: 0, grow: 1 });
    expect(of(mid, 'b').slot).toBeCloseTo(0.5);
    expect(of(mid, 'c').slot).toBeCloseTo(1.5);
    expect(shelfView(es.slice(0, 3), 12, 'a', 1)).toEqual(shelfView(es.slice(0, 3), 12, null, 1));
  });
});

describe('the token under the pointer', () => {
  const exit = { x: 0, y: 0, w: 3, h: 3 }, a = entry('a', '2026-12-02T10:00:00Z'), b = entry('b', '2026-12-02T09:00:00Z');
  const { tokens } = shelfView([a, b], 12, null, 1);

  it('is the one the pointer is on, and none off the tokens', () => {
    const g = shelfGrid(exit)!, at = (i: number) => slotAt(g, i);
    expect(shelfHit(exit, tokens, at(0).x, at(0).y)?.id).toBe('a');
    expect(shelfHit(exit, tokens, at(1).x, at(1).y)?.id).toBe('b');
    expect(shelfHit(exit, tokens, at(0).x, 0.1)).toBeNull();
    expect(shelfHit(exit, tokens, at(2).x, at(2).y)).toBeNull();   // an empty place
  });
});

describe('the grey of a token', () => {
  it('keeps the lightness of its type and drops its hue', () => {
    expect(greyOf('#ffffff')).toBe('#ffffff');
    expect(greyOf('#000000')).toBe('#000000');
    const g = greyOf('#4ade80');
    expect(g).toMatch(/^#([0-9a-f]{2})\1\1$/);
    expect(greyOf('#facc15')).not.toBe(greyOf('#60a5fa'));
  });
});
