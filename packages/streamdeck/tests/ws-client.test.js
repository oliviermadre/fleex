import { describe, it, expect, afterEach } from 'vitest';
import { connectWebSocket, encodeFrame, frameReader, acceptKey, OP } from '../dev.fleex.deck.sdPlugin/bin/ws-client.js';
import { startFakeApp } from './fake-app.js';

describe('the frames', () => {
  it('writes the frames of the standard\'s own examples', () => {
    expect(encodeFrame(OP.TEXT, Buffer.from('Hello'), false)).toEqual(Buffer.from([0x81, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f]));
    expect(acceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  });
  it('reads the standard\'s masked example', () => {
    const [f] = frameReader().push(Buffer.from([0x81, 0x85, 0x37, 0xfa, 0x21, 0x3d, 0x7f, 0x9f, 0x4d, 0x51, 0x58]));
    expect(f).toMatchObject({ fin: true, opcode: OP.TEXT });
    expect(f.payload.toString()).toBe('Hello');
  });
  it('reads back what it wrote, masked or not, at every way a length is written', () => {
    for (const mask of [true, false]) for (const len of [0, 1, 125, 126, 127, 65535, 65536, 200000]) {
      const payload = Buffer.alloc(len, 'fleex');
      const [f, ...more] = frameReader().push(encodeFrame(OP.TEXT, payload, mask));
      expect(more).toHaveLength(0);
      expect(f.payload.equals(payload), `${mask} ${len}`).toBe(true);
    }
  });
  it('reads frames that arrive in pieces, and several in one piece', () => {
    const a = encodeFrame(OP.TEXT, Buffer.from('first'), false), b = encodeFrame(OP.TEXT, Buffer.alloc(300, 'x'), false);
    const all = Buffer.concat([a, b]), reader = frameReader(), out = [];
    for (let i = 0; i < all.length; i += 7) out.push(...reader.push(all.subarray(i, i + 7)));
    expect(out.map((f) => f.payload.length)).toEqual([5, 300]);
    expect(frameReader().push(all)).toHaveLength(2);
  });
});

describe('the connection', () => {
  let app = null, ws = null;
  afterEach(async () => { ws?.close(); ws = null; await app?.close(); app = null; });
  const open = (handlers = {}) => new Promise((resolve) => { ws = connectWebSocket({ port: app.port, ...handlers, onOpen: resolve }); });

  it('says things to the app and hears it, short and long', async () => {
    app = await startFakeApp();
    const heard = [];
    let wake = null;
    await open({ onMessage: (t) => { heard.push(t); wake?.(); } });
    ws.send(JSON.stringify({ event: 'hello', n: 1 }));
    expect(await app.next((m) => m.event === 'hello')).toEqual({ event: 'hello', n: 1 });
    const image = 'x'.repeat(90000);
    ws.send(JSON.stringify({ event: 'setImage', image }));
    expect((await app.next((m) => m.event === 'setImage')).image).toHaveLength(90000);
    app.say({ event: 'keyDown', title: 'é✓' });
    await new Promise((r) => { wake = r; });
    expect(JSON.parse(heard[0])).toEqual({ event: 'keyDown', title: 'é✓' });
  });

  it('puts back together a message sent in several frames, and answers a ping', async () => {
    app = await startFakeApp();
    const heard = [];
    let wake = null;
    await open({ onMessage: (t) => { heard.push(t); wake?.(); } });
    const first = encodeFrame(OP.TEXT, Buffer.from('{"event":'), false), last = encodeFrame(OP.CONT, Buffer.from('"split"}'), false);
    first[0] &= 0x7f;   /* not the last frame of its message */
    app.raw(first); app.raw(encodeFrame(OP.PING, Buffer.from('p'), false)); app.raw(last);
    await new Promise((r) => { wake = r; });
    expect(heard).toEqual(['{"event":"split"}']);
  });

  it('says so once when the app goes away', async () => {
    app = await startFakeApp();
    const closed = [];
    let wake = null;
    await open({ onClose: (why) => { closed.push(why); wake?.(); } });
    app.raw(encodeFrame(OP.CLOSE, Buffer.alloc(0), false));
    await new Promise((r) => { wake = r; });
    await new Promise((r) => setTimeout(r, 30));
    expect(closed).toHaveLength(1);
    ws.send('dropped');   /* nothing to throw at */
  });

  it('says so when nothing answers on the port', async () => {
    const reason = await new Promise((resolve) => { connectWebSocket({ port: 1, onClose: resolve }); });
    expect(reason).toBeTruthy();
  });
});
