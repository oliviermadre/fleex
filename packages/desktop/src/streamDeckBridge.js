// Stream Deck bridge — the desktop shell's side of `fleex start --desktop --with-stream-deck`.
//
// A small HTTP server on the loopback interface, which the Stream Deck plugin (packages/streamdeck) connects to:
//
//   GET  /events   a stream of server-sent events: `state`, what each of the fifteen keys shows (as the page drew
//                  them), sent on connection and on every change;
//   POST /press    { "slot": 0..14 } — a key was pressed;
//   GET  /health   who answers on this port.
//
// The bridge holds nothing of its own but the last state the page published: the page decides what the keys show and
// what a press does. Nothing here needs Electron, so it is tested as plain Node (`streamDeckBridge.test.js`).

const http = require('http');

const DEFAULT_PORT = 58612;
const SLOTS = 15;
/** The header a press must carry: a web page cannot set it on a cross-origin request without a preflight we never grant. */
const PRESS_HEADER = 'x-fleex-deck';
const HEARTBEAT_MS = 15000;
const MAX_BODY = 4096;

/** The port asked for (`FLEEX_STREAM_DECK_PORT`), or null when the bridge is off or the value is not a usable port. */
function parsePort(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : null;
}

/** Only ourselves by name: a request that reached us under another host name came through a DNS trick. */
function localHost(host) {
  if (!host) return false;
  const name = host.replace(/:\d+$/, '');
  return name === '127.0.0.1' || name === 'localhost' || name === '[::1]';
}

/** The keys as the page sent them, held to what the plugin expects: fifteen entries, each an image (a data URL) or null. */
function cleanState(state) {
  if (!state || !Array.isArray(state.keys)) return null;
  const keys = Array.from({ length: SLOTS }, (_, i) => {
    const k = state.keys[i];
    return typeof k === 'string' && k.startsWith('data:image/') ? k : null;
  });
  return { keys };
}

/**
 * Start the bridge. `onPress(slot)` is called for every key pressed on the deck; `publish(state)` sends what the keys
 * show (null: the page has nothing to show, the plugin puts its keys to rest). Resolves once the port is held, and
 * rejects when it cannot be (taken by another Fleex window, say).
 */
function startStreamDeckBridge({ port = DEFAULT_PORT, onPress, log = () => {} }) {
  const clients = new Set();
  let state = null;

  const frame = () => `event: state\ndata: ${JSON.stringify(state ?? { keys: null })}\n\n`;

  const server = http.createServer((req, res) => {
    if (!localHost(req.headers.host)) { res.writeHead(403).end(); return; }
    const url = (req.url || '').split('?')[0];

    if (req.method === 'GET' && url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, app: 'fleex-stream-deck', decks: clients.size, live: !!state }));
      return;
    }

    if (req.method === 'GET' && url === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(frame());
      clients.add(res);
      log(`deck connected (${clients.size})`);
      req.on('close', () => { clients.delete(res); log(`deck gone (${clients.size})`); });
      return;
    }

    if (req.method === 'POST' && url === '/press') {
      if (req.headers[PRESS_HEADER] !== '1' || req.headers.origin) { res.writeHead(403).end(); return; }
      let body = '';
      req.on('data', (chunk) => { body += chunk; if (body.length > MAX_BODY) req.destroy(); });
      req.on('end', () => {
        let slot = -1;
        try { slot = JSON.parse(body).slot; } catch { /* not ours */ }
        if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) { res.writeHead(400).end(); return; }
        try { onPress(slot); } catch (err) { log(`press failed: ${err && err.message}`); }
        res.writeHead(204).end();
      });
      return;
    }

    res.writeHead(404).end();
  });

  const heartbeat = setInterval(() => { for (const res of clients) res.write(': still here\n\n'); }, HEARTBEAT_MS);
  heartbeat.unref?.();

  const bridge = {
    port,
    /** What the keys show now; null puts them to rest. */
    publish(next) {
      state = cleanState(next);
      const data = frame();
      for (const res of clients) res.write(data);
    },
    get decks() { return clients.size; },
    close() {
      clearInterval(heartbeat);
      for (const res of clients) res.end();
      clients.clear();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      server.on('error', (err) => log(`bridge error: ${err.message}`));
      bridge.port = server.address().port;
      resolve(bridge);
    });
  });
}

module.exports = { startStreamDeckBridge, parsePort, cleanState, DEFAULT_PORT, SLOTS, PRESS_HEADER };
