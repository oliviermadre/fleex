import { useMemo } from 'react';
import { useFactoryStore } from './factoryStore';
import { farPorts, floorViews, type FloorView } from './floors';
import type { FarPorts } from './teleport';

/**
 * The floors of the factory as the page holds them, for what is opened over the floor (a teleporter's popup, the run
 * limits): each floor with what it carries, whether there are several, and what the other floors have to do with the
 * teleporters of the one shown (null for a factory of one floor).
 */
export function useFloors(): { floors: FloorView[]; several: boolean; far: FarPorts | null } {
  const list = useFactoryStore((s) => s.floors), states = useFactoryStore((s) => s.floorStates), snapshot = useFactoryStore((s) => s.snapshot), layout = useFactoryStore((s) => s.layout);
  return useMemo(() => {
    const floors = floorViews(list, states, snapshot, layout), several = floors.length > 1;
    return { floors, several, far: several ? farPorts(floors) : null };
  }, [list, states, snapshot, layout]);
}
