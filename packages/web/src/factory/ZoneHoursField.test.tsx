/**
 * The opening hours of a zone: a week of hours painted green (tickets may leave) or red (they stay), by dragging over
 * the grid, or from a preset.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ZoneHoursField } from './ZoneHoursField';
import { slotClosedDays, ZoneSlotsField } from './ZoneSlotsField';

afterEach(cleanup);
const cell = (label: string) => screen.getByRole('button', { name: label });

describe('ZoneHoursField', () => {
  it('paints red from Monday 09 to Monday 11 in one drag, and says so once', () => {
    const onChange = vi.fn();
    render(<ZoneHoursField timezone="Europe/Paris" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Paint red' }));
    fireEvent.pointerDown(cell('mon 09:00'));
    fireEvent.pointerEnter(cell('mon 10:00'));
    fireEvent.pointerEnter(cell('mon 11:00'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(cell('mon 11:00'));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]![0] as { hours?: string[]; timezone?: string };
    expect(next.hours?.[0]).toBe('1'.repeat(9) + '000' + '1'.repeat(12));
    expect(next.hours?.slice(1)).toEqual(Array.from({ length: 6 }, () => '1'.repeat(24)));
    expect(next.timezone).toBe('Europe/Paris');
  });

  it('a drag that starts on a red hour paints green, unless a paint is chosen', () => {
    const red = ['0'.repeat(24), ...Array.from({ length: 6 }, () => '1'.repeat(24))];
    const onChange = vi.fn();
    render(<ZoneHoursField hours={red} timezone="UTC" onChange={onChange} />);
    fireEvent.pointerDown(cell('mon 00:00'));
    fireEvent.pointerEnter(cell('mon 01:00'));
    fireEvent.pointerUp(cell('mon 01:00'));
    expect((onChange.mock.calls[0]![0] as { hours: string[] }).hours[0]).toBe('11' + '0'.repeat(22));
  });

  it('a second pointer down during a stroke does not start another one', () => {
    const onChange = vi.fn();
    render(<ZoneHoursField timezone="UTC" onChange={onChange} />);
    fireEvent.pointerDown(cell('mon 09:00'));
    fireEvent.pointerEnter(cell('mon 10:00'));
    fireEvent.pointerDown(cell('tue 09:00'));
    fireEvent.pointerUp(cell('tue 09:00'));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]![0] as { hours: string[] };
    expect(next.hours[0]).toBe('1'.repeat(9) + '00' + '1'.repeat(13));
    expect(next.hours[1]).toBe('1'.repeat(24));
  });

  it('Always open leaves no hours; the other presets set the week', () => {
    const onChange = vi.fn();
    render(<ZoneHoursField hours={['0'.repeat(24), ...Array.from({ length: 6 }, () => '1'.repeat(24))]} timezone="UTC" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Always open' }));
    expect(onChange.mock.calls[0]![0].hours).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Office hours mon–fri 9–18' }));
    const office = '0'.repeat(9) + '1'.repeat(9) + '0'.repeat(6);
    expect(onChange.mock.calls[1]![0].hours).toEqual([office, office, office, office, office, '0'.repeat(24), '0'.repeat(24)]);
    fireEvent.click(screen.getByRole('button', { name: 'Closed at night' }));
    const night = '0'.repeat(6) + '1'.repeat(16) + '00';
    expect(onChange.mock.calls[2]![0].hours).toEqual(Array.from({ length: 7 }, () => night));
  });

  it('a week painted all green is always open', () => {
    const onChange = vi.fn();
    render(<ZoneHoursField hours={['0' + '1'.repeat(23), ...Array.from({ length: 6 }, () => '1'.repeat(24))]} timezone="UTC" onChange={onChange} />);
    fireEvent.pointerDown(cell('mon 00:00'));
    fireEvent.pointerUp(cell('mon 00:00'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]![0].hours).toBeUndefined();
  });
});

describe('ZoneSlotsField', () => {
  it('adds a slot of each kind, sets its days, and removes one', () => {
    const onChange = vi.fn();
    const { rerender } = render(<ZoneSlotsField batch={{ size: 5 }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /at a time, on days/i }));
    expect(onChange).toHaveBeenLastCalledWith({ size: 5, slots: [{ kind: 'at', time: '18:00' }] });
    rerender(<ZoneSlotsField batch={{ size: 5, slots: [{ kind: 'at', time: '18:00' }] }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sun' }));
    expect(onChange).toHaveBeenLastCalledWith({ size: 5, slots: [{ kind: 'at', time: '18:00', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] }] });
    fireEvent.click(screen.getByRole('button', { name: /every n hours/i }));
    expect(onChange).toHaveBeenLastCalledWith({ size: 5, slots: [{ kind: 'at', time: '18:00' }, { kind: 'every', hours: 2 }] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove this slot' }));
    expect(onChange).toHaveBeenLastCalledWith({ size: 5 });
  });

  it('a time is saved when its field is left, not at each key', () => {
    const onChange = vi.fn();
    render(<ZoneSlotsField batch={{ slots: [{ kind: 'at', time: '18:00' }] }} onChange={onChange} />);
    const input = screen.getByLabelText('Time');
    fireEvent.change(input, { target: { value: '19:00' } });
    fireEvent.change(input, { target: { value: '19:30' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({ slots: [{ kind: 'at', time: '19:30' }] });
  });

  it('a cron being typed stays on its own slot when a slot above it is removed', () => {
    const onChange = vi.fn();
    const both = { slots: [{ kind: 'every', hours: 2 }, { kind: 'cron', cron: '0 9 * * 1' }] } as const;
    const { rerender } = render(<ZoneSlotsField batch={{ slots: [...both.slots] }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText(/Cron/), { target: { value: '0 10 * * 2' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove this slot' })[0]!);
    rerender(<ZoneSlotsField batch={{ slots: [both.slots[1]] }} onChange={onChange} />);
    expect((screen.getByLabelText(/Cron/) as HTMLInputElement).value).toBe('0 10 * * 2');
  });

  /* open 09:00–18:00 on weekdays, closed at the weekend */
  const office = [...Array(5).fill('0'.repeat(9) + '1'.repeat(9) + '0'.repeat(6)), '0'.repeat(24), '0'.repeat(24)];
  it('finds the days an `at` slot falls in red hours', () => {
    expect(slotClosedDays({ kind: 'at', time: '19:00' }, office)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    expect(slotClosedDays({ kind: 'at', time: '10:30' }, office)).toEqual(['sat', 'sun']);
    expect(slotClosedDays({ kind: 'at', time: '10:30', days: ['mon', 'sat'] }, office)).toEqual(['sat']);
    expect(slotClosedDays({ kind: 'at', time: '17:59', days: ['mon', 'tue'] }, office)).toEqual([]);
    expect(slotClosedDays({ kind: 'at', time: '19:00' }, undefined)).toEqual([]);
    expect(slotClosedDays({ kind: 'every', hours: 2 }, office)).toEqual([]);
  });

  it('says under a slot when it falls in closed hours, and on which days', () => {
    render(<ZoneSlotsField batch={{ slots: [{ kind: 'at', time: '08:00', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }, { kind: 'at', time: '12:00' }, { kind: 'at', time: '12:00', days: ['tue'] }] }} hours={office} onChange={vi.fn()} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]!.textContent).toContain('Falls in closed hours on Mon–Fri: skipped then');
    expect(rows[1]!.textContent).toContain('Falls in closed hours on Sat, Sun: skipped then');
    expect(rows[2]!.textContent).not.toContain('closed hours');
    cleanup();
    render(<ZoneSlotsField batch={{ slots: [{ kind: 'at', time: '20:00' }] }} hours={office} onChange={vi.fn()} />);
    expect(screen.getByRole('listitem').textContent).toContain('Falls in closed hours every day: it never forms a lot.');
  });

  it('an empty threshold means none', () => {
    const onChange = vi.fn();
    render(<ZoneSlotsField batch={{ size: 5, slots: [{ kind: 'every', hours: 2 }] }} onChange={onChange} />);
    const input = screen.getByLabelText(/From this many tickets/);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith({ slots: [{ kind: 'every', hours: 2 }] });
  });
});
