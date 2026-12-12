import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import { connectBridge, eventReader, portOf, DEFAULT_PORT } from '../dev.fleex.deck.sdPlugin/bin/bridge-client.js';

/* the real bridge of the desktop shell: both ends of the line as they ship */
const { startStreamDeckBridge } = createRequire(import.meta.url)('../../desktop/src/streamDeckBridge.js');
const PNG = 'data:image/png;base64,AAAA';

/** What the line said, and a way to wait for it to say something that matches. */
function watch() {
  const states = [], links = [], waiting = [];
  const check = () => { for (const w of [...waiting]) if (w.test()) { waiting.splice(waiting.indexOf(w), 1); w.resolve(); } };
  return {
    states, links,
    onState: (keys) => { states.push(keys); check(); },
    onLink: (up) => { links.push(up); check(); },
    until: (test) => (test() ? Promise.resolve() : new Promise((resolve) => waiting.push({ test, resolve }))),
  };
}

describe('portOf', () => {
  it('reads the port of the settings, the default when there is none worth the name', () => {
    expect(portOf({ port: 58700 })).toBe(58700);
    expect(portOf({ port: '58700' })).toBe(58700);
    for (const s of [undefined, {}, { port: 80 }, { port: 'x' }, { port: 99999 }]) expect(portOf(s)).toBe(DEFAULT_PORT);
  });
});

describe('eventReader', () => {
  it('gives the data of each event once whole, whatever the pieces, and skips what is no event', () => {
    const r = eventReader();
    expect(r.push('event: state\ndata: {"a"')).toEqual([]);
    expect(r.push(':1}\n\n: still here\n\nevent: state\ndata: 2\n\n')).toEqual(['{"a":1}', '2']);
  });
});

describe('the line to the bridge', () => {
  let bridge = null, line = null;
  afterEach(async () => { line?.close(); line = null; await bridge?.close(); bridge = null; });

  it('hears what the keys show: nothing at first, then each change', async () => {
    bridge = await startStreamDeckBridge({ port: 0, onPress: () => {} });
    const w = watch();
    line = connectBridge({ port: bridge.port, onState: w.onState, onLink: w.onLink });
    await w.until(() => w.states.length === 1);
    expect(w.links).toEqual([true]);
    expect(w.states[0]).toBeNull();
    bridge.publish({ keys: [PNG] });
    await w.until(() => w.states.length === 2);
    expect(w.states[1]).toHaveLength(15);
    expect(w.states[1][0]).toBe(PNG);
  });

  it('hears a deck of fifteen full-size images whole', async () => {
    bridge = await startStreamDeckBridge({ port: 0, onPress: () => {} });
    const w = watch(), big = `data:image/png;base64,${'A'.repeat(12000)}`;
    line = connectBridge({ port: bridge.port, onState: w.onState });
    await w.until(() => w.states.length === 1);
    bridge.publish({ keys: Array.from({ length: 15 }, () => big) });
    await w.until(() => w.states.length === 2);
    expect(w.states[1].every((k) => k === big)).toBe(true);
  });

  it('tells the window a key was pressed, and says whether it heard', async () => {
    const pressed = [];
    bridge = await startStreamDeckBridge({ port: 0, onPress: (slot) => pressed.push(slot) });
    const w = watch();
    line = connectBridge({ port: bridge.port, onState: w.onState });
    await w.until(() => w.states.length === 1);
    expect(await line.press(9)).toBe(true);
    expect(pressed).toEqual([9]);
    expect(await line.press(99)).toBe(false);
  });

  it('puts the keys at rest when the window goes, and finds it again when it comes back', async () => {
    bridge = await startStreamDeckBridge({ port: 0, onPress: () => {} });
    const port = bridge.port, w = watch();
    line = connectBridge({ port, onState: w.onState, onLink: w.onLink, retryMs: 40 });
    await w.until(() => w.links.length === 1);
    bridge.publish({ keys: [PNG] });
    await w.until(() => w.states.length === 2);

    await bridge.close(); bridge = null;
    await w.until(() => w.links.length === 2);
    expect(w.links).toEqual([true, false]);
    expect(w.states.at(-1)).toBeNull();
    expect(await line.press(1)).toBe(false);

    bridge = await startStreamDeckBridge({ port, onPress: () => {} });
    await w.until(() => w.links.length === 3);
    expect(w.links.at(-1)).toBe(true);
  });

  it('keeps trying while no window is there, and stops when closed', async () => {
    const w = watch();
    line = connectBridge({ port: 1, onState: w.onState, onLink: w.onLink, retryMs: 20 });
    await new Promise((r) => setTimeout(r, 90));
    expect(w.links).toEqual([]);
    expect(await line.press(0)).toBe(false);
  });
});
