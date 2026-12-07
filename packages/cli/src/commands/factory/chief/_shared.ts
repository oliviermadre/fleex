import { die } from '../../../core/colors.ts';
import { apiGet } from '../../../core/api.ts';
import { fx, fetchMachines, type FloorMachine } from '../_shared.ts';

export interface ChiefCase { id: string; floorId: string; chiefId: string; chiefName: string; kind: string; ticketId: string | null; machineId: string | null; status: string; payload: Record<string, unknown>; costUsd: number | null; createdAt: string; updatedAt: string }

/** A chief by name or id, among every floor's. */
export async function pickChief(ref: string): Promise<FloorMachine> {
  const chiefs = (await fetchMachines()).filter((m) => m.kind === 'chief');
  const hit = chiefs.filter((m) => m.id === ref || m.name.toLowerCase() === ref.toLowerCase() || m.id.startsWith(ref));
  if (hit.length !== 1) die(hit.length ? `"${ref}" names several chiefs: ${hit.map((m) => `${m.name} (${m.id})`).join(', ')}` : `No chief "${ref}". Chiefs: ${chiefs.map((m) => m.name).join(', ') || 'none'}`);
  return hit[0]!;
}

/** A case by its id or the start of it. */
export async function pickCase(ref: string): Promise<ChiefCase> {
  const { cases } = await apiGet<{ cases: ChiefCase[] }>(fx('/chief/cases?limit=1000'));
  const hit = cases.filter((c) => c.id === ref || c.id.startsWith(ref));
  if (hit.length !== 1) die(hit.length ? `"${ref}" names several cases` : `No case "${ref}"`);
  return hit[0]!;
}

export const what = (c: ChiefCase): string => {
  const p = c.payload, s = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');
  if (c.kind === 'andon') return s('answer') || s('why');
  if (c.kind === 'gate') return `${s('gate')}: ${s('outcome') || '—'}${s('human') ? ` (you: ${s('human')})` : ''}`;
  if (c.kind === 'proposal') return `${s('title')} — ${s('why')}`;
  if (c.kind === 'atelier') return s('summary') || s('error');
  return s('title');
};
