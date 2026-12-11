/**
 * With nothing selected, the console says what the floor is doing at a glance (S4): its name and colour, five figures,
 * a week of shipments in 7 bars; the help, which used to take the place, is one « ? » away.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FloorSheet, wireRow } from './FactoryConsole';
import { money } from './format';
import type { FactorySnapshot, FactoryStats } from './types';

afterEach(cleanup);

const snapshot = { floor: { id: 'f', name: 'Delivery', layout: { version: 2, w: 0, h: 0, machines: [] }, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } }, tickets: [], arms: [], runsLastHour: 0, running: 2, serverTime: '' } as unknown as FactorySnapshot;
const day = (d: number, shipped: number, costUsd = 0) => ({ t: `2026-12-${String(d).padStart(2, '0')}T00:00:00.000Z`, shipped, runs: 0, failed: 0, costUsd, humanMs: 0, avgLeadMs: null });
/* as the server reads 7 days up to Thu 10 Dec: 8 UTC days, the first partial; the week's total counts all 8 */
const week = (shipped: number[], cost: number[] = []): FactoryStats => ({
  since: '2026-12-03T15:00:00.000Z', until: '2026-12-10T15:00:00.000Z', days: 7, machines: [], bucket: 'day',
  totals: { runs: 9, failed: 0, questions: 0, costUsd: 4.2, shipped: shipped.reduce((a, b) => a + b, 0), avgLeadMs: 2 * 3_600_000, humanMs: 0 },
  series: shipped.map((n, i) => day(11 - shipped.length + i, n, cost[i])),
});
const HINT = 'Click a machine to see it. Drag the floor to move around. B builds.';
const sheet = (w: FactoryStats | null, floor: { name: string; color: string } | null = { name: 'Delivery', color: '#3b82f6' }) =>
  render(<FloorSheet floor={floor} title="Factory" hint={HINT} tickets={5} snapshot={snapshot} week={w} />);
const figure = (label: string) => screen.getByText(label).previousElementSibling?.textContent;

