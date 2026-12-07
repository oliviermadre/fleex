import { describe, expect, it } from 'vitest';
import { Lru } from './lru';

describe('Lru', () => {
  it('keeps at most its size, letting go of the least recently used', () => {
    const gone: string[] = [], c = new Lru<string, string>(2, (v) => gone.push(v));
    c.set('a', 'A'); c.set('b', 'B'); c.get('a'); c.set('c', 'C');
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe('A');
    expect(gone).toEqual(['B']);
  });
});
