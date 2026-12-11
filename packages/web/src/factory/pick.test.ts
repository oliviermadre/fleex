import { describe, it, expect } from 'vitest';
import { addTo, areaGrip, outOfBuild, sameSelection } from './pick';
import { groupOf, marqueeTally, ticketsIn } from './pick';
import { openOf } from './pick';
import type { FactoryLayout, FactoryTicket, MachineSpec, TicketPhase } from './types';

const station: MachineSpec = { id: 'dev', kind: 'station', x: 0, y: 0, w: 5, h: 4, name: 'Dev', exec: 'agent', outcomes: ['ok'], cap: 2 };
const gate: MachineSpec = { id: 'qa', kind: 'station', x: 8, y: 0, w: 5, h: 4, name: 'QA', exec: 'human_gate', outcomes: ['approve'], cap: 8 };
const zone: MachineSpec = { id: 'z', kind: 'zone', x: 0, y: 6, w: 2, h: 2, name: 'Zone', release: 'manual' };
const t = (id: string, machineId: string, phase: TicketPhase, over: Partial<FactoryTicket> = {}): FactoryTicket =>
  ({ ticketId: id, machineId, info: { id, displayId: 1, title: id, type: 'build', priority: 'medium', status: 'todo', tags: [], boardId: 'b', complexity: null, favorite: false, blocked: false }, x: 0, y: 0, phase, p: 0, fx: 1, fy: 0, outcome: '', released: false, since: '', runId: null, note: '', handedAt: '', ...over });

describe('a frame dragged over the floor', () => {
  const places: [string, { x: number; y: number }][] = [['a', { x: 1, y: 1 }], ['b', { x: 4.5, y: 2 }], ['c', { x: 9, y: 9 }], ['d', { x: 4.5, y: 6 }]];

  it('takes the tickets inside it, whichever way it was dragged', () => {
    expect(ticketsIn(places, { x0: 0, y0: 0, x1: 5, y1: 3 })).toEqual(['a', 'b']);
    expect(ticketsIn(places, { x0: 5, y0: 3, x1: 0, y1: 0 })).toEqual(['a', 'b']);
    expect(ticketsIn(places, { x0: 4, y0: 7, x1: 5, y1: 1 })).toEqual(['b', 'd']);
  });

  it('takes none when none is in it, and one on its edge', () => {
    expect(ticketsIn(places, { x0: 6, y0: 0, x1: 8, y1: 5 })).toEqual([]);
    expect(ticketsIn(places, { x0: 1, y0: 1, x1: 1, y1: 1 })).toEqual(['a']);
  });
});

describe('the tally a frame shows by the pointer', () => {
  const places: [string, { x: number; y: number }][] = [['a', { x: 1, y: 1 }], ['b', { x: 4.5, y: 2 }], ['c', { x: 9, y: 9 }]];
  const layout = { machines: [station, gate, zone] } as unknown as FactoryLayout;

  it('says nothing is taken when the frame is empty', () => {
    expect(marqueeTally({ x0: 20, y0: 20, x1: 30, y1: 30 }, { places, layout })).toEqual({ tickets: [], machines: [], label: 'Nothing' });
  });

  it('counts the tickets alone, one or several', () => {
    expect(marqueeTally({ x0: 0, y0: 0, x1: 5, y1: 3 }, { places }).label).toBe('2 tickets');
    expect(marqueeTally({ x0: 0, y0: 0, x1: 2, y1: 2 }, { places }).label).toBe('1 ticket');
  });

  it('counts tickets and machines together, and takes what release takes', () => {
    const t = marqueeTally({ x0: 0, y0: 0, x1: 10, y1: 3 }, { places, layout });
    expect(t).toEqual({ tickets: ['a', 'b'], machines: ['dev', 'qa'], label: '2 tickets · 2 machines' });
    expect(marqueeTally({ x0: 0, y0: 5, x1: 1, y1: 7 }, { layout }).label).toBe('1 machine');
  });
});

describe('a saved selection recalled', () => {
  it('is the current selection only when it holds the same things: its key then goes there instead of selecting', () => {
    expect(sameSelection({ ticket: 'a' }, { ticket: 'a' })).toBe(true);
    expect(sameSelection({ tickets: ['a', 'b'] }, { tickets: ['a', 'b'] })).toBe(true);
    expect(sameSelection({ tickets: ['a', 'b'] }, { tickets: ['a'] })).toBe(false);
    expect(sameSelection({ ticket: 'a' }, { machine: 'a' })).toBe(false);
    expect(sameSelection({ machine: 'm' }, null)).toBe(false);
  });
});

