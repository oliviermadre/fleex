import type { AreaSpec, BenchSpec, ChiefCover, ChiefDuty, ChiefMandate, ChiefSpec, DelegationLevel, FactoryLayout, MachineSpec, StationSpec, StationVariant } from './types.js';
import { CHIEF_DUTIES, CHIEF_MANDATES, DELEGATION_LEVELS } from './types.js';
import { normaliseRules } from './dispatch.js';

/**
 * The chiefs, as a layout holds them: what their fields may be, and where each one intervenes (its coverage). Pure
 * functions, shared by the layout check (to normalise), the chief service (to decide who acts) and the snapshot (to
 * tell the page who decides where).
 *
 * Coverage: a station is covered by the chief that names it, else by the chief of the smallest area that contains it,
 * else by the chief of its floor. A chief's exceptions (machines or areas) take a station out of its coverage, and the
 * next one in line is asked. A station whose `andon` is `human` never has its questions answered by a chief.
 */

const ids = (v: unknown, max = 200): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()))].slice(0, max) : []);
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** A chief's fields, as a save keeps them. A chief placed with nothing said is on duty `prepare`, with every mandate. */
export function normaliseChief(m: ChiefSpec): void {
  /* a dock, as a Scheduler is: three by three */
  m.w = 3; m.h = 3;
  m.name = str(m.name, 40) ?? 'Chief';
  const persona = str(m.persona, 120); if (persona) m.persona = persona; else delete m.persona;
  const model = str(m.model, 120); if (model) m.model = model; else delete m.model;
  if (typeof m.prompt === 'string' && m.prompt.length > 20_000) m.prompt = m.prompt.slice(0, 20_000);
  if (typeof m.prompt !== 'string' || !m.prompt.trim()) delete m.prompt;
  m.duty = CHIEF_DUTIES.includes(m.duty as ChiefDuty) ? m.duty : 'prepare';
  const c = (m.cover ?? {}) as ChiefCover;
  const cover: ChiefCover = {};
  if (c.floor === true) cover.floor = true;
  const areas = ids(c.areas), stations = ids(c.stations), except = ids(c.except);
  if (areas.length) cover.areas = areas;
  if (stations.length) cover.stations = stations;
  if (except.length) cover.except = except;
  /* a chief placed with no coverage said covers its floor: what one expects of the first chief */
  m.cover = c.floor === undefined && !areas.length && !stations.length && m.cover === undefined ? { floor: true } : cover;
  const given = (m.mandate ?? {}) as ChiefMandate, mandate: ChiefMandate = {};
  for (const k of CHIEF_MANDATES) mandate[k] = given[k] !== false;
  m.mandate = mandate;
  const budget = Number(m.budgetUsdPerDay);
  if (Number.isFinite(budget) && budget > 0) m.budgetUsdPerDay = Math.min(10_000, Math.round(budget * 100) / 100); else delete m.budgetUsdPerDay;
  const desk = str(m.desk, 80); if (desk) m.desk = desk; else delete m.desk;
}

/** What a station says to the chiefs: its Andon cord, a gate's delegation, an agent station's variant on trial. */
export function normaliseStationChief(m: StationSpec): void {
  if (m.andon === 'human' && m.exec !== 'human_gate' && m.exec !== 'native' && m.exec !== 'dispatch') m.andon = 'human'; else delete m.andon;
  if (m.exec === 'human_gate' && m.delegate && typeof m.delegate === 'object') {
    const level = DELEGATION_LEVELS.includes(m.delegate.level) ? m.delegate.level : 'manual';
    if (level === 'manual') delete m.delegate;
    else {
      const sample = Number(m.delegate.sample);
      const rules = normaliseRules(m.delegate.rules).filter((r) => m.outcomes.includes(r.to));
      m.delegate = { level, ...(level === 'sampled' ? { sample: Number.isFinite(sample) ? Math.max(0.05, Math.min(0.95, sample)) : 0.3 } : {}), ...(rules.length ? { rules } : {}) };
    }
  } else delete m.delegate;
  if ((m.exec === 'agent' || m.exec === 'skill') && m.variant && typeof m.variant === 'object') {
    const v = m.variant as StationVariant, share = Number(v.share);
    const prompt = typeof v.prompt === 'string' && v.prompt.trim() ? v.prompt.slice(0, 60_000) : undefined, model = str(v.model, 120);
    if (!prompt && !model) delete m.variant;
    else m.variant = { ...(prompt ? { prompt } : {}), ...(model ? { model } : {}), share: Number.isFinite(share) ? Math.max(0.05, Math.min(0.95, share)) : 0.5, ...(str(v.label, 60) ? { label: str(v.label, 60) } : {}), ...(str(v.since, 40) ? { since: str(v.since, 40) } : {}) };
  } else delete m.variant;
}

