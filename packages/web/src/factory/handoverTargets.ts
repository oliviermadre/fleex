import type { FloorView } from './floors';

/** Where a ticket Fleex drives can be sent: a floor's Inbound zone, or one of its desks. */
export interface HandoverTarget {
  key: string; floorId: string; floor: string;
  /** The desk it is born at; null: the floor's Inbound zone. */
  deskId: string | null;
  /** In a list grouped by floor: `Inbound`, or the desk's name. */
  name: string;
  /** Said alone (a toast): `Inbound`, or `Desk · <name>`. */
  label: string;
  /** What the main button does: the Inbound of the floor the Factory page shows (the home floor's before it shows one). */
  isDefault: boolean;
}
export interface HandoverFloor { floorId: string; floor: string; /** Its colour and its number from the ground, as the floor rail shows them. */ color: string; n: number; shown: boolean; targets: HandoverTarget[] }

/**
 * The places a ticket can be sent to from the ticket itself, floor by floor in the order of the pile: each floor's
 * Inbound zone, then its desks by name. Nothing else: a Scheduler, a webhook or a GitHub Intake only holds the tickets
 * it created (their tags route them), and a station, a belt or another zone would skip the conditions of the arms.
 */
export function handoverTargets(floors: readonly FloorView[], shownId: string | null): HandoverFloor[] {
  const home = floors.find((f) => f.home) ?? floors[0], current = floors.find((f) => f.id === shownId) ?? home;
  return floors.map((f) => {
    const desks = (f.state?.floor.layout.machines ?? []).flatMap((m) => (m.kind === 'desk' ? [{ id: m.id, name: m.name || 'Desk' }] : [])).sort((a, b) => a.name.localeCompare(b.name));
    return {
      floorId: f.id, floor: f.name, color: f.color, n: f.n, shown: f.id === shownId,
      targets: [
        { key: `${f.id}:inbound`, floorId: f.id, floor: f.name, deskId: null, name: 'Inbound', label: 'Inbound', isDefault: f.id === current?.id },
        ...desks.map((d) => ({ key: `${f.id}:${d.id}`, floorId: f.id, floor: f.name, deskId: d.id, name: d.name, label: `Desk · ${d.name}`, isDefault: false })),
      ],
    };
  });
}

/** The main button's destination, said in words (`Inbound · Accueil`); just `Inbound` in a factory of one floor. */
export function defaultTarget(list: readonly HandoverFloor[]): HandoverTarget | null {
  return list.flatMap((f) => f.targets).find((t) => t.isDefault) ?? null;
}

/** Whether there is anything to choose beside the main button: a second floor, or a desk. */
export const hasChoice = (list: readonly HandoverFloor[]): boolean => list.flatMap((f) => f.targets).length > 1;
