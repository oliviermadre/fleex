/** The light on a ticket's crate at the working level of the 3D skin: what it is waiting on, at a glance. No three.js. */
import { needsHuman, type FactoryTicket } from './types';

export type Light = 'failed' | 'you' | 'running' | 'idle';
export const LIGHT_COLOR: Record<Light, string> = { failed: '#ef4444', you: '#f59e0b', running: '#2fbf65', idle: '#9ca3af' };

/** An agent launched by hand runs on it; else failed (a station's run, or its zone's agent); else waiting for you (`needsHuman`: a decision, a question, set aside, lying on the floor); else running; else idle. */
export function lightOf(t: FactoryTicket): Light {
  if (t.agentRun) return 'running';
  if (t.phase === 'failed' || t.releaseRun?.status === 'failed') return 'failed';
  if (needsHuman(t)) return 'you';
  return t.phase === 'running' ? 'running' : 'idle';
}
