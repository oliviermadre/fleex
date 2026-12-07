import { describe, it, expect } from 'vitest';
import { defaultTarget, handoverTargets, hasChoice } from './handoverTargets';
import type { FloorView } from './floors';
import type { MachineSpec } from './types';

const floor = (id: string, name: string, n: number, machines: MachineSpec[] = []): FloorView => ({
  id, name, color: '#fff', position: n, home: n === 1, machines: machines.length, tickets: 0, items: 0, running: 0, needs: 0, n, shown: false, bad: false,
  state: { floor: { id, name, layout: { w: 0, h: 0, machines }, settings: {} }, tickets: [], arms: [], runsLastHour: 0, running: 0, serverTime: '' } as never,
});
const m = (id: string, kind: string, name: string) => ({ id, kind, name, x: 0, y: 0, w: 1, h: 1 }) as unknown as MachineSpec;

describe('where a ticket can be sent from the ticket itself', () => {
  const floors = [
    floor('default', 'Accueil', 1, [m('in', 'zone', 'Inbound'), m('d2', 'desk', 'Triage'), m('d1', 'desk', 'Manual'), m('sch', 'scheduler', 'Daily'), m('wh', 'webhook', 'Hook'), m('gh', 'github', 'Issues'), m('dev', 'station', 'Dev'), m('park', 'zone', 'Parked')]),
    floor('f-2', 'Support', 2, [m('d3', 'desk', '')]),
  ];

  it('offers each floor\'s Inbound then its desks by name, and nothing a ticket must not be dropped on', () => {
    const list = handoverTargets(floors, 'f-2');
    expect(list.map((f) => [f.floor, f.targets.map((t) => t.label)])).toEqual([['Accueil', ['Inbound', 'Desk · Manual', 'Desk · Triage']], ['Support', ['Inbound', 'Desk · Desk']]]);
    expect(list[0]!.targets[1]).toMatchObject({ floorId: 'default', deskId: 'd1' });
    /* the default is the Inbound of the floor shown */
    expect(defaultTarget(list)).toMatchObject({ floorId: 'f-2', deskId: null });
  });

  it('defaults to the home floor before the Factory page showed one, and has nothing to choose with one floor and no desk', () => {
    expect(defaultTarget(handoverTargets(floors, null))?.floorId).toBe('default');
    expect(hasChoice(handoverTargets([floor('default', 'Accueil', 1)], null))).toBe(false);
    expect(hasChoice(handoverTargets([floor('default', 'Accueil', 1, [m('d', 'desk', 'X')])], null))).toBe(true);
  });
});
