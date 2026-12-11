import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FactoryFilterBanner, FactoryFilterEdge, FILTER_EDGE } from './FactoryFilterBanner';
import { tapeShape } from './FactoryBuildFrame';
import { HUD } from './hudShape';

describe('<FactoryFilterBanner/>', () => {
  it('says a filter is on, what it keeps and how many tickets it fades', () => {
    render(<FactoryFilterBanner summary={'"login", Fix / Build, Favourites'} faded={7} onClear={() => {}} />);
    const banner = screen.getByRole('status');
    expect(banner.textContent).toBe('FILTER·"login", Fix / Build, Favourites·7 faded·✕');
    /* the criteria may be cut on screen: the whole of them stays at hand on hover */
    expect(banner.getAttribute('title')).toBe('Filter: "login", Fix / Build, Favourites');
  });

  it('says "faded" whatever the count, nothing faded included', () => {
    const { rerender } = render(<FactoryFilterBanner summary="Fix" faded={0} onClear={() => {}} />);
    expect(screen.getByRole('status').textContent).toContain('0 faded');
    rerender(<FactoryFilterBanner summary="Fix" faded={1} onClear={() => {}} />);
    expect(screen.getByRole('status').textContent).toContain('1 faded');
  });

  it('clears the filter from its ✕', () => {
    const onClear = vi.fn();
    render(<FactoryFilterBanner summary="Fix" faded={3} onClear={onClear} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalledOnce();
  });
});

describe('<FactoryFilterEdge/>', () => {
  it('rings the view as the build tape does, thinner, and leaves the floor to the pointer', () => {
    const { container, rerender } = render(<FactoryFilterEdge hud={null} />);
    const edge = container.querySelector<HTMLElement>('[data-filter-edge]')!;
    expect(edge.getAttribute('data-filter-edge')).toBe('frame');
    expect(edge.className).toContain('pointer-events-none');
    rerender(<FactoryFilterEdge hud={HUD} />);
    const contour = container.querySelector<HTMLElement>('[data-filter-edge]')!;
    expect(contour.getAttribute('data-filter-edge')).toBe('contour');
    expect(contour.style.clipPath).toBe(tapeShape(HUD, FILTER_EDGE));
  });
});
