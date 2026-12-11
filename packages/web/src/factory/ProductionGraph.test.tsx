import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProductionGraph, axisTicks, barGeometry, bucketDate, graphSummary, lastDays } from './ProductionGraph';
import { money, span } from './format';
import type { SeriesPoint } from './types';

const point = (day: number, over: Partial<SeriesPoint> = {}): SeriesPoint => ({ t: `2026-12-0${day}T00:00:00.000Z`, shipped: 0, runs: 0, failed: 0, costUsd: 0, humanMs: 0, avgLeadMs: null, ...over });
const week = [point(1, { shipped: 2 }), point(2), point(3, { shipped: 9, costUsd: 4.12 }), point(4, { shipped: 1 }), point(5, { shipped: 3 }), point(6), point(7, { shipped: 1 })];
const count = (n: number | null) => (n === null ? '–' : String(n));
const draw = (over: Partial<Parameters<typeof ProductionGraph>[0]> = {}) => render(<ProductionGraph series={week} metric="shipped" bucket="day" days={7} since="2026-12-01T10:00:00.000Z" fmt={count} animKey="k" {...over} />);
const bar = (i: number) => document.querySelector(`[data-bar="${i}"] rect`) as SVGRectElement;

afterEach(cleanup);

describe('<ProductionGraph/>', () => {
  it('draws one bar per bucket in the tile\'s colour, an empty bucket as a 1 px line, the max of the series at the top', () => {
    draw();
    expect(document.querySelectorAll('[data-bar]')).toHaveLength(7);
    expect(bar(0).style.fill).toBe('var(--theme-success)');
    expect(bar(1).getAttribute('height')).toBe('1');                      // nothing on the 2nd: the gap shows
    expect(Number(bar(2).getAttribute('height'))).toBeGreaterThan(Number(bar(0).getAttribute('height')));
    expect(screen.getByTestId('graph-max').textContent).toBe('9');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Shipped per day, last 7 days, max 9 on 3 Dec');
  });

  it('hatches the bucket in progress, and says it is not over', () => {
    draw();
    expect(bar(6).style.fill).toMatch(/^url\(#hatch-/);
    expect(document.querySelector('[data-bar="6"]')!.getAttribute('class')).toBe('factory-bar-live');
    const svg = screen.getByRole('img');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(screen.getByRole('tooltip').textContent).toBe('Mon 7 Dec · 1 shipped · so far');
  });

  it('draws an empty bucket in progress as a plain 1 px line, since hatching would make it vanish (the start of each hour)', () => {
    draw({ series: [...week.slice(0, 6), point(7)] });
    expect(bar(6).getAttribute('height')).toBe('1');
    expect(bar(6).style.fill).toBe('var(--theme-success)');
    expect(document.querySelector('[data-bar="6"]')!.getAttribute('class')).toBe('factory-bar-live');   // still pulses: not over
  });

  it('moves the crosshair bucket by bucket with the arrow keys; Escape hides it', () => {
    draw({ metric: 'cost', fmt: (n) => money(n ?? 0) });
    const svg = screen.getByRole('img');
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(screen.getByRole('tooltip').textContent).toBe('Thu 3 Dec · $4.12');
    expect(screen.getByTestId('graph-crosshair')).toBeTruthy();
    expect(bar(2).style.fill).toBe('var(--theme-accent)');
    fireEvent.keyDown(svg, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows the bucket under the mouse', () => {
    draw();
    const svg = screen.getByRole('img');
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 96, right: 600, bottom: 96, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(svg, { clientX: 600 * (4.5 / 7) });
    expect(screen.getByRole('tooltip').textContent).toBe('Sat 5 Dec · 3 shipped');
    fireEvent.mouseLeave(svg);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a lead time where nothing shipped is a line that says so; a series all empty says nothing', () => {
    draw({ metric: 'lead', fmt: span, series: [point(1, { shipped: 1, avgLeadMs: 7_500_000 }), point(2)] });
    expect(bar(1).getAttribute('height')).toBe('1');
    const svg = screen.getByRole('img');
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(screen.getByRole('tooltip').textContent).toBe('Tue 1 Dec · Lead time 2h 05m');
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(screen.getByRole('tooltip').textContent).toBe('Wed 2 Dec · no ticket shipped · so far');
    cleanup();
    draw({ metric: 'lead', fmt: span, series: [point(1), point(2)] });
    expect(screen.getByTestId('graph-max').textContent).toBe('–');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Lead time per day, last 7 days, nothing');
  });

  it('marks the first week partial when the period starts within it', () => {
    draw({ bucket: 'week', days: 90, series: [point(1, { runs: 2 }), point(8, { runs: 1 })].map((p, i) => ({ ...p, t: i ? '2026-12-08T00:00:00.000Z' : '2026-11-30T00:00:00.000Z' })), metric: 'runs' });
    fireEvent.keyDown(screen.getByRole('img'), { key: 'ArrowRight' });
    expect(screen.getByRole('tooltip').textContent).toBe('Week of Mon 30 Nov · 2 runs · partial');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Runs per week, last 90 days, max 2 in week of 30 Nov');
  });

  it('labels 2 to 4 buckets under the axis, the first and the last among them', () => {
    expect(axisTicks(1)).toEqual([0]);
    expect(axisTicks(2)).toEqual([0, 1]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6]);
    expect(axisTicks(91)).toEqual([0, 30, 60, 90]);
    draw();
    expect(screen.getByText('1 Dec')).toBeTruthy();
    expect(screen.getByText('7 Dec')).toBeTruthy();
  });

  it('keeps 90 days distinct on a phone: each bar 1 px at least, the gap shrinking to make room (CA11)', () => {
    expect(barGeometry(600, 7)).toMatchObject({ gap: 2 });
    const phone = barGeometry(343, 91);
    expect(phone.bar).toBeGreaterThanOrEqual(1);
    expect(phone.bar * 91).toBeLessThanOrEqual(343);
    expect(barGeometry(150, 91)).toMatchObject({ gap: 0 });
    expect(barGeometry(80, 91)).toMatchObject({ gap: 0, bar: 1 });
  });

  it('writes a bucket\'s date as the server cuts it: days and weeks in UTC', () => {
    expect(bucketDate('2026-12-03T00:00:00.000Z', 'day')).toBe('Thu 3 Dec');
    expect(bucketDate('2026-11-30T00:00:00.000Z', 'week')).toBe('Week of Mon 30 Nov');
    expect(graphSummary([point(3, { costUsd: 41.2 })], 'cost', 'week', 90, (n) => money(n ?? 0))).toBe('Cost per week, last 90 days, max $41.20 in week of 3 Dec');
  });
});

describe('lastDays', () => {
  it('adds what comes before the last 7 days to the oldest of them, so the 7 add up to the whole series', () => {
    const eight = [2, 0, 1, 2, 0, 3, 1, 0].map((shipped, i) => point(i + 1, { shipped, costUsd: shipped / 10 }));
    const { series, carried } = lastDays(eight, 7);
    expect(series.map((p) => p.shipped)).toEqual([2, 1, 2, 0, 3, 1, 0]);
    expect(series[0]!.t).toBe(eight[1]!.t);                                // the bar stays the day it shows
    expect(series[0]!.costUsd).toBeCloseTo(0.2);
    expect(carried).toBe(eight[0]!.t);
  });

  it('pads a shorter series with empty days before it, one day apart', () => {
    const { series, carried } = lastDays([point(4, { shipped: 1 }), point(5)], 4);
    expect(series.map((p) => p.t.slice(0, 10))).toEqual(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(series.map((p) => p.shipped)).toEqual([0, 0, 1, 0]);
    expect(carried).toBeNull();
  });
});
