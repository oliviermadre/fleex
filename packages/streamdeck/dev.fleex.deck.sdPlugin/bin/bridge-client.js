// The plugin's line to a Fleex desktop window started with `--with-stream-deck`: its bridge on the loopback
// interface (packages/desktop/src/streamDeckBridge.js). The keys' images come as a stream of events; a key pressed
// goes back as a POST. The window may not be there, or may come and go: the line is tried again until it holds.

import http from 'node:http';

export const DEFAULT_PORT = 58612;
const RETRY_MS = 2000;
/** The bridge says it is still there every 15s: three of those missed, and the line is taken for dead. */
const SILENCE_MS = 45000;

/** The port in the plugin's settings, or the default when it is none. */
export function portOf(settings) {
  const n = Number(settings?.port);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : DEFAULT_PORT;
}

/** Reads server-sent events out of what arrives: `push(text)` gives the `data` of each event now whole. */
export function eventReader() {
  let buf = '';
  return {
    push(text) {
      buf += text;
      const out = [];
      for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
        const data = buf.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        buf = buf.slice(i + 2);
        if (data) out.push(data);
      }
      return out;
    },
  };
}

/**
 * Hold the line to the bridge on `port`. `onState(keys)` is called with the fifteen images (data URLs, null for a
 * key at rest) each time they change, and with null when there is nothing to show (no window, or its page has gone).
 * `onLink(up)` says when the line comes up and goes down. Returns `{ press(slot), close() }`.
 */
export function connectBridge({ port, onState, onLink = () => {}, retryMs = RETRY_MS, host = '127.0.0.1' }) {
  let closed = false, req = null, retry = null, silence = null, up = false;

  const down = () => {
    clearTimeout(silence);
    if (up) { up = false; onLink(false); onState(null); }
    if (closed || retry) return;
    retry = setTimeout(() => { retry = null; open(); }, retryMs);
  };
  const heard = () => { clearTimeout(silence); silence = setTimeout(() => req?.destroy(), SILENCE_MS); };

  function open() {
    if (closed) return;
    const mine = http.get({ host, port, path: '/events', headers: { Accept: 'text/event-stream' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); mine.destroy(); return; }
      up = true; onLink(true); heard();
      const reader = eventReader();
      res.setEncoding('utf8');
      res.on('data', (text) => {
        heard();
        for (const data of reader.push(text)) {
          try { const state = JSON.parse(data); onState(Array.isArray(state.keys) ? state.keys : null); } catch { /* not a state: nothing to show for it */ }
        }
      });
    });
    req = mine;
    mine.on('error', () => {});
    mine.on('close', () => { if (req === mine) down(); });
  }
  open();

  return {
    /** Tell the window a key was pressed; resolves to whether it heard. */
    press(slot) {
      return new Promise((resolve) => {
        const body = JSON.stringify({ slot });
        const post = http.request({ host, port, path: '/press', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Fleex-Deck': '1' } }, (res) => { res.resume(); resolve(res.statusCode === 204); });
        post.on('error', () => resolve(false));
        post.setTimeout(3000, () => post.destroy());
        post.end(body);
      });
    },
    close() { closed = true; clearTimeout(retry); clearTimeout(silence); req?.destroy(); },
  };
}
