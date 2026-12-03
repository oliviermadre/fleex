import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { cn } from '../lib/cn';
import { toast } from '../lib/toast';
import { useFactoryStore } from './factoryStore';
import { floorLine, type FloorView } from './floors';
import { CommitInput } from './FactoryMachinePopup';
import { FactoryPopup } from './FactoryPopup';
import { FLOOR_COLORS } from './types';

const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-[var(--theme-text-muted)]">{children}</p>;
const Label = ({ children }: { children: React.ReactNode }) => <span className="text-xs font-medium text-[var(--theme-text-secondary)]">{children}</span>;

/**
 * One floor of the factory: its name, its colour, its place among the others, and the way to remove it. The name and
 * the colour are what tell it from the others (the plate, the rail, the walls of its decor); its place is where the
 * keys PgUp and PgDn find it. What a floor runs and how much is not here: the run limits and the emergency stop hold
 * for the whole factory.
 */
export function FactoryFloorEdit({ floor, floors, onClose }: { floor: FloorView; floors: readonly FloorView[]; onClose: () => void }) {
  const updateFloor = useFactoryStore((s) => s.updateFloor), removeFloor = useFactoryStore((s) => s.removeFloor);
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false);
  const held = floor.tickets + floor.items, home = floors.find((f) => f.home);
  const move = (by: 1 | -1) => void updateFloor(floor.id, { position: floor.n + by });
  const remove = async () => {
    setBusy(true);
    const moved = await removeFloor(floor.id);
    setBusy(false); setAsking(false);
    if (moved === null) return;
    toast.success(`${floor.name} removed`, moved ? { detail: `${moved} ticket${moved === 1 ? '' : 's'} went to the Inbound of ${home?.name ?? 'the home floor'}` } : undefined);
    onClose();
  };
  return (
    <FactoryPopup label="Floor settings" onClose={onClose} size="fit" maxWidth="max-w-md"
      bar={<><span aria-hidden className="h-3 w-3 flex-none rounded-full" style={{ background: floor.color }} /><b className="min-w-0 flex-1 truncate text-sm text-[var(--theme-text-primary)]">Floor {floor.n} · {floor.name}</b></>}>
      <div className="flex flex-col gap-4 overflow-y-auto p-4">
        <CommitInput id="floor-name" label="Name" value={floor.name} placeholder={`Floor ${floor.n}`} onCommit={(v) => { const name = v.trim().slice(0, 40); if (name) void updateFloor(floor.id, { name }); }} />
        <div className="flex flex-col gap-1">
          <Label>Colour</Label>
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Floor colour">
            {FLOOR_COLORS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={floor.color === c} aria-label={c} onClick={() => void updateFloor(floor.id, { color: c })}
                className={cn('h-6 w-6 rounded-full border-2', floor.color === c ? 'border-[var(--theme-text-primary)]' : 'border-transparent')} style={{ background: c }} />
            ))}
          </div>
          <Hint>On its plate, on the rail beside the minimap, and on the walls of its decor. The floor itself keeps its colour: areas are told apart on it.</Hint>
        </div>
        <div className="flex flex-col gap-1">
          <Label>Place</Label>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[var(--theme-text-primary)]">{floor.n} of {floors.length}</span>
            <Button size="sm" disabled={floor.n >= floors.length} onClick={() => move(1)}>Move up</Button>
            <Button size="sm" disabled={floor.n <= 1} onClick={() => move(-1)}>Move down</Button>
          </div>
          <Hint>From the ground up: 1 is the ground floor. Teleporters between floors do not mind the order, they lead where they are set.</Hint>
        </div>
        <div className="flex flex-col gap-1 border-t border-[var(--theme-border)] pt-3">
          <Label>On this floor</Label>
          <span className="font-mono text-xs text-[var(--theme-text-secondary)]">{floor.machines} machine{floor.machines === 1 ? '' : 's'} · {floorLine(floor)}</span>
          {floor.home
            ? <Hint>This is the home floor: tickets handed over with no floor named land here, and so do those of a floor that is removed. It cannot be removed.</Hint>
            : (
              <div className="mt-1 flex items-center gap-2">
                <Button size="sm" variant="danger" onClick={() => setAsking(true)}>Remove this floor</Button>
                <Hint>{held ? `Its ${held} ticket${held === 1 ? '' : 's'} go to the Inbound of ${home?.name ?? 'the home floor'}.` : 'It holds no ticket.'}</Hint>
              </div>
            )}
        </div>
      </div>
      <ConfirmModal open={asking} busy={busy} title={`Remove ${floor.name}?`} confirmLabel="Remove the floor"
        message={<>Its machines go with it{held ? <>, and its {held} ticket{held === 1 ? '' : 's'} go to the Inbound of {home?.name ?? 'the home floor'}</> : null}. Departures of other floors that led here lead nowhere from then on. A run in flight on it must end first.</>}
        onCancel={() => setAsking(false)} onConfirm={() => void remove()} />
    </FactoryPopup>
  );
}
