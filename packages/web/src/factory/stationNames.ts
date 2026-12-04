/**
 * A station's name is its own in the whole factory (the server's `station-names.ts` holds the rule and enforces it).
 * Here: which stations share a name today, on the floor shown or across floors, so that the page can say so and hold
 * back a change the server would refuse.
 */
import type { MachineSpec } from './types';

export const nameKey = (name: string | undefined | null): string => (name ?? '').trim().toLowerCase();

/** A floor's stations, as the page holds them. */
export interface NamedFloor { id: string; name: string; machines: readonly MachineSpec[] }
/** Another station of the same name, and the floor it stands on. */
export interface Twin { id: string; floorId: string; floor: string }

/** Every station that shares its name with another, by id, with the others of that name. */
export function sharedNames(floors: readonly NamedFloor[]): Map<string, Twin[]> {
  const byName = new Map<string, Twin[]>();
  for (const f of floors) for (const m of f.machines) {
    const key = m.kind === 'station' ? nameKey(m.name) : '';
    if (!key) continue;
    const list = byName.get(key);
    const me = { id: m.id, floorId: f.id, floor: f.name };
    if (list) list.push(me); else byName.set(key, [me]);
  }
  const out = new Map<string, Twin[]>();
  for (const list of byName.values()) if (list.length > 1) for (const t of list) out.set(t.id, list.filter((o) => o.id !== t.id));
  return out;
}

/** The station that already has this name, other than `selfId`; null when the name is free (or empty). */
export function holderOf(name: string, selfId: string, floors: readonly NamedFloor[]): Twin | null {
  const key = nameKey(name);
  if (!key) return null;
  for (const f of floors) for (const m of f.machines) if (m.kind === 'station' && m.id !== selfId && nameKey(m.name) === key) return { id: m.id, floorId: f.id, floor: f.name };
  return null;
}

/** "on this floor", or the floor it is on: where the other station of a name stands, seen from `floorId`. */
export const whereOf = (t: Twin, floorId: string | null): string => (t.floorId === floorId ? 'on this floor' : `on ${t.floor}`);

const GEOMETRY = new Set(['x', 'y', 'w', 'h']);
/**
 * Why a change to a station cannot be saved, or null when it can: its new name is another station's, or it shares its
 * name and the change does not give it one of its own. Moving and resizing are always let through.
 */
export function refusal(m: MachineSpec, patch: Partial<MachineSpec>, floors: readonly NamedFloor[], floorId: string | null): string | null {
  if (m.kind !== 'station') return null;
  const keys = Object.keys(patch);
  if (!keys.length || keys.every((k) => GEOMETRY.has(k))) return null;
  const renamed = 'name' in patch && nameKey(patch.name) !== nameKey(m.name);
  const twin = holderOf(renamed ? patch.name ?? '' : m.name ?? '', m.id, floors);
  if (!twin) return null;
  const name = (renamed ? patch.name : m.name)!.trim();
  return renamed
    ? `Another station ${whereOf(twin, floorId)} is already named "${name}": two stations cannot share a name.`
    : `"${name}" is also the name of a station ${whereOf(twin, floorId)}. Give this one a name of its own before changing it.`;
}
