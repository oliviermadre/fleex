import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { ConsoleStrip, COUNTERS_NOTCH, counterDelta, countersNotchShape, FactoryCounters, HOLD_MS, StopChip } from './FactoryHudOverlay';
import { FactoryFinder, FiltersTab } from './FactoryFinder';
import { NO_FINDER } from './finder';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the overlays over the floor', () => {
  it('counts tickets, items, runs and what waits for you, each told on hover', () => {
    render(<FactoryCounters c={{ tickets: 60, items: 14, running: 1, maxRunning: 10, runsHour: 23, maxRunsHour: 100, waiting: 3 }} />);
    expect(screen.getByLabelText('60 tickets in the factory').textContent).toBe('60');
    expect(screen.getByLabelText(/14 items in the factory/)).toBeTruthy();
    expect(screen.getByLabelText('1 run in progress, 10 at most at once').textContent).toBe('1/10');
    expect(screen.getByLabelText('23 runs started this hour, 100 at most per hour').textContent).toBe('23/100');
    expect(screen.getByLabelText(/3 wait for you/)).toBeTruthy();
  });

  it('hangs the counters on a tab in the top right corner, lined in the floor\'s colour on its left side and foot', () => {
    const c = { tickets: 1, items: 0, running: 0, maxRunning: 10, runsHour: 9, maxRunsHour: 500, waiting: 2 };
    const { container, rerender } = render(<FactoryCounters c={c} edge="#22c55e" />);
    const notch = container.querySelector('[data-counters-notch]') as HTMLElement;
    expect(notch.className).toContain('right-0');
    expect(notch.className).toContain('top-0');
    expect(notch.style.height).toBe(`${COUNTERS_NOTCH.height + COUNTERS_NOTCH.drop}px`);
    expect(container.querySelector('[data-edge]')!.getAttribute('data-edge')).toBe('#22c55e');
    /* no line along the top and the right: the view's edges, where the floor's frame runs */
    const face = container.querySelector('[data-edge]')!.firstElementChild as HTMLElement;
    expect(face.style.margin).toBe('0px 0px 2px 2px');
    /* a factory of one floor has no colour: the console's edge */
    rerender(<FactoryCounters c={c} />);
    expect(container.querySelector('[data-edge]')!.getAttribute('data-edge')).toBe('none');
  });

  it('cuts the tab\'s lower left corner, and hangs a column lower along the right edge, its corner cut too', () => {
    const { height: H, column: C, cut: k } = COUNTERS_NOTCH, shape = countersNotchShape();
    expect(shape).toContain('polygon(0 0, 100% 0, 100% 100%,');
    expect(shape).toContain(`0 ${H - k}px)`);
    expect(shape).toContain(`${k}px ${H}px`);
    expect(shape).toContain(`calc(100% - ${C}px) ${H}px`);
    expect(shape).toContain(`calc(100% - ${C - k}px) 100%`);
  });

  it('stops the floor only when the stop is held a second; let go before, nothing happens', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const onHalt = vi.fn();
    render(<StopChip halted={false} onHalt={onHalt} />);
    const stop = screen.getByRole('button', { name: /Emergency stop: hold/ });
    fireEvent.pointerDown(stop, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(HOLD_MS / 2); });
    expect(Number.parseFloat(screen.getByTestId('stop-fill').style.width)).toBeGreaterThan(30);
    fireEvent.pointerUp(stop, { pointerId: 1 });
    expect(screen.getByTestId('stop-fill').style.width).toBe('0%');
    fireEvent.click(stop);
    expect(onHalt).not.toHaveBeenCalled();
    fireEvent.pointerDown(stop, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(HOLD_MS + 50); });
    expect(onHalt).toHaveBeenCalledWith(true);
  });

  it('stopped, it says so and restarts on a plain click; the strip also hides the console', () => {
    const onHalt = vi.fn(), onHide = vi.fn();
    render(<ConsoleStrip halted onHalt={onHalt} hidden={false} onHide={onHide} onMenu={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Stopped.*Restart/ }));
    expect(onHalt).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Hide the console' }));
    expect(onHide).toHaveBeenCalled();
  });

  it('opens the main menu from its Menu button, the last of the strip', () => {
    const onMenu = vi.fn();
    render(<ConsoleStrip halted={false} onHalt={vi.fn()} hidden={false} onHide={vi.fn()} onMenu={onMenu} />);
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(screen.getByRole('toolbar').lastElementChild).toBe(menu);
    fireEvent.click(menu);
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it('the Filters tab counts what is on and what it keeps; the popup filters by chips, Enter jumps, Escape clears then closes', () => {
    const tickets = [{ ticketId: 'a', info: { boardId: 'b1' } }, { ticketId: 'b', info: { boardId: 'b1' } }] as never[];
    render(<FiltersTab finder={{ ...NO_FINDER, q: 'retry', types: ['fix'] }} found={[tickets[0]!]} total={2} open={false} onToggle={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Filters/ }).textContent).toContain('2');
    expect(screen.getByText('1 of 2 shown')).toBeTruthy();
    cleanup();
    const onChange = vi.fn(), onJump = vi.fn(), onClose = vi.fn();
    const { rerender } = render(<FactoryFinder finder={NO_FINDER} onChange={onChange} tickets={tickets} found={null} onJump={onJump} inputRef={{ current: null }} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Fix/ }));
    expect(onChange).toHaveBeenLastCalledWith({ ...NO_FINDER, types: ['fix'] });
    const input = screen.getByLabelText('Find a ticket by title, number or tag');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onJump).toHaveBeenCalled();
    rerender(<FactoryFinder finder={{ ...NO_FINDER, q: 'x' }} onChange={onChange} tickets={tickets} found={[]} onJump={onJump} inputRef={{ current: null }} onClose={onClose} />);
    fireEvent.keyDown(screen.getByLabelText('Find a ticket by title, number or tag'), { key: 'Escape' });
    expect(onChange).toHaveBeenLastCalledWith({ ...NO_FINDER, q: '' });
    expect(onClose).not.toHaveBeenCalled();
    rerender(<FactoryFinder finder={NO_FINDER} onChange={onChange} tickets={tickets} found={null} onJump={onJump} inputRef={{ current: null }} onClose={onClose} />);
    fireEvent.keyDown(screen.getByLabelText('Find a ticket by title, number or tag'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

/*
 * The counters say what they measure and show each change as a game shows a resource gained: the figure counts to its
 * new value and a "+1" rises over it. A delta that lied (on first show, on another floor, on a max) would read as work
 * that came or went when none did, so those show nothing.
 */
describe('the floor counters, named and moving', () => {
  const base = { tickets: 7, items: 0, running: 1, maxRunning: 10, runsHour: 4, maxRunsHour: 500, waiting: 0 };
  /* motion allowed, frames driven by hand: the count-up then runs only when the test says so */
  let frames: FrameRequestCallback[] = [], clock = 0;
  const motion = (reduce: boolean) => {
    frames = []; clock = 0;
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduce') }));
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  };
  const tick = (ms: number) => act(() => { clock += ms; const run = frames; frames = []; for (const f of run) f(clock); });
  const deltas = (c: HTMLElement) => [...c.querySelectorAll('[data-counter-delta]')] as HTMLElement[];
  const tickets = () => screen.getByLabelText(/tickets? in the factory/);
  afterEach(() => { vi.restoreAllMocks(); });

  it('tells the gap of a change, up or down, and nothing when there is no previous value or no change', () => {
    expect(counterDelta(undefined, 7)).toBeNull();
    expect(counterDelta(7, 7)).toBeNull();
    expect(counterDelta(7, 8)).toEqual({ text: '+1', tone: 'up' });
    expect(counterDelta(8, 7)).toEqual({ text: '\u22121', tone: 'down' });
    expect(counterDelta(2, 5)).toEqual({ text: '+3', tone: 'up' });
    expect(counterDelta(5, 0)).toEqual({ text: '\u22125', tone: 'down' });
  });

  it('names each counter on the first line of its bubble, its detail below', () => {
    render(<FactoryCounters c={base} />);
    const names: [RegExp, string][] = [[/7 tickets in the factory/, 'Tickets in the factory'], [/0 items in the factory/, 'Items'], [/1 run in progress/, 'Runs in progress / max'], [/4 runs started this hour/, 'Runs this hour / max'], [/Nothing waits for you/, 'Waiting for you']];
    for (const [counter, name] of names) {
      fireEvent.focus(screen.getByLabelText(counter));
      const bubble = screen.getByText(name).parentElement!;
      expect(bubble.firstElementChild!.textContent).toBe(name);
      expect(bubble.lastElementChild!.textContent).toBe(screen.getByLabelText(counter).getAttribute('aria-label'));
      fireEvent.blur(screen.getByLabelText(counter));
    }
  });

  it('counts to the new value in whole figures, and a delta rises over it, replaced by the next one, gone when it ends', () => {
    motion(false);
    const { container, rerender } = render(<FactoryCounters c={base} />);
    tick(400);
    expect(tickets().textContent).toBe('7');
    expect(deltas(container)).toHaveLength(0);

    rerender(<FactoryCounters c={{ ...base, tickets: 8 }} />);
    const up = deltas(container)[0]!;
    expect(up.textContent).toBe('+1');
    expect(up.dataset.counterDelta).toBe('up');
    expect(up.style.color).toBe('var(--theme-success)');
    expect(up.getAttribute('aria-hidden')).toBe('true');
    tick(0); tick(200);
    expect(tickets().textContent).toMatch(/^[78]\+1$/);

    rerender(<FactoryCounters c={{ ...base, tickets: 10 }} />);
    expect(deltas(container).map((d) => d.textContent)).toEqual(['+2']);
    expect(deltas(container)[0]!).not.toBe(up);
    tick(0); tick(400);
    expect(tickets().textContent).toBe('10+2');
    fireEvent.animationEnd(deltas(container)[0]!);
    expect(deltas(container)).toHaveLength(0);
    expect(tickets().textContent).toBe('10');

    rerender(<FactoryCounters c={{ ...base, tickets: 9 }} />);
    expect(deltas(container)[0]!.textContent).toBe('\u22121');
    expect(deltas(container)[0]!.style.color).toBe('var(--theme-text-muted)');
  });

  it('shows no delta when only a max changes; the max shows at once', () => {
    motion(false);
    const { container, rerender } = render(<FactoryCounters c={base} />);
    tick(400);
    rerender(<FactoryCounters c={{ ...base, maxRunsHour: 600 }} />);
    expect(deltas(container)).toHaveLength(0);
    expect(screen.getByLabelText(/4 runs started this hour/).textContent).toBe('4/600');
  });

  it('shows no delta on another floor: remounted by its key, it starts as on first show', () => {
    motion(false);
    const { container, rerender } = render(<FactoryCounters key="atelier" c={base} />);
    tick(400);
    rerender(<FactoryCounters key="delivery" c={{ ...base, tickets: 3 }} />);
    expect(deltas(container)).toHaveLength(0);
  });

  it('for who asked for less motion, the figure changes at once and no delta shows', () => {
    motion(true);
    const { container, rerender } = render(<FactoryCounters c={base} />);
    rerender(<FactoryCounters c={{ ...base, tickets: 8 }} />);
    expect(tickets().textContent).toBe('8');
    expect(deltas(container)).toHaveLength(0);
  });
});
