import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { FactoryEdgeArrows, type EdgeArrowsHandle, type ShownArrow } from './FactoryEdgeArrows';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const one: ShownArrow = { key: 'm:a', ids: ['m:a'], x: 1574, y: 450, angle: 0, label: 'Go to Code review' };
const three: ShownArrow = { key: 'm:b|m:c|m:d', ids: ['m:b', 'm:c', 'm:d'], x: 26, y: 300, angle: Math.PI, label: 'Go to 3 selected: B, C, D' };
const mount = () => {
  const ref = createRef<EdgeArrowsHandle>(), onGo = vi.fn();
  render(<FactoryEdgeArrows ref={ref} onGo={onGo} />);
  return { ref, onGo };
};

describe('the arrows at the edge of the floor', () => {
  it('shows nothing until there are arrows', () => {
    mount();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('puts each disc where it was placed, names what it points at, and counts a group', () => {
    const { ref } = mount();
    act(() => ref.current!.show([one, three]));
    const single = screen.getByRole('button', { name: 'Go to Code review' });
    expect(single.style.left).toBe(`${1574 - 14}px`);
    expect(single.textContent).toBe('');                                     // alone: no count
    const group = screen.getByRole('button', { name: 'Go to 3 selected: B, C, D' });
    expect(group.textContent).toBe('3');
  });

  it('flies to what an arrow points at on a click', () => {
    const { ref, onGo } = mount();
    act(() => ref.current!.show([three]));
    fireEvent.click(screen.getByRole('button', { name: /3 selected/ }));
    expect(onGo).toHaveBeenCalledWith(['m:b', 'm:c', 'm:d']);
  });

  it('looks the same whatever the state of what it points at: one neutral style', () => {
    const { ref } = mount();
    act(() => ref.current!.show([one, { ...one, key: 'm:z', ids: ['m:z'], y: 200, label: 'Go to Failed station' }]));
    const [a, b] = screen.getAllByRole('button');
    expect(a!.className).toBe(b!.className);
    expect(a!.className).toContain('--theme-bg-surface');
  });

  it('fades an arrow out when it goes, and takes no click meanwhile', () => {
    vi.useFakeTimers();
    const { ref, onGo } = mount();
    act(() => ref.current!.show([one]));
    act(() => ref.current!.show([]));
    const going = document.querySelector('[data-leaving]') as HTMLElement;
    expect(going).not.toBeNull();
    fireEvent.click(going);
    expect(onGo).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(200); });
    expect(document.querySelector('[data-edge-arrow]')).toBeNull();
  });

  it('lets an arrow go at once for whoever asked for less motion', () => {
    const was = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      const { ref } = mount();
      act(() => ref.current!.show([one]));
      act(() => ref.current!.show([]));
      expect(document.querySelector('[data-edge-arrow]')).toBeNull();
    } finally { window.matchMedia = was; }
  });
});