describe('picking with Shift held', () => {
  it('replaces the selection without Shift', () => {
    expect(addTo(['a', 'b'], ['c'], false)).toEqual(['c']);
    expect(addTo(['a', 'b'], [], false)).toEqual([]);
  });

  it('adds what was not there, in the order picked, and never twice', () => {
    expect(addTo(['a'], ['b'], true, true)).toEqual(['a', 'b']);
    expect(addTo(['a', 'b'], ['b', 'c', 'd'], true)).toEqual(['a', 'b', 'c', 'd']);
    expect(addTo([], ['a'], true, true)).toEqual(['a']);
  });

  it('takes out the one thing clicked that was already there; a frame only adds', () => {
    expect(addTo(['a', 'b', 'c'], ['b'], true, true)).toEqual(['a', 'c']);
    expect(addTo(['a', 'b', 'c'], ['b'], true)).toEqual(['a', 'b', 'c']);
    expect(addTo(['a'], ['a'], true, true)).toEqual([]);
  });

  it('keeps the selection when Shift is held and nothing was picked', () => {
    expect(addTo(['a', 'b'], [], true)).toEqual(['a', 'b']);
  });
});

describe('what a group of tickets can do together', () => {
  it('counts what each command would act on', () => {
    const g = groupOf([
      t('a', 'z', 'zone'), t('b', 'z', 'zone', { released: true }),
      t('c', 'dev', 'failed'), t('d', 'dev', 'aside'), t('e', 'dev', 'question'),
      t('f', 'dev', 'running'), t('g', 'dev', 'out'), t('h', 'qa', 'review'),
      { ...t('i', 'qa', 'review'), item: { source: 'gmail' } } as never,
    ], [station, gate, zone]);
    /* the item counted apart: Delete archives it */
    expect(g).toEqual({ count: 9, release: 1, retry: 2, aside: 2, starred: false, items: 1 });
  });

  it('removes the star only when every ticket has one', () => {
    const fav = (id: string, favorite: boolean) => { const x = t(id, 'z', 'zone'); return { ...x, info: { ...x.info!, favorite } }; };
    expect(groupOf([fav('a', true), fav('b', true)], [zone]).starred).toBe(true);
    expect(groupOf([fav('a', true), fav('b', false)], [zone]).starred).toBe(false);
    expect(groupOf([], [zone])).toEqual({ count: 0, release: 0, retry: 0, aside: 0, starred: false, items: 0 });
  });
});

/* #851: in build mode an area's name answers Shift like any machine on the floor, and lifts the whole group it is part of. */
describe('a press on an area\'s name', () => {
  it('with Shift adds the area to the selection or takes it out, as for a machine', () => {
    expect(areaGrip({ machine: 'dev' }, 'a1', true)).toBe('toggle');
    expect(areaGrip({ machines: ['a1', 'dev'] }, 'a1', true)).toBe('toggle');
    expect(addTo(['dev'], ['a1'], true, true)).toEqual(['dev', 'a1']);
    expect(addTo(['dev', 'a1'], ['a1'], true, true)).toEqual(['dev']);
  });
  it('lifts the group when the area is one of several selected: the area moves with the stations on it', () => {
    expect(areaGrip({ machines: ['a1', 'dev'] }, 'a1', false)).toBe('group');
  });
  it('without Shift, on an area not in a group, selects that area alone at once', () => {
    expect(areaGrip(null, 'a1', false)).toBe('alone');
    expect(areaGrip({ machine: 'a1' }, 'a1', false)).toBe('alone');
    expect(areaGrip({ machines: ['dev', 'qa'] }, 'a1', false)).toBe('alone');
  });
});

/* out of build mode an area is decor: it leaves the selection, whether it was alone or among others */
describe('the selection when build mode is left', () => {
  const area: MachineSpec = { id: 'a1', kind: 'area', x: 0, y: 0, w: 10, h: 8, name: 'Line', color: '#60a5fa' };
  const machines = [station, gate, area];
  it('drops the areas and keeps the rest', () => {
    expect(outOfBuild({ machine: 'a1' }, machines)).toBeNull();
    expect(outOfBuild({ machines: ['a1', 'dev'] }, machines)).toEqual({ machine: 'dev' });
    expect(outOfBuild({ machines: ['a1', 'dev', 'qa'] }, machines)).toEqual({ machines: ['dev', 'qa'] });
  });
  it('leaves a selection without area as it is (same object: nothing to re-render)', () => {
    const sel = { machines: ['dev', 'qa'] };
    expect(outOfBuild(sel, machines)).toBe(sel);
    expect(outOfBuild(null, machines)).toBeNull();
    const tickets = { tickets: ['t1', 't2'] };
    expect(outOfBuild(tickets, machines)).toBe(tickets);
  });
});

describe('what a double-click opens', () => {
  it('a ticket opens; a pin of several opens the box that holds them', () => {
    expect(openOf({ ticketId: 'a' })).toEqual({ ticket: 'a' });
    expect(openOf({ ticketId: 'a', group: ['a', 'b'], pin: 'box:z1' })).toEqual({ machine: 'z1' });
    expect(openOf({ machineId: 'm' })).toEqual({ machine: 'm' });
    expect(openOf({ lamp: 'm' })).toBeNull();
    expect(openOf(null)).toBeNull();
  });
});
