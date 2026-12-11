import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { FactoryZoneRuns } from './FactoryZoneRuns';
import type { FactorySnapshot, FactoryTicket, ZoneRun, ZoneSpec } from './types';

const zone = { id: 'z1', kind: 'zone', name: 'Merger', release: 'batch', timezone: 'UTC', onRelease: { persona: 'jarvis', prompt: 'Merge them' } } as unknown as ZoneSpec;
const run = (id: string, over: Partial<ZoneRun> = {}): ZoneRun => ({
  id, status: 'done', trigger: 'manual', ticketIds: ['t956', 't973', 't977'], attempts: 1, createdAt: '2026-12-11T10:00:00.000Z', startedAt: '2026-12-11T10:00:01.000Z',
  finishedAt: '2026-12-11T10:03:00.000Z', error: null, executionId: 'e1', machineName: 'Merger', reply: '## Merged document\n\nAll eight in one.', ...over,
});
const onFloor = (n: number): FactoryTicket => ({
  ticketId: `t${n}`, machineId: 'm2', x: 0, y: 0, phase: 'zone', p: 0, fx: 0, fy: 0, outcome: '', released: false, runId: null, note: '', since: '2026-12-11T10:03:00.000Z', handedAt: '2026-12-11T10:03:00.000Z',
  info: { id: `t${n}`, displayId: n, title: `Ticket ${n}`, type: 'feature', priority: 'medium', status: 'todo', tags: [], boardId: 'b', complexity: null, favorite: false },
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); useFactoryStore.setState({ snapshot: null }); });

describe('the runs of a zone', () => {
  it('lists each lot with how it formed, its tickets and what its agent answered', async () => {
    useFactoryStore.setState({ snapshot: { tickets: [onFloor(956), onFloor(973), onFloor(977)] } as unknown as FactorySnapshot });
    vi.spyOn(factoryApi, 'zoneRuns').mockResolvedValue([
      run('l2'),
      run('l1', { trigger: 'size', status: 'failed', error: 'The run failed', reply: null, ticketIds: ['t956'], attempts: 3 }),
    ]);
    render(<FactoryZoneRuns m={zone} />);
    expect(await screen.findByText('Lot of 3 tickets')).toBeTruthy();
    expect(screen.getByText(/formed by hand/)).toBeTruthy();
    expect(screen.getAllByLabelText('Its tickets')[0]!.textContent).toBe('#956·#973·#977');
    expect(screen.getByText('All eight in one.')).toBeTruthy();
    expect(screen.getByText(/by its threshold/)).toBeTruthy();
    expect(screen.getByText('The run failed')).toBeTruthy();
    expect(factoryApi.zoneRuns).toHaveBeenCalledWith('z1');
  });

  it('names a ticket let out on its own by its number', async () => {
    useFactoryStore.setState({ snapshot: { tickets: [onFloor(7)] } as unknown as FactorySnapshot });
    vi.spyOn(factoryApi, 'zoneRuns').mockResolvedValue([run('t7', { trigger: 'release', ticketIds: ['t7'], reply: 'Checked' })]);
    render(<FactoryZoneRuns m={{ ...zone, release: 'auto' } as ZoneSpec} />);
    expect(await screen.findByText('Ticket #7')).toBeTruthy();
    expect(screen.getByText('Checked')).toBeTruthy();
  });

  it('names the tickets of a lot that left the floor as the server read them, and opens one on a click', async () => {
    vi.spyOn(factoryApi, 'zoneRuns').mockResolvedValue([run('l3', { ticketIds: ['t1', 't2'], tickets: [{ id: 't1', displayId: 12, title: 'Twelve' }, { id: 't2', displayId: 13, title: 'Thirteen' }] })]);
    const open = vi.fn();
    render(<FactoryZoneRuns m={zone} onOpenTicket={open} />);
    (await screen.findByTitle('Thirteen')).click();
    expect(open).toHaveBeenCalledWith('t2');
    expect(screen.getByLabelText('Its tickets').textContent).toBe('#12·#13');
  });

  it('says so when nothing ran yet', async () => {
    vi.spyOn(factoryApi, 'zoneRuns').mockResolvedValue([]);
    render(<FactoryZoneRuns m={zone} />);
    expect(await screen.findByText(/No run yet/)).toBeTruthy();
  });
});
