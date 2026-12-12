// @vitest-environment node
import { describe, it, expect, afterEach, vi } from 'vitest';
import http from 'node:http';
// @ts-expect-error — plain CommonJS of the desktop shell (no types)
import * as bridgeModule from '../../../desktop/src/streamDeckBridge.js';

interface Bridge { port: number; decks: number; publish(state: unknown): void; close(): Promise<void> }
const { startStreamDeckBridge, parsePort, cleanState, DEFAULT_PORT } = bridgeModule as {
  startStreamDeckBridge(o: { port?: number; onPress(slot: number): void }): Promise<Bridge>;
  parsePort(v: unknown): number | null; cleanState(s: unknown): { keys: (string | null)[] } | null; DEFAULT_PORT: number;
};

const PNG = 'data:image/png;base64,AAAA';
let bridge: Bridge | null = null;
afterEach(async () => { await bridge?.close(); bridge = null; });

/** A request to the bridge, as the plugin makes it. */
function ask(port: number, method: string, path: string, body?: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let out = '';
      res.on('data', (c) => { out += c; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: out }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
/** The stream of events, and the states read from it so far. */
function listen(port: number): Promise<{ states: { keys: (string | null)[] | null }[]; next(): Promise<void>; stop(): void }> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/events' }, (res) => {
      const states: { keys: (string | null)[] | null }[] = [];
      let buf = '', wake: (() => void) | null = null;
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buf += chunk;
        for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
          const data = /^data: (.*)$/m.exec(buf.slice(0, i))?.[1];
          buf = buf.slice(i + 2);
          if (data) { states.push(JSON.parse(data)); wake?.(); wake = null; }
        }
      });
      const seen = () => states.length;
      resolve({ states, next: () => { const n = seen(); return new Promise<void>((r) => { if (seen() > n) r(); else wake = r; }); }, stop: () => req.destroy() });
    });
    req.on('error', reject);
  });
}

describe('parsePort', () => {
  it('takes a usable port and nothing else', () => {
    expect(parsePort('58612')).toBe(58612);
    expect(parsePort(DEFAULT_PORT)).toBe(58612);
    for (const off of [undefined, '', 'abc', '80', '70000', '1.5']) expect(parsePort(off), String(off)).toBeNull();
  });
});

describe('cleanState', () => {
  it('holds a state to fifteen keys, each an image or nothing', () => {
    expect(cleanState(null)).toBeNull();
    expect(cleanState({ keys: 'x' })).toBeNull();
    const out = cleanState({ keys: [PNG, 'javascript:alert(1)', 7, null] })!;
    expect(out.keys).toHaveLength(15);
    expect(out.keys.slice(0, 4)).toEqual([PNG, null, null, null]);
  });
});

describe('the Stream Deck bridge', () => {
  it('says who it is', async () => {
    bridge = await startStreamDeckBridge({ port: 0, onPress: () => {} });
    const res = await ask(bridge.port, 'GET', '/health');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, app: 'fleex-stream-deck', decks: 0, live: false });
  });

  it('tells a deck that connects what the keys show, then every change', async () => {
    bridge = await startStreamDeckBridge({ port: 0, onPress: () => {} });
    const first = await listen(bridge.port);
    if (!first.states.length) await first.next();
    expect(first.states[0]).toEqual({ keys: null });

    const drawn = first.next();
    bridge.publish({ keys: [PNG] });
    await drawn;
    expect(first.states[1]!.keys).toHaveLength(15);
    expect(first.states[1]!.keys![0]).toBe(PNG);

    /* a deck that connects later is told at once */
    const second = await listen(bridge.port);
    if (!second.states.length) await second.next();
    expect(second.states[0]!.keys![0]).toBe(PNG);
    expect(bridge.decks).toBe(2);

    const rest = first.next();
    bridge.publish(null);
    await rest;
    expect(first.states[2]).toEqual({ keys: null });
    first.stop(); second.stop();
  });

  it('passes a key pressed on to the page', async () => {
    const onPress = vi.fn();
    bridge = await startStreamDeckBridge({ port: 0, onPress });
    const res = await ask(bridge.port, 'POST', '/press', JSON.stringify({ slot: 7 }), { 'X-Fleex-Deck': '1', 'Content-Type': 'application/json' });
    expect(res.status).toBe(204);
    expect(onPress).toHaveBeenCalledWith(7);
  });

  it('refuses a press that is not the plugin\'s: no header (a web page cannot set it), an origin, a slot that is none', async () => {
    const onPress = vi.fn();
    bridge = await startStreamDeckBridge({ port: 0, onPress });
    const press = (body: string, headers: Record<string, string>) => ask(bridge!.port, 'POST', '/press', body, headers);
    expect((await press('{"slot":1}', {})).status).toBe(403);
    expect((await press('{"slot":1}', { 'X-Fleex-Deck': '1', Origin: 'https://example.com' })).status).toBe(403);
    expect((await press('{"slot":15}', { 'X-Fleex-Deck': '1' })).status).toBe(400);
    expect((await press('{"slot":"1"}', { 'X-Fleex-Deck': '1' })).status).toBe(400);
    expect((await press('nope', { 'X-Fleex-Deck': '1' })).status).toBe(400);
    expect((await ask(bridge.port, 'GET', '/health', undefined, { Host: 'evil.example' })).status).toBe(403);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('fails to start on a port already held, rather than answer for another window', async () => {
    bridge = await startStreamDeckBridge({ port: 0, onPress: () => {} });
    await expect(startStreamDeckBridge({ port: bridge.port, onPress: () => {} })).rejects.toThrow(/EADDRINUSE/);
  });
});
