// Fleex on a Stream Deck: the fifteen keys of a 5×3 deck show what a Fleex desktop window draws for them (the
// Factory's command card, or the way back to it), and a key pressed is run there. The plugin decides nothing: it
// carries images one way and presses the other (see ../../README.md).
//
// The Stream Deck app starts this file with: -port <n> -pluginUUID <id> -registerEvent <name> -info <json>.

import { connectWebSocket } from './ws-client.js';
import { connectBridge, portOf } from './bridge-client.js';
import { createDeck } from './deck.js';

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const appPort = Number(arg('-port')), uuid = arg('-pluginUUID'), registerEvent = arg('-registerEvent');
if (!appPort || !uuid || !registerEvent) { console.error('Started without the Stream Deck app\'s arguments.'); process.exit(1); }

let app = null, bridge = null, port = null, linked = false;
const inspectors = new Set();
/* what names no key is said in the plugin's own name: its settings, a log line, a profile to switch to */
const send = (message) => app?.send(JSON.stringify(message.context ? message : { ...message, context: uuid }));
const log = (message) => send({ event: 'logMessage', payload: { message } });
/* a key's settings show how the line to Fleex is, for as long as they are open */
const tell = (context) => send({ event: 'sendToPropertyInspector', context, action: 'dev.fleex.deck.key', payload: { linked, port } });

const deck = createDeck({
  send,
  press: (slot) => (bridge ? bridge.press(slot) : Promise.resolve(false)),
  onInspector: (context) => { inspectors.add(context); tell(context); },
});

/** Hold the line to the Fleex window on the port of the settings; another port, and the line is moved to it. */
function listenTo(next) {
  if (next === port && bridge) return;
  bridge?.close();
  port = next; linked = false;
  deck.show(null);
  bridge = connectBridge({
    port,
    onState: (keys) => deck.show(keys),
    onLink: (up) => { linked = up; log(`Fleex ${up ? 'connected' : 'gone'} on port ${port}`); for (const c of inspectors) tell(c); },
  });
  for (const c of inspectors) tell(c);
}

app = connectWebSocket({
  port: appPort,
  onOpen: () => {
    app.send(JSON.stringify({ event: registerEvent, uuid }));
    send({ event: 'getGlobalSettings' });
  },
  onMessage: (text) => {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg.event === 'didReceiveGlobalSettings') { listenTo(portOf(msg.payload?.settings)); return; }
    if (msg.event === 'propertyInspectorDidDisappear') { inspectors.delete(msg.context); return; }
    void deck.event(msg);
  },
  /* the Stream Deck app is gone: it starts the plugin again when it comes back */
  onClose: () => { bridge?.close(); process.exit(0); },
});
