/**
 * With nothing selected, the console says what the floor is doing at a glance (S4): its name and colour, five figures,
 * a week of shipments; the help, which used to take the place, is one « ? » away.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FloorSheet } from './FactoryConsole';
import type { FactorySnapshot, FactoryStats } from './types';

afterEach(cleanup);

const snapshot = { floor: { id: 'f', name: 'Delivery', layout: { version: 2, w: 0, h: 0, machines: [] }, settings: { maxRunsPerHour: 20, maxConcurrentRuns: 3 } }, tickets: [], arms: [], runsLastHour: 0, running: 2, serverTime: '' } as unknown as FactorySnapshot;
const day = (t: string, shipped: number) => ({ t, shipped, runs: 0, failed: 0, costUsd: 0, humanMs: 0, avgLeadMs: null });
const week = (shipped: number[]): FactoryStats => ({
  since: '', until: '', days: 7, machines: [], bucket: 'day',
  totals: { runs: 9, failed: 0, questions: 0, costUsd: 4.2, shipped: shipped.reduce((a, b) => a + b, 0), avgLeadMs: 2 * 3_600_000, humanMs: 0 },
  /* the server cuts 7 days into 8 UTC days: the sheet draws the last 7 */
  series: [9, ...shipped].map((n, i) => day(`2026-12-0${i + 1}T00:00:00Z`, n)),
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

  it('draws the shipments of the last 7 days in the floor\'s colour', () => {
    sheet(week([0, 1, 2, 0, 3, 1, 0]));
    const line = screen.getByRole('img', { name: /Shipped day by day/ });
    expect(line.getAttribute('aria-label')).toBe('Shipped day by day over 7 days: 0, 1, 2, 0, 3, 1, 0');
    expect(line.querySelector('path')!.getAttribute('stroke')).toBe('#3b82f6');
  });

  it('lies flat and faint over a week where nothing shipped', () => {
    sheet(week([0, 0, 0, 0, 0, 0, 0]));
    expect(figure('shipped 7d')).toBe('0');
    expect(screen.getByRole('img', { name: /Shipped day by day/ }).getAttribute('data-flat')).toBe('true');
  });

  it('says « – » for the week\'s figures until they are read, and draws no line', () => {
    sheet(null);
    for (const label of ['shipped 7d', 'lead time 7d', 'cost 7d']) expect(figure(label)).toBe('–');
    expect(figure('tickets')).toBe('5');
    expect(screen.queryByRole('img')).toBeNull();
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
