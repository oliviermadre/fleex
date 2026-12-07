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
 * A plate: over the point (`x`, `y`) of the floor, as high as `m` stands (a belt's gantry, an arm when `m` is null:
 * the skin knows), edged in `color`.
 */
export interface ConfigPlate { id: string; x: number; y: number; at: 'machine' | 'belt' | 'arm'; m: MachineSpec | null; color: string; lines: ConfigLine[] }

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
  const put = (m: MachineSpec, at: ConfigPlate['at'], color: string, lines: ConfigLine[], x = m.x + m.w / 2, y = m.y + m.h / 2) =>
    out.push({ id: m.id, x, y, at, m, color, lines: cap(lines) });
  for (const v of S.boxes) {
    const m = v.m, name = nameOf(m);
    switch (v.kind) {
      case 'station': {
        const word = KIND_WORD[v.m.exec] ?? v.m.exec.toUpperCase();
        put(m, 'machine', EXEC[v.m.exec] ?? EXEC.agent!, [{ text: titled(word, name) }, ...(v.model ? [{ text: v.model, mono: true }] : [])]);
        break;
      }
      case 'status': {
        const sets = v.m.sets ? `SET ${String(v.m.sets).toUpperCase().replace(/_/g, ' ')}` : 'SET STATUS';
        put(m, 'machine', EXEC.native!, [{ text: sets }, ...(name ? [{ text: name }] : [])]);
        break;
      }
      case 'zone':
        put(m, 'machine', ZONE, [{ text: name || 'Zone' }, { text: v.m.limit ? `${v.m.release} · limit ${v.m.limit}` : v.m.release, mono: true }]);
        break;
      case 'dock': {
        const word = v.m.kind === 'intake' ? v.m.source.toUpperCase() : v.m.kind.toUpperCase();
        put(m, 'machine', dockColor(v.m), [{ text: titled(word, name) }]);
        break;
      }
      case 'exit':
        put(m, 'machine', EXIT, [{ text: name || 'Exit' }]);
        break;
      case 'port':
        put(m, 'machine', v.color, [{ text: v.name }, ...(v.line ? [{ text: v.line }] : [])]);
        break;
      default:
        break;
    }
  }
  for (const b of S.belts) {
    const g = b.gantry; if (!g) continue;
    /* what it sets, then (a toll) its rules: the scene's own lines, the rules red (green: what lets through) */
    const lines = g.lines.map((text, i): ConfigLine => (i < g.set || !b.toll ? { text, mono: true } : { text, mono: true, color: g.pass ? PASS : REJECT }));
    put(b.m, 'belt', b.toll ? REJECT : GANTRY, lines);
  }
  for (const a of S.arms) {
    if (!a.tag) continue;
    out.push({ id: a.m.id, x: a.bx, y: a.by, at: 'arm', m: null, color: RULE, lines: cap([{ text: a.tag, mono: true }]) });
  }
  return out;
}

/** A plate on the screen, in pixels: its top-left corner and its size. */
export interface PlateBox { x: number; y: number; w: number; h: number }
/**
 * How far up each plate is moved so that none covers another, in the order given (the farthest first: the nearer ones
 * give way). A plate is moved above every one already placed that it would cover, `gap` pixels clear; none is dropped.
 */
export function stackPlates(boxes: PlateBox[], gap = 3): number[] {
  const placed: PlateBox[] = [];
  return boxes.map((b) => {
    let y = b.y;
    for (let moved = true; moved;) {
      moved = false;
      for (const p of placed) {
        if (b.x < p.x + p.w && p.x < b.x + b.w && y < p.y + p.h && p.y < y + b.h) { y = p.y - b.h - gap; moved = true; }
      }
    }
    placed.push({ ...b, y });
    return b.y - y;
  });
}
