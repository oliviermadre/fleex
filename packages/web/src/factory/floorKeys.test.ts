import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FLOOR_CODES, SLOT_CODES } from './keys';

/**
 * The floor's keys and the command card's must not meet: a key of the floor is read before the card, so a command on
 * the same key could never be run (the Splitter on F, under "fit the floor").
 */
describe("the floor's keys", () => {
  const page = readFileSync(path.resolve(__dirname, 'FactoryPage.tsx'), 'utf8');
  const start = page.indexOf('const onKey = (e: KeyboardEvent) => {'), end = page.indexOf('const onKeyUp', start);
  const handler = page.slice(start, end);

  it('are none of the card\'s fifteen, and each its own', () => {
    const codes = Object.values(FLOOR_CODES);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect([c, (SLOT_CODES as readonly string[]).includes(c)]).toEqual([c, false]);
  });

  it('are read by name: no letter key is read by the floor except through FLOOR_CODES or the card', () => {
    expect(start).toBeGreaterThan(0);
    /* a bare key code written in the handler would escape the check above */
    expect(handler.match(/'Key[A-Z]'/g) ?? []).toEqual([]);
    /* a printable key read by what it types is one of these, none a letter */
    const typed = [...handler.matchAll(/e\.key === '(.)'/g)].map((m) => m[1]);
    for (const k of typed) expect([k, /[a-z]/i.test(k!)]).toEqual([k, false]);
  });
});