describe('the floor sheet', () => {
  it('names the floor with its colour and gives its five figures, the help no longer spelled out', () => {
    sheet(week([0, 1, 2, 0, 3, 1, 0]));
    expect(screen.getByText('Delivery')).toBeTruthy();
    expect(figure('tickets')).toBe('5');
    expect(figure('running')).toBe('2/3');
    expect(figure('shipped 7d')).toBe('7');
    expect(figure('lead time 7d')).toBe('2h 00m');
    expect(figure('cost 7d')).toMatch(/4\.20/);
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('draws the 7 days in 7 bars of the floor\'s colour that add up to « shipped 7d », the partial 8th day in the oldest', () => {
    sheet(week([2, 0, 1, 2, 0, 3, 1, 0]));
    expect(figure('shipped 7d')).toBe('9');
    expect(document.querySelectorAll('[data-bar]')).toHaveLength(7);
    const svg = screen.getByRole('img', { name: 'Shipped per day, last 7 days, max 3 on 8 Dec' });
    const seen: string[] = [];
    for (let i = 0; i < 7; i++) { fireEvent.keyDown(svg, { key: 'ArrowRight' }); seen.push(screen.getByRole('tooltip').textContent!); }
    const counts = seen.map((s) => Number(/· (\d+) shipped/.exec(s)![1]));
    expect(counts).toEqual([2, 1, 2, 0, 3, 1, 0]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(Number(figure('shipped 7d')));   // the QA's check: bars = figure
    expect(seen[0]).toBe(`Fri 4 Dec · 2 shipped · ${money(0)} · incl. end of Thu 3 Dec`);
    expect((document.querySelector('[data-bar="4"] rect') as SVGRectElement).style.fill).toBe('#3b82f6');
  });

  it('writes the initial of each day under its bar, today\'s in bold, and gives each day its shipments and its cost', () => {
    sheet(week([0, 0, 1, 2, 0, 3, 1, 3], [0, 0, 0, 0, 0, 0, 0, 1.2]));
    const letters = [...screen.getByTestId('graph-days').children];
    expect(letters.map((l) => l.textContent).join(' ')).toBe('F S S M T W T');
    expect(letters.map((l) => l.className.includes('font-semibold'))).toEqual([false, false, false, false, false, false, true]);
    const svg = screen.getByRole('img');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(screen.getByRole('tooltip').textContent).toBe('Thu 10 Dec · 3 shipped · $1.20 · so far');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(screen.getByRole('tooltip').textContent).toBe(`Wed 9 Dec · 1 shipped · ${money(0)}`);
  });

  it('draws 7 flat grey bars over a week where nothing shipped, hovering still saying so', () => {
    sheet(week([0, 0, 0, 0, 0, 0, 0, 0]));
    expect(figure('shipped 7d')).toBe('0');
    const bars = [...document.querySelectorAll<SVGRectElement>('[data-bar] rect')];
    expect(bars).toHaveLength(7);
    for (const b of bars) {
      expect(b.getAttribute('height')).toBe('2');
      expect(b.style.fill).toBe('var(--theme-border-input)');
      expect(b.getAttribute('class')).toBeNull();                            // no rise
    }
    expect(document.querySelector('.factory-bar-live')).toBeNull();        // today does not pulse
    fireEvent.keyDown(screen.getByRole('img'), { key: 'ArrowLeft' });
    expect(screen.getByRole('tooltip').textContent).toBe(`Thu 10 Dec · 0 shipped · ${money(0)} · so far`);
  });

  it('pads a shorter series with empty days on the left, still 7 bars', () => {
    sheet(week([1, 2, 0, 1, 1]));
    expect(document.querySelectorAll('[data-bar]')).toHaveLength(7);
    expect(document.querySelectorAll('[data-empty]')).toHaveLength(3);
    expect(document.querySelector('[data-bar="0"]')!.hasAttribute('data-empty')).toBe(true);
    expect(document.querySelector('[data-bar="1"]')!.hasAttribute('data-empty')).toBe(true);
  });

  it('says « – » for the week\'s figures until they are read, and draws no bars (they would say nothing shipped)', () => {
    sheet(null);
    for (const label of ['shipped 7d', 'lead time 7d', 'cost 7d']) expect(figure(label)).toBe('–');
    expect(figure('tickets')).toBe('5');
    expect(screen.queryByRole('img')).toBeNull();
    cleanup();
    sheet({ ...week([1, 2]), series: undefined });                         // an older server
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('raises the bars when the floor changes, not when its stats are read again', () => {
    const { rerender } = sheet(week([0, 1, 2, 0, 3, 1, 0, 1]));
    const first = document.querySelector('[data-bar="3"] rect');
    rerender(<FloorSheet floor={{ name: 'Delivery', color: '#3b82f6' }} title="Factory" hint={HINT} tickets={5} snapshot={snapshot} week={week([0, 1, 2, 0, 3, 1, 0, 2])} />);
    expect(document.querySelector('[data-bar="3"] rect')).toBe(first);
    const other = { ...snapshot, floor: { ...snapshot.floor, id: 'g' } } as FactorySnapshot;
    rerender(<FloorSheet floor={{ name: 'Atelier', color: '#3b82f6' }} title="Factory" hint={HINT} tickets={5} snapshot={other} week={week([0, 1, 2, 0, 3, 1, 0, 2])} />);
    expect(document.querySelector('[data-bar="3"] rect')).not.toBe(first);
  });

  it('gives the whole help behind its « ? », on hover and on keyboard focus', () => {
    sheet(null);
    const help = screen.getByRole('button', { name: 'Floor help' });
    fireEvent.mouseEnter(help);
    expect(screen.getByRole('tooltip').textContent).toBe(HINT);
    fireEvent.mouseLeave(help);
    act(() => help.focus());
    expect(screen.getByRole('tooltip').textContent).toBe(HINT);
  });

  it('keeps the title it had for a factory of one floor, with no colour to show', () => {
    const { container } = sheet(null, null);
    expect(screen.getByText('Factory')).toBeTruthy();
    expect(container.querySelector('.rounded-full[aria-hidden]')).toBeNull();
  });
});

/*
 * Under the sheet the waiting tickets keep to one row: two rows (58 px) left the week's bars 8 px in the 190 px of
 * the console (QA, 25 tickets waiting). What the row has no room for is counted, never dropped without a word.
 */
describe('the wire under the floor sheet', () => {
  it('draws every ticket that fits on its row', () => {
    expect(wireRow(5, 520)).toEqual({ shown: 5, more: 0 });
    expect(wireRow(18, 520)).toEqual({ shown: 18, more: 0 });   /* (520 + 3) / 29 = 18 squares */
  });
  it('gives the last square to a +N when the row is full, so the count adds up to the tickets waiting', () => {
    expect(wireRow(25, 520)).toEqual({ shown: 17, more: 8 });
    expect(wireRow(19, 520)).toEqual({ shown: 17, more: 2 });
  });
  it('still counts on a row too narrow for one square, and counts on 40 squares until the row is measured', () => {
    expect(wireRow(3, 10)).toEqual({ shown: 0, more: 3 });
    expect(wireRow(50, null)).toEqual({ shown: 39, more: 11 });
  });
});
