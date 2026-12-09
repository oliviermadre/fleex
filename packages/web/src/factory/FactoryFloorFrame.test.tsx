import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { FactoryFloorFrame, FRAME, frameShape } from './FactoryFloorFrame';
import { HUD } from './hudShape';

afterEach(cleanup);

describe('the floor\'s frame', () => {
  it('runs up the left edge, across the top and down the right edge, and stops on the console\'s side blocks', () => {
    const shape = frameShape(HUD);
    const foot = `calc(100% - ${HUD.step}px)`;
    expect(shape).toBe(`polygon(0 ${foot}, 0 0, 100% 0, 100% ${foot}, calc(100% - ${FRAME}px) ${foot}, calc(100% - ${FRAME}px) ${FRAME}px, ${FRAME}px ${FRAME}px, ${FRAME}px ${foot})`);
    /* no line at the foot: the console's own edge closes it */
    expect(shape).not.toContain('100% 100%');
  });

  it('runs down to the foot of the view when the console is put away', () => {
    expect(frameShape(null)).toContain('0 100%, 0 0, 100% 0, 100% 100%');
  });

  it('is drawn in the floor\'s colour, over the floor but leaving it to the pointer', () => {
    const { container, rerender } = render(<FactoryFloorFrame color="#3b82f6" hud={HUD} />);
    const frame = container.querySelector('[data-floor-frame]') as HTMLElement;
    expect(frame.getAttribute('data-floor-frame')).toBe('contour');
    expect(frame.style.background).toBe('rgb(59, 130, 246)');
    expect(frame.className).toContain('pointer-events-none');
    rerender(<FactoryFloorFrame color="#3b82f6" hud={null} />);
    expect(container.querySelector('[data-floor-frame]')!.getAttribute('data-floor-frame')).toBe('full');
  });
});
