/**
 * What each element of the floor is set to do, in a few words: the plates the 3D skin shows over the floor while Option
 * is held (`ViewState.showConfig`). Its configuration, not what it does right now. No three.js here: the plates are
 * painted on the flat layer over the 3D picture.
 */
import { GITHUB_COLOR } from './githubIntake';
import { SOURCE_COLORS } from './items';
import { DESK_COLOR, SCHEDULER_COLOR } from './machineArt';
import type { DockView, Scene } from './scene';
import { EXEC, KIND_WORD } from './skins/three/words';
import type { MachineSpec } from './types';
import { WEBHOOK_COLOR } from './webhook';

export interface ConfigLine { text: string; mono?: boolean; color?: string }
/**
 * A plate: on the point (`x`, `y`) of the floor, as high as `m` stands (a belt's gantry, an arm when `m` is null:
 * the skin knows), edged in `color`. `short` is the one line pinned on the element; `lines`, all it says, shown for
 * the element under the pointer.
 */
export interface ConfigPlate { id: string; x: number; y: number; at: 'machine' | 'belt' | 'arm'; m: MachineSpec | null; color: string; short: ConfigLine; lines: ConfigLine[] }

const MAX_LINES = 3, REJECT = '#ef4444', PASS = '#2fbf65', RULE = '#f5c330', GANTRY = '#f472b6', ZONE = '#4f9cf5', EXIT = '#2fbf65';

/** A dock's accent: a desk's, a webhook's, GitHub's, a scheduler's, or its source's. */
export function dockColor(m: DockView['m']): string {
  return m.kind === 'desk' ? DESK_COLOR : m.kind === 'webhook' ? WEBHOOK_COLOR : m.kind === 'github' ? GITHUB_COLOR : m.kind === 'scheduler' ? SCHEDULER_COLOR : SOURCE_COLORS[m.source] ?? '#c56cf0';
}

const nameOf = (m: MachineSpec): string => ('name' in m && typeof m.name === 'string' ? m.name : '') || '';
const titled = (word: string, name: string): string => (name ? `${word} · ${name}` : word);
/** At most three lines: the third says there is more. */
function cap(lines: ConfigLine[]): ConfigLine[] {
  if (lines.length <= MAX_LINES) return lines;
  const kept = lines.slice(0, MAX_LINES), last = kept[MAX_LINES - 1]!;
  kept[MAX_LINES - 1] = { ...last, text: `${last.text} …` };
  return kept;
}

export function configPlates(S: Pick<Scene, 'boxes' | 'belts' | 'arms'>): ConfigPlate[] {
  const out: ConfigPlate[] = [];
  const put = (m: MachineSpec, at: ConfigPlate['at'], color: string, short: ConfigLine, lines: ConfigLine[], x = m.x + m.w / 2, y = m.y + m.h / 2) =>
    out.push({ id: m.id, x, y, at, m, color, short, lines: cap(lines) });
  for (const v of S.boxes) {
    const m = v.m, name = nameOf(m);
    switch (v.kind) {
      case 'station': {
        const word = KIND_WORD[v.m.exec] ?? v.m.exec.toUpperCase();
        put(m, 'machine', EXEC[v.m.exec] ?? EXEC.agent!, { text: name || word }, [{ text: titled(word, name) }, ...(v.model ? [{ text: v.model, mono: true }] : [])]);
        break;
      }
      case 'status': {
        const sets = v.m.sets ? `SET ${String(v.m.sets).toUpperCase().replace(/_/g, ' ')}` : 'SET STATUS';
        put(m, 'machine', EXEC.native!, { text: sets }, [{ text: sets }, ...(name ? [{ text: name }] : [])]);
        break;
      }
      case 'zone':
        put(m, 'machine', ZONE, { text: name || 'Zone' }, [{ text: name || 'Zone' }, { text: v.m.limit ? `${v.m.release} · limit ${v.m.limit}` : v.m.release, mono: true }]);
        break;
      case 'dock': {
        const word = v.m.kind === 'intake' ? v.m.source.toUpperCase() : v.m.kind.toUpperCase();
        put(m, 'machine', dockColor(v.m), { text: name || word }, [{ text: titled(word, name) }]);
        break;
      }
      case 'exit':
        put(m, 'machine', EXIT, { text: name || 'Exit' }, [{ text: name || 'Exit' }]);
        break;
      case 'port':
        put(m, 'machine', v.color, { text: v.dep && v.line ? v.line : v.name }, [{ text: v.name }, ...(v.line ? [{ text: v.line }] : [])]);
        break;
      default:
        break;
    }
  }
  for (const b of S.belts) {
    const g = b.gantry; if (!g) continue;
    /* what it sets, then (a toll) its rules: the scene's own lines, the rules red (green: what lets through) */
    const lines = g.lines.map((text, i): ConfigLine => (i < g.set || !b.toll ? { text, mono: true } : { text, mono: true, color: g.pass ? PASS : REJECT }));
    const first = lines[0] ?? { text: '', mono: true }, more = lines.length - 1;
    put(b.m, 'belt', b.toll ? REJECT : GANTRY, more > 0 ? { ...first, text: `${first.text} · ${more} more` } : first, lines);
  }
  for (const a of S.arms) {
    if (!a.tag) continue;
    out.push({ id: a.m.id, x: a.bx, y: a.by, at: 'arm', m: null, color: RULE, short: { text: a.tag, mono: true }, lines: [{ text: a.tag, mono: true }] });
  }
  return out;
}

/** A plate on the screen, in pixels: its top-left corner and its size. */
export interface PlateBox { x: number; y: number; w: number; h: number }
/**
 * Which plates keep their label, in the order given (the nearest first: it wins). A label that would cover one already
 * kept becomes a dot on its element; nothing is ever moved away from what it names.
 */
export function placeLabels(boxes: PlateBox[]): boolean[] {
  const kept: PlateBox[] = [];
  return boxes.map((b) => {
    if (kept.some((p) => b.x < p.x + p.w && p.x < b.x + b.w && b.y < p.y + p.h && p.y < b.y + b.h)) return false;
    kept.push(b);
    return true;
  });
}
