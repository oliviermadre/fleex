import { useEffect, useState } from 'react';
import { Input } from '../components/ui/Input';
import { SparklesIcon } from '../components/ui/SparklesIcon';
import { cn } from '../lib/cn';
import { factoryApi } from './factoryApi';
import { useFactoryStore } from './factoryStore';
import { holderOf, whereOf } from './stationNames';
import { useStationNames } from './useStationNames';
import type { MachineSpec, StationSpec } from './types';

/**
 * A station's name: a field that saves when left, as the others, and ✨ to have one suggested from what the station
 * runs. A station's name is its own in the whole factory: a name another station has is said under the field as it is
 * typed and is not saved; a station that shares its name (a floor built before the rule) says so, and nothing else of
 * it can be changed until it is renamed.
 */
export function FactoryStationName({ m, onPatch }: { m: StationSpec; onPatch: (patch: Partial<MachineSpec>) => void }) {
  const { floors, shared, floorId } = useStationNames();
  const value = m.name ?? '';
  const [draft, setDraft] = useState(value), [asking, setAsking] = useState(false);
  useEffect(() => setDraft(value), [value]);

  const typed = draft !== value ? holderOf(draft, m.id, floors) : null, twin = shared.get(m.id)?.[0] ?? null;
  const problem = typed ? `Another station ${whereOf(typed, floorId)} already has this name.`
    : twin ? `A station ${whereOf(twin, floorId)} has the same name. Give this one a name of its own: until then nothing else of it can be changed.` : null;
  /* a name another station has stays in the field, with why it is not saved: Escape takes it back */
  const commit = (v: string) => { if (v !== value && !holderOf(v, m.id, floors)) onPatch({ name: v }); };

  const suggest = async () => {
    if (asking) return;
    setAsking(true);
    try {
      /* the server reads the station as it is saved: what was just typed in another field first */
      await useFactoryStore.getState().saved();
      const { name } = await factoryApi.suggestName(m.id);
      onPatch({ name });
    } catch { /* the call said why in a toast */ } finally { setAsking(false); }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-end gap-1.5">
        <div className="min-w-0 flex-1">
          <Input id="f-name" label="Name" value={draft} aria-invalid={problem ? true : undefined} aria-describedby={problem ? 'f-name-problem' : undefined}
            className={cn('w-full', problem && 'border-[var(--theme-danger)] focus:border-[var(--theme-danger)] focus:ring-[var(--theme-danger)]')}
            onChange={(e) => setDraft(e.target.value)} onBlur={() => commit(draft)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.stopPropagation(); setDraft(value); const n = e.currentTarget; window.setTimeout(() => n.blur()); } }} />
        </div>
        <button type="button" onClick={() => void suggest()} disabled={asking} title="Suggest a name from what this station runs" aria-label="Suggest a name"
          className={cn('flex h-[34px] w-[34px] flex-none items-center justify-center rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)]',
            asking ? 'animate-pulse cursor-default text-[var(--theme-accent)]' : 'text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]')}>
          <SparklesIcon size={14} />
        </button>
      </div>
      {problem && <p id="f-name-problem" role="alert" className="text-xs text-[var(--theme-danger)]">{problem}</p>}
    </div>
  );
}
