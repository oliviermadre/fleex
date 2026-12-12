import { describe, it, expect, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeApp } from './fake-app.js';
import { pageFolder, profileFiles } from '../scripts/make-profile.mjs';

const { startStreamDeckBridge } = createRequire(import.meta.url)('../../desktop/src/streamDeckBridge.js');
const here = path.dirname(fileURLToPath(import.meta.url)), PLUGIN = path.join(here, '..', 'dev.fleex.deck.sdPlugin');
const KEY = 'dev.fleex.deck.key', PNG = (n) => `data:image/png;base64,${n}`;

describe('the plugin, started as the Stream Deck app starts it, between that app and a Fleex window\'s bridge', () => {
  let app = null, bridge = null, child = null;
  afterEach(async () => { child?.kill(); child = null; await app?.close(); app = null; await bridge?.close(); bridge = null; });

  const start = async (onPress = () => {}) => {
    app = await startFakeApp();
    bridge = await startStreamDeckBridge({ port: 0, onPress });
    child = spawn(process.execPath, [path.join(PLUGIN, 'bin/plugin.js'), '-port', String(app.port), '-pluginUUID', 'PLUGIN-1', '-registerEvent', 'registerPlugin', '-info', '{}'], { stdio: 'ignore' });
    expect(await app.next((m) => m.event === 'registerPlugin', true)).toEqual({ event: 'registerPlugin', uuid: 'PLUGIN-1' });
    expect(await app.next((m) => m.event === 'getGlobalSettings', true)).toEqual({ event: 'getGlobalSettings', context: 'PLUGIN-1' });
    /* the settings name the port of the bridge */
    app.say({ event: 'didReceiveGlobalSettings', payload: { settings: { port: bridge.port } } });
  };

  it('registers, connects to Fleex on the port of its settings, draws the keys and passes presses on', async () => {
    const pressed = [];
    let wake = null;
    await start((slot) => { pressed.push(slot); wake?.(); });
    await app.next((m) => m.event === 'logMessage' && /connected/.test(m.payload.message), true);

    app.say({ event: 'willAppear', action: KEY, context: 'K6', device: 'D1', payload: { coordinates: { column: 1, row: 1 } } });
    expect(await app.next((m) => m.event === 'setImage' && m.context === 'K6', true)).toEqual({ event: 'setImage', context: 'K6', payload: { target: 0 } });

    bridge.publish({ keys: Array.from({ length: 15 }, (_, i) => PNG(i)) });
    expect(await app.next((m) => m.event === 'setImage' && m.payload.image === PNG(6))).toMatchObject({ context: 'K6' });

    app.say({ event: 'keyDown', action: KEY, context: 'K6', device: 'D1', payload: { coordinates: { column: 1, row: 1 } } });
    await new Promise((r) => { wake = r; });
    expect(pressed).toEqual([6]);

    /* the window's page goes: the key rests again */
    bridge.publish(null);
    expect(await app.next((m) => m.event === 'setImage' && m.context === 'K6' && !m.payload.image)).toBeTruthy();
  });

  it('shows an alert on a key pressed while no Fleex window answers', async () => {
    await start();
    await app.next((m) => m.event === 'logMessage' && /connected/.test(m.payload.message), true);
    app.say({ event: 'willAppear', action: KEY, context: 'K0', device: 'D1', payload: { coordinates: { column: 0, row: 0 } } });
    await bridge.close(); bridge = null;
    await app.next((m) => m.event === 'logMessage' && /gone/.test(m.payload.message), true);
    app.say({ event: 'keyDown', action: KEY, context: 'K0', device: 'D1', payload: { coordinates: { column: 0, row: 0 } } });
    expect(await app.next((m) => m.event === 'showAlert')).toEqual({ event: 'showAlert', context: 'K0' });
  });

  it('says in a key\'s settings how the line to Fleex is, and switches to the Fleex profile when asked there', async () => {
    await start();
    await app.next((m) => m.event === 'logMessage' && /connected/.test(m.payload.message), true);
    app.say({ event: 'willAppear', action: KEY, context: 'K0', device: 'D1', payload: { coordinates: { column: 0, row: 0 } } });
    app.say({ event: 'propertyInspectorDidAppear', action: KEY, context: 'K0', device: 'D1' });
    expect(await app.next((m) => m.event === 'sendToPropertyInspector')).toMatchObject({ context: 'K0', payload: { linked: true, port: bridge.port } });
    app.say({ event: 'sendToPlugin', action: KEY, context: 'K0', payload: { type: 'profile' } });
    expect(await app.next((m) => m.event === 'switchToProfile')).toEqual({ event: 'switchToProfile', context: 'PLUGIN-1', device: 'D1', payload: { profile: 'Fleex' } });
  });

  it('ends when the Stream Deck app goes away', async () => {
    await start();
    const gone = new Promise((r) => child.on('exit', r));
    await app.close(); app = null;
    await gone;
  });
});

describe('the profile shipped with the plugin', () => {
  it('names a page\'s folder as the Stream Deck app does', () => {
    expect(pageFolder('b22efbb6-20d8-4c72-9609-edad1d93aaa8')).toBe('M8NFNDH0R16755G9TMMHR4TAL0Z');
  });
  it('has the Fleex key on each of the fifteen keys of a deck of five by three', () => {
    const page = JSON.parse(profileFiles().at(-1)[1]), actions = page.Controllers[0].Actions;
    expect(Object.keys(actions).sort()).toEqual(['0,0', '0,1', '0,2', '1,0', '1,1', '1,2', '2,0', '2,1', '2,2', '3,0', '3,1', '3,2', '4,0', '4,1', '4,2']);
    expect(Object.values(actions).every((a) => a.UUID === KEY)).toBe(true);
  });
});
