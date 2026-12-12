// A stand-in for the Stream Deck app in the tests: a WebSocket server that takes one plugin, keeps what it says and
// can say things to it. Its frames are written with the plugin's own codec, the other way round (a server does not
// mask, a client does).

import http from 'node:http';
import { acceptKey, encodeFrame, frameReader, OP } from '../dev.fleex.deck.sdPlugin/bin/ws-client.js';

export function startFakeApp() {
  const received = [], waiting = [];
  let socket = null;
  const server = http.createServer();
  server.on('upgrade', (req, sock) => {
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(req.headers['sec-websocket-key'])}\r\n\r\n`);
    socket = sock;
    const reader = frameReader();
    sock.on('data', (chunk) => {
      for (const f of reader.push(chunk)) {
        if (f.opcode !== OP.TEXT) continue;
        const msg = JSON.parse(f.payload.toString('utf8'));
        received.push(msg);
        for (const w of [...waiting]) if (w.match(msg)) { waiting.splice(waiting.indexOf(w), 1); w.resolve(msg); }
      }
    });
    sock.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    port: server.address().port,
    received,
    /** Say something to the plugin. */
    say: (msg) => socket.write(encodeFrame(OP.TEXT, Buffer.from(JSON.stringify(msg)), false)),
    raw: (buf) => socket.write(buf),
    /** The next message of the plugin that matches (one already received counts when `past`). */
    next: (match, past = false) => {
      const had = past ? received.find(match) : undefined;
      return had ? Promise.resolve(had) : new Promise((r) => waiting.push({ match, resolve: r }));
    },
    close: () => new Promise((r) => { socket?.destroy(); server.close(() => r()); }),
  })));
}
