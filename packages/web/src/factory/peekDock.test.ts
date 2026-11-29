import { describe, expect, it } from 'vitest';
import { HUD } from './hudShape';
import { peekDock, STRIP_H } from './peekDock';

describe('peekDock', () => {
  it('lines the card up on the avatar / command card divide, clear of the right edge, so it is a floating card and not a sidebar', () => {
    const s = peekDock(false);
    // left edge = right + width = HUD.right: on the vertical line between the avatar and the command card
    expect(s.right).toBe(12);
    expect(s.width).toBe(`min(${HUD.right - 12}px, calc(100% - 16px))`);
    expect(HUD.right - 12).toBe(380);   // as wide as the card was before it was docked
  });

  it('starts under the counters, so they stay visible and clickable', () => {
    expect(peekDock(false).top).toBe(44);
    expect(peekDock(true).top).toBe(44);
  });

  it('stops 8 px over the strip of floor controls sitting on the command card, never over the console', () => {
    expect(peekDock(false).bottom).toBe(HUD.step + STRIP_H + 8);
  });

  it('runs down to 8 px over the strip at the foot of the floor once the console is put away (U), its left edge unmoved', () => {
    expect(peekDock(true).bottom).toBe(STRIP_H + 8);
    expect(peekDock(true).width).toBe(peekDock(false).width);
    expect(peekDock(true).right).toBe(peekDock(false).right);
  });

  it('scrolls as a whole on a low window instead of spilling its reply area over the strip and the console (#848 QA)', () => {
    expect(peekDock(false).overflowY).toBe('auto');
    expect(peekDock(true).overflowY).toBe('auto');
  });
});
