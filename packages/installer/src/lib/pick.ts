/**
 * The number syntax of "Let me pick" (RG-PICK) and its inverse (RG-COMP).
 *
 * `1,3` picks two rows, `1-3` a range, `1-3,5` both. The first bad segment
 * stops the parse so the user reads one short, actionable message.
 */

export type PickResult = { ok: true; nums: number[] } | { ok: false; error: string };

export const EMPTY_PICK_ERROR = 'Pick at least one number, or press Esc and choose Add none';

const invalidSegment = (segment: string): string =>
  `“${segment}” isn't a valid choice. Use numbers, commas and dashes: 1,3 or 1-3,5`;

const outOfList = (x: number, n: number): string => `${x} isn't in the list (1–${n})`;

/** Parse `text` against a list of `n` numbered rows. */
export function parsePick(text: string, n: number): PickResult {
  const segments = text
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  if (segments.length === 0) return { ok: false, error: EMPTY_PICK_ERROR };

  const picked = new Set<number>();
  for (const segment of segments) {
    const single = /^(\d+)$/.exec(segment);
    if (single) {
      const k = Number(single[1]);
      if (k < 1 || k > n) return { ok: false, error: outOfList(k, n) };
      picked.add(k);
      continue;
    }
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(segment);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (a > b) return { ok: false, error: `${a}-${b} goes backwards. Did you mean ${b}-${a}?` };
      if (a < 1 || a > n) return { ok: false, error: outOfList(a, n) };
      if (b > n) return { ok: false, error: outOfList(b, n) };
      for (let k = a; k <= b; k++) picked.add(k);
      continue;
    }
    return { ok: false, error: invalidSegment(segment) };
  }
  return { ok: true, nums: [...picked].sort((x, y) => x - y) };
}

/** `[1,2,3,5]` → `1-3,5`. Runs of three or more become a range; two stay `a,b`. */
export function compressSelection(nums: readonly number[]): string {
  const sorted = [...new Set(nums)].sort((x, y) => x - y);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    if (j - i >= 2) {
      parts.push(`${sorted[i]}-${sorted[j]}`);
    } else {
      for (let k = i; k <= j; k++) parts.push(String(sorted[k]));
    }
    i = j + 1;
  }
  return parts.join(',');
}
