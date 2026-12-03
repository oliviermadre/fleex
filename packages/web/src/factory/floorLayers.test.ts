import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The floor's overlays share one stacking context (neither `.factory-page` nor the floor sets a z-index), so their
 * order is only the z-index each component picks for itself. The wanted order is Canvas < Talk (the chat) < Peek (the
 * small ticket / item popup) < HUD: a ticket's popup must cover the chat, never the other way round (#852).
 */
// The root's opening tag may wrap: read the marker's line and the next one.
const zOf = (file: string, marker: RegExp): number => {
  const lines = fs.readFileSync(path.resolve(__dirname, file), 'utf8').split('\n');
  const at = lines.findIndex((l) => marker.test(l));
  if (at < 0) throw new Error(`${file}: no line matches ${marker}`);
  const line = `${lines[at]} ${lines[at + 1] ?? ''}`;
  const z = /\bz-(?:\[(\d+)\]|(\d+))/.exec(line);
  if (!z) throw new Error(`${file}: no z-index class on its root: ${line.trim()}`);
  return Number(z[1] ?? z[2]);
};

const TALK = zOf('FactoryTalk.tsx', /aria-label="Talk"/);
const PEEK = zOf('FactoryPeek.tsx', /style=\{peekDock\(/);
const ITEM_PEEK = zOf('FactoryItemPeek.tsx', /style=\{peekDock\(/);
const HUD = 10; // FactoryConsole, tooltips and banners: z-10
const STACK = zOf('FactoryStack.tsx', /aria-label="Every floor of the factory"/);

describe('floor layers', () => {
  it('the small ticket popup covers the chat, and stays under the HUD', () => {
    expect(PEEK).toBeGreaterThan(TALK);
    expect(PEEK).toBeLessThan(HUD);
  });

  it('the small item popup covers the chat, and stays under the HUD', () => {
    expect(ITEM_PEEK).toBeGreaterThan(TALK);
    expect(ITEM_PEEK).toBeLessThan(HUD);
  });

  it('every floor at once covers the floor and its HUD: it is another way to look at the factory', () => {
    expect(STACK).toBeGreaterThan(HUD);
  });
});
