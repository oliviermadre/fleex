/** Mirrors `packages/server/src/factory/arm-letters.ts` (the Factory's web types mirror the server's, see `types.ts`). */
import { DX, DY, type ArmSpec, type MachineSpec } from './types';

type Rect = { x: number; y: number; w: number; h: number };

/** The side of the zone an arm stands on, going round it clockwise from the top: it reads from the way it points. */
const SIDE: Record<number, number> = { 3: 0, 0: 1, 1: 2, 2: 3 };

/** Where an arm stands along its side, clockwise: the top left to right, the right top down, the bottom right to left, the left bottom up. */
function along(a: ArmSpec): number {
  return a.dir === 3 ? a.x : a.dir === 0 ? a.y : a.dir === 1 ? -a.x : -a.y;
}

const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

/**
 * The arms that take out of a zone (those whose tile behind is inside it), lettered A, B, C… clockwise round the zone
 * from its top left corner: the letter a human picks when releasing a ticket by one of them. Past Z, numbers.
 */
export function zoneArmLetters(zone: Rect, arms: ArmSpec[]): Map<string, string> {
  const inside = (x: number, y: number) => x >= zone.x && x < zone.x + zone.w && y >= zone.y && y < zone.y + zone.h;
  const out = arms.filter((a) => inside(a.x - DX[a.dir], a.y - DY[a.dir]))
    .sort((a, b) => SIDE[a.dir]! - SIDE[b.dir]! || along(a) - along(b));
  return new Map(out.map((a, i) => [a.id, letter(i)]));
}

/** How an arm is called: its name when it was given one, else its letter out of a zone, or nothing. */
export function armLabel(arm: ArmSpec, letter?: string): string {
  return arm.name?.trim() || letter || '';
}

/** The id of the arm out of this zone that `ref` names, by its id, its letter or its name (any case); null when none does. */
export function resolveArm(zone: Rect, arms: ArmSpec[], ref: string): string | null {
  const letters = zoneArmLetters(zone, arms);
  if (letters.has(ref)) return ref;
  const want = ref.trim().toUpperCase();
  for (const [id, l] of letters) if (l === want) return id;
  for (const id of letters.keys()) if (arms.find((a) => a.id === id)?.name?.trim().toUpperCase() === want) return id;
  return null;
}

/**
 * The page only: the arms out of zone `zoneId`, in letter order, as Release offers them: how each is called and the
 * name of the machine it drops on.
 */
export function zoneExits(machines: MachineSpec[], zoneId: string): { id: string; letter: string; label: string; to: string }[] {
  const zone = machines.find((m) => m.id === zoneId);
  if (zone?.kind !== 'zone') return [];
  const arms = machines.filter((m): m is ArmSpec => m.kind === 'arm'), letters = zoneArmLetters(zone, arms);
  const at = (x: number, y: number) => machines.find((m) => m.kind !== 'area' && m.kind !== 'label' && x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h);
  /* the letters come in their order: A to Z, then 27, 28… */
  return [...letters.keys()].map((id) => arms.find((a) => a.id === id)!).map((a) => {
      const dst = at(a.x + DX[a.dir], a.y + DY[a.dir]);
      return { id: a.id, letter: letters.get(a.id)!, label: armLabel(a, letters.get(a.id)), to: (dst && 'name' in dst && dst.name) || (dst ? dst.kind : 'the next tile') };
    });
}
