/**
 * The model a station runs on, as written under it on the floor. An agent station runs on its own model when it has
 * one, else on its persona's (the server does the same, `station-runner.ts`); a skill station likewise, its persona
 * being the one the skill belongs to; a panel runs on its orchestrator's. Scripts, gates and status stations call no
 * model: they get nothing.
 */
import type { ModelFamily } from '@fleex/shared';
import { DARK_TINTS, LIGHT_TINTS, type TintHue } from '../lib/tints';
import { mix } from './floorLook';
import type { StationSpec } from './types';

export interface ModelSources {
  personas: readonly { id?: string; name: string; model?: string }[];
  skills: readonly { commandName: string; personaId: string }[];
  panels: readonly { name: string; orchestratorModel?: string }[];
}

export function stationModel(m: Pick<StationSpec, 'exec' | 'ref' | 'model'>, src: ModelSources): string | null {
  if (m.exec === 'agent' || m.exec === 'split') return m.model || src.personas.find((p) => p.name === m.ref)?.model || null;
  if (m.exec === 'skill') {
    const skill = src.skills.find((s) => s.commandName === m.ref);
    return m.model || (skill && src.personas.find((p) => p.id === skill.personaId)?.model) || null;
  }
  if (m.exec === 'panel') return src.panels.find((p) => p.name === m.ref)?.orchestratorModel || null;
  return null;
}

/** How a model id reads on the floor: without the 'claude-' every id shares, as `ModelBadge` writes it. */
export const modelTag = (id: string): string => id.replace(/^claude-/, '');

/** A model's family, read from its id: what its colour says, here and in `ModelBadge`. */
export function modelFamily(id: string): ModelFamily {
  if (id.includes('fable')) return 'fable';
  if (id.includes('opus')) return 'opus';
  if (id.includes('sonnet')) return 'sonnet';
  if (id.includes('haiku')) return 'haiku';
  return 'other';
}

/**
 * A family's hue (`lib/tints.ts`), the same wherever a model is shown:
 * fable purple (flagship), opus red (heavyweight), sonnet orange (daily driver), haiku green (fast), other gray.
 */
export const MODEL_HUE: Record<ModelFamily, TintHue> = { fable: 'purple', opus: 'red', sonnet: 'orange', haiku: 'green', other: 'gray' };

/** The plates of the floor a model's tag is written on, dark and light (as `skins/fleex.ts` paints them, opaque). */
const PLATE = { dark: '#09090b', light: '#ffffff' } as const;

/** How a model's tag is painted on the floor: the ink of its family's hue, on the floor's plate tinted a fifth with it. */
export function modelTagLook(id: string, light: boolean): { ink: string; plate: string } {
  const t = (light ? LIGHT_TINTS : DARK_TINTS)[MODEL_HUE[modelFamily(id)]];
  return { ink: t.text, plate: mix(light ? PLATE.light : PLATE.dark, t.solid, 0.2) };
}
