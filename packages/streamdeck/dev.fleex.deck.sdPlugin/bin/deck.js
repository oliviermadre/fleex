// What the plugin does with the Stream Deck app's events, apart from any connection: which key of the deck is which
// slot of Fleex's grid, what each shows, what a press does. `send(message)` goes to the Stream Deck app.

export const COLS = 5, ROWS = 3;
export const KEY_ACTION = 'dev.fleex.deck.key';
export const PROFILE = 'Fleex';

/** The slot of Fleex's grid a key stands for, by where it is on the device: row after row, five a row. -1 outside the grid. */
export function slotAt(coordinates) {
  const { column, row } = coordinates ?? {};
  return Number.isInteger(column) && Number.isInteger(row) && column >= 0 && column < COLS && row >= 0 && row < ROWS ? row * COLS + column : -1;
}

/**
 * `press(slot)` resolves to whether Fleex heard. `onInspector(context)` is called when a key's settings are opened,
 * to say there how the line to Fleex is.
 */
export function createDeck({ send, press, onInspector = () => {} }) {
  /** The keys on a device now, by the app's name for each: its slot, its device, the image last sent (null: none yet). */
  const keys = new Map();
  /** The fifteen images Fleex shows, or null: every key at rest. */
  let images = null;

  const paint = (context) => {
    const key = keys.get(context);
    if (!key) return;
    const image = (images && key.slot >= 0 && images[key.slot]) || '';
    if (key.shown === image) return;
    key.shown = image;
    /* no image: the key goes back to the one of its state in the manifest, the key at rest */
    send({ event: 'setImage', context, payload: { ...(image ? { image } : {}), target: 0 } });
  };

  return {
    /** What Fleex shows now (null: nothing). Only the keys whose image changed are sent again. */
    show(next) {
      images = Array.isArray(next) ? next : null;
      for (const context of keys.keys()) paint(context);
    },
    /** An event of the Stream Deck app. */
    async event(msg) {
      if (msg.action && msg.action !== KEY_ACTION) return;
      if (msg.event === 'willAppear') {
        keys.set(msg.context, { slot: msg.payload?.isInMultiAction ? -1 : slotAt(msg.payload?.coordinates), device: msg.device, shown: null });
        paint(msg.context);
      } else if (msg.event === 'willDisappear') {
        keys.delete(msg.context);
      } else if (msg.event === 'keyDown') {
        const key = keys.get(msg.context), slot = key ? key.slot : slotAt(msg.payload?.coordinates);
        /* a key outside the grid, or Fleex not there to hear: the key says so */
        if (slot < 0 || !(await press(slot))) send({ event: 'showAlert', context: msg.context });
      } else if (msg.event === 'propertyInspectorDidAppear') {
        onInspector(msg.context);
      } else if (msg.event === 'sendToPlugin' && msg.payload?.type === 'profile') {
        const device = keys.get(msg.context)?.device ?? msg.device;
        if (device) send({ event: 'switchToProfile', device, payload: { profile: PROFILE } });
      }
    },
    get size() { return keys.size; },
  };
}
