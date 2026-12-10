import type { DeskDefaults } from './types';

/**
 * A desk drawn as a desk (the canvas "Desk — propositions visuelles par état", piste C): a chair, a laptop whose
 * screen shows the desk's form, a mug and a plant; what waits is piled on the desk. Pure: the page keeps which tickets
 * each desk held at the last frame (`DeskMemo`), to see one being born there.
 */

/** How long a birth shows: the screen says it was created while the new ticket flies out of it towards the arm. */
export const BORN_MS = 2400;

/** What the page keeps of a desk between two frames: the tickets it held, and the last one born there. */
export interface DeskMemo { seen: ReadonlySet<string>; born: { id: string; at: number } | null }

/**
 * The desk's memo now. The first time a desk is seen, what it holds was there before: nothing is born. Afterwards a
 * ticket it did not hold at the last frame was just written there.
 */
export function deskBirth(memo: DeskMemo | undefined, ids: readonly string[], now: number): DeskMemo {
  const seen = new Set(ids);
  if (!memo) return { seen, born: null };
  const fresh = ids.find((id) => !memo.seen.has(id));
  return { seen, born: fresh ? { id: fresh, at: now } : memo.born };
}

/** The three lines of the form on its screen: what the desk sets on every ticket, a dash where it sets nothing. */
export function deskForm(d: DeskDefaults | undefined, boardName: (id: string) => string = (id) => id): { k: string; v: string; set: boolean }[] {
  const line = (k: string, v: string | undefined) => ({ k, v: v ? v : '—', set: !!v });
  return [line('BOARD', d?.boardId ? boardName(d.boardId) : undefined), line('TYPE', d?.type), line('PRIO', d?.priority)];
}
