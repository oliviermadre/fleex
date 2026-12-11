import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { PRESS_CLASS, pressSlot } from './cardPress';

/* a card of fifteen places, some empty, as the console draws it */
function card(tiles: Record<number, { disabled?: boolean }>): HTMLElement {
  const root = document.createElement('div');
  for (let i = 0; i < 15; i++) {
    const t = tiles[i];
    if (!t) { root.appendChild(document.createElement('span')); continue; }
    const b = document.createElement('button');
    b.dataset.cardSlot = String(i);
    b.disabled = !!t.disabled;
    root.appendChild(b);
  }
  return root;
}
const tile = (root: HTMLElement, i: number) => root.querySelector<HTMLElement>(`[data-card-slot="${i}"]`)!;
const pressed = (root: HTMLElement) => [...root.querySelectorAll(`.${PRESS_CLASS}`)].map((el) => Number((el as HTMLElement).dataset.cardSlot));
/* the next frame, held until the test lets it come */
const frames = () => { const q: (() => void)[] = []; return { next: (f: () => void) => { q.push(f); }, flush: () => q.splice(0).forEach((f) => f()) }; };

describe('a key of the card sinks its tile, so the key is learnt by seeing it', () => {
  it('sinks the tile at the place of the key, and no other', () => {
    const root = card({ 2: {}, 6: {}, 7: {}, 14: {} }), f = frames();
    pressSlot(2, root, f.next);
    expect(pressed(root)).toEqual([2]);
  });

  it('two keys close together each sink their own tile', () => {
    const root = card({ 6: {}, 7: {} }), f = frames();
    pressSlot(6, root, f.next); pressSlot(7, root, f.next);
    expect(pressed(root)).toEqual([6, 7]);
  });

  it('a key pressed again starts the press over from its first frame (auto-repeat keeps the tile down)', () => {
    const root = card({ 2: {} }), f = frames(), el = tile(root, 2);
    const seen: string[] = [];
    const orig = el.classList.remove.bind(el.classList);
    el.classList.remove = (...c: string[]) => { seen.push('off'); orig(...c); };
    pressSlot(2, root, f.next); pressSlot(2, root, f.next);
    /* taken off then put back each time: the browser starts the animation again */
    expect(seen).toEqual(['off', 'off']);
    expect(el.classList.contains(PRESS_CLASS)).toBe(true);
  });

  it('a disabled tile does not sink: no command runs from it', () => {
    const root = card({ 2: { disabled: true } }), f = frames();
    pressSlot(2, root, f.next); f.flush();
    expect(pressed(root)).toEqual([]);
  });

  it('an empty place, or no place at all, sinks nothing and throws nothing', () => {
    const root = card({ 2: {} }), f = frames();
    expect(() => { pressSlot(5, root, f.next); pressSlot(-1, root, f.next); f.flush(); }).not.toThrow();
    expect(pressed(root)).toEqual([]);
  });

  it('a command that opens another menu: the tile then at its place sinks (B → Done), the command is not held back', () => {
    const root = card({ 14: {} }), f = frames();
    pressSlot(14, root, f.next);
    /* React draws the menu the command opened: a new tile stands at place 14 */
    const done = document.createElement('button'); done.dataset.cardSlot = '14';
    tile(root, 14).replaceWith(done);
    f.flush();
    expect(done.classList.contains(PRESS_CLASS)).toBe(true);
  });

  it('a console put away has no tiles: nothing sinks, and nothing is kept for when it comes back', () => {
    const root = document.createElement('div'), f = frames();
    pressSlot(2, root, f.next); f.flush();
    root.appendChild(card({ 2: {} }));
    expect(pressed(root)).toEqual([]);
  });
});

describe('the press as drawn (index.css)', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
  const block = (name: string) => new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '';

  it('lasts 120ms and sinks the key onto its skirt with an inner shadow and the accent on its border', () => {
    expect(css).toMatch(/\.fx-card-press \{ animation: fx-card-press 120ms ease-out; \}/);
    const press = block('fx-card-press');
    expect(press).toContain('translateY(var(--key-h, 3px))');
    expect(press).toContain('0 0 0 var(--key-edge)');
    expect(press).toContain('inset 0 2px 4px');
    expect(press).toContain('border-color: var(--theme-accent)');
  });

  it('with reduced motion, the tile keeps its size but its border still flashes', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.fx-card-press \{ animation-name: fx-card-flash; \}/);
    const flash = block('fx-card-flash');
    expect(flash).not.toContain('transform');
    expect(flash).toContain('border-color: var(--theme-accent)');
  });
});
