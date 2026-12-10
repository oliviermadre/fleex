import { describe, it, expect } from 'vitest';
import { deskBirth, deskForm } from './deskDock';

describe('a desk drawn as a desk', () => {
  it('sees nothing born the first time it is drawn: what it holds was there before', () => {
    expect(deskBirth(undefined, ['a', 'b'], 1000)).toMatchObject({ born: null });
  });

  it('sees a ticket born when one it did not hold at the last frame is there', () => {
    const first = deskBirth(undefined, ['a'], 1000);
    expect(deskBirth(first, ['a', 'b'], 2000).born).toEqual({ id: 'b', at: 2000 });
  });

  it('keeps the last birth once the ticket has been taken, and starts no other', () => {
    const born = deskBirth(deskBirth(undefined, [], 0), ['b'], 2000);
    expect(deskBirth(born, [], 2100).born).toEqual({ id: 'b', at: 2000 });
  });

  it('writes on its form what the desk sets, a dash where it sets nothing', () => {
    expect(deskForm({ boardId: 'b1', type: 'bug' }, () => 'Fleex')).toEqual([
      { k: 'BOARD', v: 'Fleex', set: true }, { k: 'TYPE', v: 'bug', set: true }, { k: 'PRIO', v: '—', set: false },
    ]);
    expect(deskForm(undefined).every((l) => !l.set)).toBe(true);
  });
});
