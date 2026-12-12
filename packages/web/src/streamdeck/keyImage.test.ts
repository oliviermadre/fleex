import { describe, it, expect } from 'vitest';
import { emptyKeySvg, keySvg, labelPx, wrapLabel, KEY_PX } from './keyImage';
import { keyColours, resolveAll, SHARED_COLOURS } from './keyLook';
import { TONE_HUE, type Tone } from '../factory/menu';

const ICON = '<svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor"><path d="M4 12h16"></path></svg>';
const shared = resolveAll(SHARED_COLOURS, (e) => e);
const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');
const sound = (svg: string) => expect(parse(svg).querySelector('parsererror'), svg).toBeNull();

describe('wrapLabel', () => {
  it('keeps a short label, or a single word, on one line', () => {
    expect(wrapLabel('Build')).toEqual(['Build']);
    expect(wrapLabel('Go to')).toEqual(['Go to']);
    expect(wrapLabel('Instructions')).toEqual(['Instructions']);
  });
  it('breaks a longer one where its two lines are closest in length, and never cuts a word', () => {
    expect(wrapLabel('Release next')).toEqual(['Release', 'next']);
    expect(wrapLabel('Send to floor')).toEqual(['Send to', 'floor']);
    expect(wrapLabel('New floor above')).toEqual(['New floor', 'above']);
  });
});

describe('labelPx', () => {
  it('writes a long word smaller so that it fits across the key, down to a size still read', () => {
    expect(labelPx('Build')).toBe(22);
    expect(labelPx('Instructions')).toBeLessThan(22);
    expect(labelPx('x'.repeat(40))).toBe(14);
  });
});

describe('keySvg', () => {
  it('is a sound SVG of the size of a key, for every family, lit or not', () => {
    for (const tone of Object.keys(TONE_HUE) as Tone[]) for (const active of [false, true]) {
      const svg = keySvg({ label: 'Release next', icon: ICON, more: true, badge: '12' }, keyColours(tone, active), shared);
      sound(svg);
      const root = parse(svg).documentElement;
      expect(root.getAttribute('width')).toBe(String(KEY_PX));
      expect(root.querySelectorAll('text')).toHaveLength(3);
    }
  });
  it('writes the label whole, whatever it holds', () => {
    const svg = keySvg({ label: 'Q&A <now>', icon: ICON }, keyColours(), shared);
    sound(svg);
    expect([...parse(svg).querySelectorAll('text')].map((t) => t.textContent).join(' ')).toBe('Q&A <now>');
  });
  it('dims a disabled key, marks one that opens others, and shows a count', () => {
    const plain = keySvg({ label: 'Build', icon: ICON }, keyColours(), shared);
    expect(plain).not.toContain('opacity="0.35"');
    expect(keySvg({ label: 'Build', icon: ICON, disabled: true }, keyColours(), shared)).toContain('opacity="0.35"');
    expect(keySvg({ label: 'Build', icon: ICON, more: true }, keyColours(), shared).length).toBeGreaterThan(plain.length);
    expect(parse(keySvg({ label: 'Factory', icon: ICON, badge: '3' }, keyColours('go'), shared)).querySelectorAll('text')[1]!.textContent).toBe('3');
  });
  it('scales the icon from its own size', () => {
    const small = ICON.replace('width="24"', 'width="20"');
    expect(keySvg({ label: 'A', icon: ICON }, keyColours(), shared)).toContain('scale(2.6667)');
    expect(keySvg({ label: 'A', icon: small }, keyColours(), shared)).toContain('scale(3.2)');
  });
  it('differs between a key lit and the same unlit: what is sent again when a tool is taken', () => {
    expect(keySvg({ label: 'Move', icon: ICON }, keyColours('move', true), shared)).not.toBe(keySvg({ label: 'Move', icon: ICON }, keyColours('move', false), shared));
  });
});

describe('emptyKeySvg', () => {
  it('is a sound SVG with nothing written on it', () => {
    const svg = emptyKeySvg(shared);
    sound(svg);
    expect(parse(svg).querySelector('text')).toBeNull();
  });
});

describe('resolveAll', () => {
  it('asks for each colour but `transparent`, which is no colour to resolve', () => {
    const asked: string[] = [];
    const out = resolveAll(keyColours('go'), (e) => { asked.push(e); return `#${asked.length}`; });
    expect(out.border).toBe('transparent');
    expect(asked).not.toContain('transparent');
    expect(out.bg).toMatch(/^#\d$/);
  });
});
