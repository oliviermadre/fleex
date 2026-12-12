# Fleex on a Stream Deck

The Factory's command card is a grid of five keys by three; so is a Stream Deck. This plugin puts the one on the
other: each of the deck's fifteen keys shows what the Fleex desktop window draws for it, and a key pressed runs there.

```
Stream Deck app ── WebSocket ── plugin (this folder) ── HTTP, loopback ── Fleex desktop window ── IPC ── the page
                                 carries images one way,                  --with-stream-deck       draws the keys,
                                 presses the other                        (streamDeckBridge.js)    runs the presses
```

The page decides everything: what the keys show and what a press does (`packages/web/src/streamdeck`). The window
and the plugin only carry.

## What the keys show

- **The Factory on screen, its window in front** — its command card, key for key: the same commands at the same places as on the
  keyboard, in their colours, lit when a tool is in hand, dimmed when they cannot run (or while a dialog is open).
  Sub-menus open on the deck as they do on the card.
- **Anything else** (another page of Fleex, or the Fleex window not in front: another application has the focus) — the way back: `Factory` with the count
  of what waits for someone, `Next call` to go straight to the ticket that waited longest, what is running; then the
  places of the navigation. These keys bring the window to the front.
- **No Fleex window answering** — every key at rest (a dim bolt). A key pressed then shows the Stream Deck's alert.

## Set up

1. Link the plugin where the Stream Deck app looks for plugins, then quit and reopen the Stream Deck app:

   ```bash
   node packages/streamdeck/scripts/link.mjs        # --unlink takes it away
   ```

2. Put the keys on a deck of five by three: open `dev.fleex.deck.sdPlugin/Fleex.streamDeckProfile` (double-click: the
   Stream Deck app imports a profile with the fifteen keys in place), or drag the **Fleex key** action on each key by
   hand. A key is the slot of the grid it stands on: there is nothing to set on it.

3. Start Fleex with the bridge:

   ```bash
   fleex start --desktop --with-stream-deck                 # port 58612
   fleex start --desktop --with-stream-deck --sd-port 58700 # another port: set the same in a key's settings
   fleex desktop --with-stream-deck                         # a stack already running: only the window
   ```

   Without `--with-stream-deck` nothing of this exists in the window: no server, no IPC, no key drawn.

The port is the plugin's one setting (any key's settings show it, with whether a Fleex window answers on it). Two
Fleex windows cannot share a port: start the second with another `--sd-port`, or without the bridge.

## The line between the window and the plugin

On `127.0.0.1:<port>` only:

| | |
|---|---|
| `GET /events` | Server-sent events. `state`: `{ "keys": [15 × PNG data URL or null] }`, or `{ "keys": null }` when the page has nothing to show. Sent on connection and on every change. |
| `POST /press` | `{ "slot": 0..14 }`, row after row. Needs the header `X-Fleex-Deck: 1` and no `Origin`: a web page cannot press a key. |
| `GET /health` | `{ ok, app: "fleex-stream-deck", decks, live }` |

```bash
curl -N http://127.0.0.1:58612/events                                              # what the keys show
curl -X POST -H 'X-Fleex-Deck: 1' -d '{"slot":0}' http://127.0.0.1:58612/press     # press the first key
```

## The plugin

Plain JavaScript run by the Node of the Stream Deck app (20), with nothing to build and nothing to install — it
carries its own small WebSocket client for that (`bin/ws-client.js`).

- `bin/plugin.js` — started by the Stream Deck app; ties the two lines together.
- `bin/deck.js` — which key is which slot, what each shows, what a press does.
- `bin/bridge-client.js` — the line to the Fleex window, tried again until it holds.
- `ui/settings.html` — a key's settings: the port, the state of the line.
- `scripts/make-profile.mjs` — writes `Fleex.streamDeckProfile` again (when the grid or the action changes).

While working on it: the Stream Deck app reloads the plugin, linked or changed, without being restarted —
`open "streamdeck://plugins/restart/dev.fleex.deck"` — and writes what the plugin logs in
`~/Library/Logs/ElgatoStreamDeck/dev.fleex.deck0.log` (its own log, `StreamDeck.log` beside it, says why a plugin
that does not start stopped). In the manifest, `Nodejs.Debug` is passed to Node as it is: leave it out rather than
write `disabled`, which stops the plugin as it starts.

Tests: `bunx vitest run` here — the plugin is started as the Stream Deck app starts it, between a stand-in for that
app and the desktop window's real bridge.