/** A workbench: two personas at least, one round to three, a budget in dollars. */
export function normaliseBench(raw: unknown): BenchSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as BenchSpec, personas = ids(b.personas, 6);
  if (!personas.length) return null;
  const rounds = Math.max(1, Math.min(3, Math.floor(Number(b.rounds) || 1)));
  const budget = Number(b.budgetUsd);
  return { personas, rounds, ...(Number.isFinite(budget) && budget > 0 ? { budgetUsd: Math.min(100, budget) } : {}), ...(b.split === false ? { split: false } : {}) };
}

/** How a gate stands on the ladder: manual when nothing is said. */
export const levelOf = (m: StationSpec): DelegationLevel => m.delegate?.level ?? 'manual';

const inside = (m: MachineSpec, a: AreaSpec): boolean => m.x >= a.x && m.y >= a.y && m.x + m.w <= a.x + a.w && m.y + m.h <= a.y + a.h;

export interface Coverage {
  /** The chief that covers it, or null. */
  chief: ChiefSpec | null;
  /** How: it names the station, an area holds it (with the area's name), or the floor. */
  by: 'station' | 'area' | 'floor' | null;
  area?: string;
}

/**
 * Which chief covers this machine on this floor, the off-duty ones skipped (out of office is as if it were not there:
 * the next in line answers, or no one). `mandate` filters the chiefs that may do this kind of thing.
 */
export function coverOf(layout: FactoryLayout, machineId: string, mandate?: keyof ChiefMandate): Coverage {
  const target = layout.machines.find((m) => m.id === machineId);
  if (!target) return { chief: null, by: null };
  const chiefs = layout.machines.filter((m): m is ChiefSpec => m.kind === 'chief' && m.duty !== 'off' && (!mandate || m.mandate?.[mandate] !== false));
  if (!chiefs.length) return { chief: null, by: null };
  const areas = layout.machines.filter((m): m is AreaSpec => m.kind === 'area' && inside(target, m));
  const excepts = (c: ChiefSpec) => (c.cover?.except ?? []).some((id) => id === target.id || areas.some((a) => a.id === id));
  const named = chiefs.find((c) => c.cover?.stations?.includes(target.id) && !excepts(c));
  if (named) return { chief: named, by: 'station' };
  /* the smallest area first: a lane's chief speaks before the hall's */
  for (const a of [...areas].sort((p, q) => p.w * p.h - q.w * q.h)) {
    const c = chiefs.find((x) => x.cover?.areas?.includes(a.id) && !excepts(x));
    if (c) return { chief: c, by: 'area', area: a.name };
  }
  const floor = chiefs.find((c) => c.cover?.floor === true && !excepts(c));
  return floor ? { chief: floor, by: 'floor' } : { chief: null, by: null };
}

/** Who decides at each station and gate of a floor, as the "Who decides" lens paints it. */
export type Decider = 'you' | 'chief' | 'prepare' | 'rule' | 'shadow';
export function deciders(layout: FactoryLayout, chiefOn: boolean, has: (f: 'andon' | 'gates') => boolean = () => true): Record<string, { who: Decider; chief?: string }> {
  const out: Record<string, { who: Decider; chief?: string }> = {};
  for (const m of layout.machines) {
    if (m.kind !== 'station' || m.exec === 'native' || m.exec === 'dispatch' || m.exec === 'script') { if (m.kind === 'station' && m.exec === 'dispatch') out[m.id] = { who: 'rule' }; continue; }
    if (!chiefOn) { out[m.id] = { who: 'you' }; continue; }
    if (m.exec === 'human_gate') {
      if (!has('gates')) { out[m.id] = { who: 'you' }; continue; }
      const level = levelOf(m), cov = coverOf(layout, m.id, 'gates');
      if (!cov.chief || level === 'manual') out[m.id] = { who: 'you' };
      else if (level === 'shadow' || cov.chief.duty === 'prepare') out[m.id] = { who: 'shadow', chief: cov.chief.name };
      else if (level === 'rule') out[m.id] = { who: 'rule', chief: cov.chief.name };
      else out[m.id] = { who: 'chief', chief: cov.chief.name };
    } else {
      const cov = m.andon === 'human' || !has('andon') ? { chief: null } : coverOf(layout, m.id, 'andon');
      out[m.id] = !cov.chief ? { who: 'you' } : { who: cov.chief.duty === 'on' ? 'chief' : 'prepare', chief: cov.chief.name };
    }
  }
  return out;
}

/** Every station a chief covers on its floor (as the popup lists them). */
export function coveredBy(layout: FactoryLayout, chiefId: string): string[] {
  return layout.machines.filter((m) => m.kind === 'station' && m.exec !== 'native').filter((m) => {
    const a = coverOf(layout, m.id);
    return a.chief?.id === chiefId;
  }).map((m) => m.id);
}
