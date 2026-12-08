import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FactoryFloorPlate, FLOOR_NOTCH, floorNotchShape } from './FactoryFloorPlate';
import type { FloorView } from './floors';

afterEach(cleanup);

const floor = (over: Partial<FloorView> = {}): FloorView => ({
  id: 'f-5', name: 'Routines', color: '#f59e0b', position: 5, home: false,
  machines: 3, tickets: 3, items: 1, running: 2, needs: 1, n: 5, shown: true, bad: false, state: null, ...over,
} as FloorView);

const mount = (f: FloorView = floor(), onOpen = vi.fn()) => {
  render(<FactoryFloorPlate floor={f} count={6} onOpen={onOpen} />);
  return { tab: screen.getByRole('button', { name: /open the Floor menu/ }), onOpen };
};

describe('the floor\'s tab, hung from the top edge of the view', () => {
  it('names the floor and nothing else: what it carries is told by the counters, the needs and the rail', () => {
    const { tab } = mount();
    expect(tab.textContent).toBe('5Routines');
    expect(tab.textContent).not.toMatch(/ticket|item|running|need/i);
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

  it('keeps the place of the floor whole, and lets only a long name run out', () => {
    const { tab } = mount(floor({ name: 'Atelier de recette des intégrations partenaires internationales' }));
    expect(screen.getByText('5').className).toContain('flex-none');
    expect(screen.getByText(/Atelier de recette/).className).toContain('truncate');
    expect(tab.closest('[data-floor-notch]')!.className).toContain('max-w-[min(440px,calc(100%-620px))]');
  });

  it('opens the Floor menu on a click, and still tells how to move between floors', () => {
    const { tab, onOpen } = mount();
    expect(tab.getAttribute('aria-label')).toBe('Floor 5, Routines: open the Floor menu');
    expect(tab.getAttribute('title')).toBe('Floor 5 of 6: PgUp and PgDn go up and down, O shows them all. Click for the Floor menu · 0 runs in the last hour');
    fireEvent.click(tab);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('beats under the name with the floor\'s runs of the last hour, in its colour, and says how many in its title', () => {
    const pulse = [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0];
    render(<FactoryFloorPlate floor={floor({ color: '#3b82f6' })} count={6} onOpen={vi.fn()} pulse={pulse} />);
    const line = screen.getByRole('img', { name: '2 runs in the last hour' });
    expect(line.getAttribute('data-flat')).toBeNull();
    expect(line.querySelector('path')!.getAttribute('stroke')).toBe('#3b82f6');
    expect(screen.getByRole('button', { name: /open the Floor menu/ }).getAttribute('title')).toMatch(/· 2 runs in the last hour$/);
  });

  it('lies flat and faint when nothing ran over the hour, or when the server does not say', () => {
    render(<FactoryFloorPlate floor={floor()} count={6} onOpen={vi.fn()} pulse={new Array(12).fill(0)} />);
    expect(screen.getByRole('img', { name: '0 runs in the last hour' }).getAttribute('data-flat')).toBe('true');
    cleanup();
    mount();
    expect(screen.getByRole('img', { name: '0 runs in the last hour' }).getAttribute('data-flat')).toBe('true');
  });
});
