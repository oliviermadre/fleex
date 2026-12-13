/**
 * "Let me pick" is where the old installer lost people: these tests pin the
 * syntax the screen promises (`1,3`, `1-3`, `1-3,5`) and the one message a
 * typo gets, so the user always knows what to fix.
 */
import { describe, it, expect } from 'vitest';
import { parsePick, compressSelection, EMPTY_PICK_ERROR } from '../src/lib/pick.ts';

describe('parsePick', () => {
  it('reads the three forms the screen advertises', () => {
    expect(parsePick('1,3', 11)).toEqual({ ok: true, nums: [1, 3] });
    expect(parsePick('1-3', 11)).toEqual({ ok: true, nums: [1, 2, 3] });
    expect(parsePick('1-3,5', 11)).toEqual({ ok: true, nums: [1, 2, 3, 5] });
  });

  it('tolerates spaces, empty segments, duplicates, a-a ranges and leading zeros', () => {
    expect(parsePick(' 2 , 4-4,, 2 ', 11)).toEqual({ ok: true, nums: [2, 4] });
    expect(parsePick('1 - 3,', 11)).toEqual({ ok: true, nums: [1, 2, 3] });
    expect(parsePick('03', 11)).toEqual({ ok: true, nums: [3] });
    expect(parsePick('1-4,2-3', 11)).toEqual({ ok: true, nums: [1, 2, 3, 4] });
  });

  it('refuses a number outside the list, naming the valid range', () => {
    expect(parsePick('1-3,12', 11)).toEqual({ ok: false, error: "12 isn't in the list (1–11)" });
    expect(parsePick('0', 4)).toEqual({ ok: false, error: "0 isn't in the list (1–4)" });
    expect(parsePick('3-9', 4)).toEqual({ ok: false, error: "9 isn't in the list (1–4)" });
  });

  it('refuses a backwards range and suggests the right one (gate decision T1)', () => {
    expect(parsePick('5-3', 11)).toEqual({ ok: false, error: '5-3 goes backwards. Did you mean 3-5?' });
  });

  it('refuses anything that is not numbers, commas and dashes, quoting the bad segment', () => {
    const msg = (s: string) => `“${s}” isn't a valid choice. Use numbers, commas and dashes: 1,3 or 1-3,5`;
    expect(parsePick('1..3', 11)).toEqual({ ok: false, error: msg('1..3') });
    expect(parsePick('a,b', 11)).toEqual({ ok: false, error: msg('a') });
    expect(parsePick('-2', 11)).toEqual({ ok: false, error: msg('-2') });
    expect(parsePick('1-', 11)).toEqual({ ok: false, error: msg('1-') });
  });

  it('stops at the first error so only one message shows', () => {
    expect(parsePick('a,99', 11)).toEqual({
      ok: false,
      error: "“a” isn't a valid choice. Use numbers, commas and dashes: 1,3 or 1-3,5",
    });
  });

  it('never accepts an empty pick: Enter on nothing must explain how to choose none', () => {
    expect(parsePick('', 11)).toEqual({ ok: false, error: EMPTY_PICK_ERROR });
    expect(parsePick(' , ,', 11)).toEqual({ ok: false, error: EMPTY_PICK_ERROR });
  });
});

describe('compressSelection', () => {
  it('turns runs of three or more into ranges and keeps pairs apart', () => {
    expect(compressSelection([1, 2, 3, 5])).toBe('1-3,5');
    expect(compressSelection([1, 2])).toBe('1,2');
    expect(compressSelection([5, 3, 4, 9, 10])).toBe('3-5,9,10');
    expect(compressSelection([])).toBe('');
  });

  it('round-trips through parsePick, which is what "Change" relies on to pre-fill the field', () => {
    for (const nums of [[1, 2, 3, 5], [2], [1, 2, 4, 5, 6, 7, 11]]) {
      expect(parsePick(compressSelection(nums), 11)).toEqual({ ok: true, nums });
    }
  });
});
