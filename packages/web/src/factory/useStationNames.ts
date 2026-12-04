import { useMemo } from 'react';
import { useFactoryStore } from './factoryStore';
import { floorViews } from './floors';
import { sharedNames, type NamedFloor, type Twin } from './stationNames';
import type { FactoryFloorSummary, FactoryLayout, FactorySnapshot } from './types';

/** Every floor's machines as the page holds them: the floor shown as it is drawn, the others as last read. */
export function namedFloors(list: FactoryFloorSummary[], states: Record<string, FactorySnapshot>, snapshot: FactorySnapshot | null, layout: FactoryLayout | null): NamedFloor[] {
  const floors = floorViews(list, states, snapshot, layout).map((f) => ({ id: f.id, name: f.name, machines: f.shown && layout ? layout.machines : f.state?.floor.layout.machines ?? [] }));
  /* before the floors are read, the one shown is all there is */
  return floors.length || !snapshot ? floors : [{ id: snapshot.floor.id, name: snapshot.floor.name, machines: (layout ?? snapshot.floor.layout).machines }];
}
/** The same, read from the store now: for what acts outside a render. */
export const namedFloorsNow = (): NamedFloor[] => { const s = useFactoryStore.getState(); return namedFloors(s.floors, s.floorStates, s.snapshot, s.layout); };

/** The floors by their stations' names, and the stations that share one. */
export function useStationNames(): { floors: NamedFloor[]; shared: Map<string, Twin[]>; floorId: string | null } {
  const list = useFactoryStore((s) => s.floors), states = useFactoryStore((s) => s.floorStates), snapshot = useFactoryStore((s) => s.snapshot), layout = useFactoryStore((s) => s.layout);
  return useMemo(() => {
    const floors = namedFloors(list, states, snapshot, layout);
    return { floors, shared: sharedNames(floors), floorId: snapshot?.floor.id ?? null };
  }, [list, states, snapshot, layout]);
}
