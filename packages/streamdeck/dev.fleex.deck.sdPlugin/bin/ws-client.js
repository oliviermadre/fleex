// A WebSocket client, as much of one as talking to the Stream Deck app takes: text messages both ways, ping answered,
// close answered. Node's own (`http`, `crypto`) and nothing else: the plugin ships as it is written, with no build
// and nothing to install (the Node the Stream Deck app runs plugins with has no WebSocket of its own before 22).

import http from 'node:http';
import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const OP = { CONT: 0, TEXT: 1, BINARY: 2, CLOSE: 8, PING: 9, PONG: 10 };

/** A frame, whole (FIN set). A client masks what it sends; a server does not. */
export function encodeFrame(opcode, payload = Buffer.alloc(0), mask = true) {
  const len = payload.length;
  const head = len < 126 ? Buffer.alloc(2) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  head[0] = 0x80 | opcode;
  if (len < 126) head[1] = len;
  else if (len < 65536) { head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  if (!mask) return Buffer.concat([head, payload]);
  head[1] |= 0x80;
  const key = crypto.randomBytes(4), body = Buffer.alloc(len);
  for (let i = 0; i < len; i++) body[i] = payload[i] ^ key[i & 3];
  return Buffer.concat([head, key, body]);
}

/**
 * Reads frames out of what arrives, in any number of pieces: `push(chunk)` gives the frames now whole, each
 * `{ fin, opcode, payload }` with its payload unmasked.
 */
export function frameReader() {
  let buf = Buffer.alloc(0);
  return {
    push(chunk) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      const out = [];
      for (;;) {
        if (buf.length < 2) break;
        const masked = !!(buf[1] & 0x80);
        let len = buf[1] & 0x7f, at = 2;
        if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); at = 4; }
        else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); at = 10; }
        const total = at + (masked ? 4 : 0) + len;
        if (buf.length < total) break;
        let payload = buf.subarray(total - len, total);
        if (masked) {
          const key = buf.subarray(at, at + 4);
          payload = Buffer.from(payload);
          for (let i = 0; i < len; i++) payload[i] ^= key[i & 3];
        }
        out.push({ fin: !!(buf[0] & 0x80), opcode: buf[0] & 0x0f, payload });
        buf = buf.subarray(total);
      }
      return out;
    },
  };
}

export const acceptKey = (key) => crypto.createHash('sha1').update(key + GUID).digest('base64');

/**
 * Connect to `ws://host:port/`. `onOpen()`, `onMessage(text)`, then `onClose(reason)` once, whatever ended it (the
 * other side, the network, a handshake refused). Returns `{ send(text), close() }`; what is sent before it is open, or
 * after it is closed, is dropped.
 */
export function connectWebSocket({ host = '127.0.0.1', port, onOpen = () => {}, onMessage = () => {}, onClose = () => {} }) {
  let socket = null, closed = false;
  const end = (reason) => { if (closed) return; closed = true; socket?.destroy(); onClose(reason); };
  const key = crypto.randomBytes(16).toString('base64');
  const req = http.request({ host, port, path: '/', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key } });
  req.on('error', (err) => end(err.message));
  req.on('response', (res) => { res.resume(); end(`not a WebSocket (HTTP ${res.statusCode})`); });
  req.on('upgrade', (res, sock, head) => {
    if (res.headers['sec-websocket-accept'] !== acceptKey(key)) { sock.destroy(); end('handshake refused'); return; }
    socket = sock;
    const reader = frameReader();
    let parts = [];
    const take = (chunk) => {
      for (const f of reader.push(chunk)) {
        if (f.opcode === OP.PING) socket.write(encodeFrame(OP.PONG, f.payload));
        else if (f.opcode === OP.CLOSE) { socket.write(encodeFrame(OP.CLOSE, f.payload.subarray(0, 2))); end('closed by the other side'); return; }
        else if (f.opcode === OP.TEXT || f.opcode === OP.CONT) {
          /* a message may come in several frames: it is whole at the one that says so */
          parts.push(f.payload);
          if (f.fin) { const text = Buffer.concat(parts).toString('utf8'); parts = []; onMessage(text); }
        }
      }
    };
    socket.on('data', take);
    socket.on('error', (err) => end(err.message));
    socket.on('close', () => end('connection lost'));
    onOpen();
    if (head?.length) take(head);
  });
  req.end();
  return {
    send(text) { if (socket && !closed) socket.write(encodeFrame(OP.TEXT, Buffer.from(text, 'utf8'))); },
    close() { if (socket && !closed) socket.write(encodeFrame(OP.CLOSE)); end('closed'); },
  };
}
