import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FactoryFloorPlate, FLOOR_NOTCH, floorNotchShape } from './FactoryFloorPlate';
import type { FloorView } from './floors';

afterEach(cleanup);

const floor = (over: Partial<FloorView> = {}): FloorView => ({
  id: 'f-5', name: 'Routines', color: '#f59e0b', position: 5, home: false,
  machines: 3, tickets: 3, items: 1, running: 2, needs: 1, n: 5, shown: true, bad: false, state: null, ...over,
} as FloorView);

const mount = (f: FloorView = floor()) => {
  render(<FactoryFloorPlate floor={f} count={6} />);
  return { tab: screen.getByRole('group', { name: /^Floor \d+ of 6/ }) };
};

describe('the floor\'s tab, hung from the top edge of the view', () => {
  it('names the floor and nothing else: what it carries is told by the counters, the needs and the rail', () => {
    const { tab } = mount();
    expect(screen.getByText('Routines').tagName).toBe('B');
    expect(tab.textContent).toBe('5Routines');
    expect(tab.textContent).not.toMatch(/ticket|item|running|need/i);
  });

  it('stamps the floor\'s place behind its name, large, in its colour, out of the way of screen readers', () => {
    const { tab } = mount(floor({ color: '#3b82f6' }));
    const stamp = tab.querySelector('[data-floor-stamp]') as HTMLElement;
    expect(stamp.textContent).toBe('5');
    expect(stamp.getAttribute('aria-hidden')).toBe('true');
    expect(stamp.className).toContain('absolute');
    expect(stamp.style.color).toBe('rgb(59, 130, 246)');
    /* the name lies over it, centred */
    expect(screen.getByText('Routines').className).toContain('relative');
    expect((tab.firstElementChild as HTMLElement).className).toContain('justify-center');
  });

  it('is part of the frame: flush with the top of the view, no rounded corner, its lower corners cut like the console\'s blocks', () => {
    const { tab } = mount();
    const hung = tab.closest('[data-floor-notch]') as HTMLElement;
    expect(hung.className).toContain('top-0');
    expect(hung.style.height).toBe(`${FLOOR_NOTCH.height}px`);
    expect(`${hung.className} ${tab.className} ${tab.innerHTML}`).not.toMatch(/rounded/);
    /* the top edge runs straight across; only the two lower corners are cut */
    const shape = floorNotchShape();
    expect(shape).toContain('polygon(0 0, 100% 0,');
    expect(shape).toContain(`calc(100% - ${FLOOR_NOTCH.cut}px) 100%`);
    expect(shape).toContain(`${FLOOR_NOTCH.cut}px 100%`);
    expect(tab.style.clipPath).toBe(shape);
  });

  it('draws its line in the floor\'s colour on its sides and foot, not along the top edge it hangs from', () => {
    const { tab } = mount(floor({ color: '#3b82f6' }));
    expect(tab.getAttribute('data-edge')).toBe('#3b82f6');
    const face = tab.firstElementChild as HTMLElement;
    expect(face.style.margin).toBe('0px 2px 2px');
    cleanup();
    /* another floor, another colour: the tab says where one is, as the console's edge does */
    const { tab: other } = mount(floor({ color: '#f59e0b' }));
    expect(other.getAttribute('data-edge')).toBe('#f59e0b');
  });

  it('lets a long name run out under the width of the tab', () => {
    const { tab } = mount(floor({ name: 'Atelier de recette des intégrations partenaires internationales' }));
    expect(screen.getByText(/Atelier de recette/).className).toContain('truncate');
    expect(tab.closest('[data-floor-notch]')!.className).toContain('max-w-[min(440px,calc(100%-620px))]');
    /* a floor's tab keeps one width from a short name to a longer one: it does not jump from floor to floor */
    expect(tab.closest('[data-floor-notch]')!.className).toContain('min-w-[min(260px,calc(100%-620px))]');
    expect(tab.className).toContain('flex-1');
  });

  it('does nothing on a click, and still tells how to move between floors', () => {
    const { tab } = mount();
    expect(tab.tagName).toBe('DIV');
    expect(screen.queryByRole('button')).toBeNull();
    expect(tab.getAttribute('aria-label')).toBe('Floor 5 of 6, Routines');
    expect(tab.getAttribute('title')).toBe('Floor 5 of 6: PgUp and PgDn go up and down, O shows them all');
    /* nothing lights up under the pointer: it is part of the frame */
    expect(tab.innerHTML).not.toMatch(/hover:/);
  });
});
