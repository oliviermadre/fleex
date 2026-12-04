import { describe, it, expect } from 'vitest';
import { cleanName, DuplicateNameError, freeName, namePrompt, withUniqueNames } from '../../src/factory/station-names.js';
import type { FactoryLayout, MachineSpec, StationSpec } from '../../src/factory/types.js';

const station = (id: string, name: string, over: Partial<StationSpec> = {}): MachineSpec => ({ id, kind: 'station', x: 0, y: 0, w: 5, h: 4, name, exec: 'agent', ref: 'builder', outcomes: ['ok'], cap: 8, ...over });
const zone = (id: string, name: string): MachineSpec => ({ id, kind: 'zone', x: 0, y: 0, w: 2, h: 2, name, release: 'manual' } as MachineSpec);
const layout = (...machines: MachineSpec[]): FactoryLayout => ({ w: 0, h: 0, machines });
const names = (l: FactoryLayout) => l.machines.map((m) => m.name);

describe('freeName', () => {
  it('keeps a free name, and counts from 2 past a taken one', () => {
    expect(freeName(' Build ', new Set())).toBe('Build');
    expect(freeName('Build', new Set(['build']))).toBe('Build 2');
    expect(freeName('Build 2', new Set(['build', 'build 2']))).toBe('Build 3');
  });
});

describe('withUniqueNames', () => {
  it('lets a floor built before the rule be saved as it is, moved and resized', () => {
    const before = layout(station('a', 'Dev'), station('b', 'dev '), zone('z', 'Dev'));
    const after = layout(station('a', 'Dev', { x: 9, w: 7 }), station('b', 'dev '), zone('z', 'Dev'), zone('z2', 'Dev'));
    expect(names(withUniqueNames(after, before))).toEqual(['Dev', 'dev ', 'Dev', 'Dev']);
  });

  it('refuses a change to a station that shares its name, until it has one of its own', () => {
    const before = layout(station('a', 'Dev'), station('b', 'Dev'), station('c', 'QA'));
    expect(() => withUniqueNames(layout(station('a', 'Dev', { ref: 'other' }), station('b', 'Dev'), station('c', 'QA')), before)).toThrow(DuplicateNameError);
    expect(() => withUniqueNames(layout(station('a', 'Dev', { ref: 'other' }), station('b', 'Dev'), station('c', 'QA')), before)).toThrow(/on this floor.*"Dev"/);
    /* the one that does not share its name is free to change */
    expect(() => withUniqueNames(layout(station('a', 'Dev'), station('b', 'Dev'), station('c', 'QA', { ref: 'other' })), before)).not.toThrow();
    /* renamed, with the change it was refused: both pass, and its twin is alone of its name from then on */
    const fixed = withUniqueNames(layout(station('a', 'Dev front', { ref: 'other' }), station('b', 'Dev'), station('c', 'QA')), before);
    expect(() => withUniqueNames(layout(station('a', 'Dev front'), station('b', 'Dev', { ref: 'x' }), station('c', 'QA')), fixed)).not.toThrow();
  });

  it('refuses to rename a station to the name of another, on its floor or on another one', () => {
    const before = layout(station('a', 'Dev'), station('c', 'QA'));
    expect(() => withUniqueNames(layout(station('a', 'qa'), station('c', 'QA')), before)).toThrow(/on this floor/);
    expect(() => withUniqueNames(layout(station('a', 'Review'), station('c', 'QA')), before, new Map([['review', 'Delivery']]))).toThrow(/on the floor "Delivery"/);
  });

  it('gives the next free name to a station that comes new under a name taken, here or on another floor', () => {
    const before = layout(station('a', 'Dev'));
    expect(names(withUniqueNames(layout(station('a', 'Dev'), station('n1', 'Dev'), station('n2', 'Dev'), station('n3', 'Review'), station('n4', '')), before, new Map([['review', 'Delivery'], ['dev 2', 'Delivery']]))))
      .toEqual(['Dev', 'Dev 3', 'Dev 4', 'Review 2', '']);
    /* two new ones of a name no one has: one keeps it */
    expect(names(withUniqueNames(layout(station('n1', 'Spec'), station('n2', 'Spec')), layout()))).toEqual(['Spec 2', 'Spec']);
  });
});

describe('a name asked of a model', () => {
  it('tells the model what the station is, runs and must not be called', () => {
    const p = namePrompt(station('a', 'Station', { prompt: 'Trouve la cause racine du bug.', outcomes: ['found', 'unclear'] }) as StationSpec, ['Triage', 'Fix']);
    expect(p).toContain('Type: agent');
    expect(p).toContain('Persona: builder');
    expect(p).toContain('Tickets leave it as: found, unclear');
    expect(p).toContain('<instructions>\nTrouve la cause racine du bug.\n</instructions>');
    expect(p).toContain('<names_taken>\nTriage\nFix\n</names_taken>');
    expect(namePrompt(station('g', '', { exec: 'human_gate', ref: undefined }) as StationSpec, [])).toContain('Type: human gate');
  });

  it('keeps the name alone of an answer', () => {
    expect(cleanName('<name>Root cause</name>')).toBe('Root cause');
    expect(cleanName('<name>« Cause racine ».</name>\nBecause…')).toBe('Cause racine');
    expect(cleanName('"Visual QA"\nsecond line')).toBe('Visual QA');
    expect(cleanName('<name>  </name>')).toBe('');
    expect(cleanName(`<name>${'x'.repeat(60)}</name>`)).toHaveLength(40);
  });
});
