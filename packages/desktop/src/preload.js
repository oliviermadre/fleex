// Preload — desktop-only browser parity: focus-sensitive history shortcuts.
//
// `Cmd+←` / `Cmd+→` (macOS): when the focus is in an editable field / terminal,
// these keep their native edit meaning (start/end of line); otherwise they
// navigate back/forward. The primary shortcuts `Cmd+[` / `Cmd+]` (and `Alt+←/→`
// on Win/Linux) are wired as global menu accelerators in the main process and
// always navigate, regardless of focus.
//
// (Find-in-page / Cmd+F used to live here too but was removed — the native
// findInPage bar behaved poorly inside the SPA.)

const { ipcRenderer, contextBridge } = require('electron');

const isMac = process.platform === 'darwin';

// Inputs, textareas, selects (xterm and Monaco both focus a hidden textarea),
// and contenteditable regions are treated as editable so the arrow keys keep
// their start/end-of-line meaning there.
function isEditableTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

if (isMac) {
  window.addEventListener(
    'keydown',
    (e) => {
      const metaOnly = e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (!metaOnly) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      // In an editable context, keep the native start/end-of-line behaviour.
      if (isEditableTarget(document.activeElement)) return;
      e.preventDefault();
      ipcRenderer.send('fleex:navigate', e.key === 'ArrowLeft' ? 'back' : 'forward');
    },
    true,
  );
}

// ── Keep the macOS traffic lights centered as the user zooms ───────────────────
// The native buttons don't scale with page zoom, but the web titlebar does — so
// the main process needs to reposition them on every zoom change. Page zoom is
// reflected in `devicePixelRatio`, and a `matchMedia('(resolution: …)')` listener
// fires whenever it changes (zoom in/out, or moving to a different-DPI display).
// We re-arm the one-shot listener after each change and just poke main, which
// reads the authoritative zoom factor and recomputes the position.
if (isMac) {
  const notifyZoom = () => {
    ipcRenderer.send('fleex:zoom-changed');
    window
      .matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      .addEventListener('change', notifyZoom, { once: true });
  };
  notifyZoom();
}

// ── Ticket browser bridge ─────────────────────────────────────────────────────
// Its presence is also how the SPA knows it runs in the desktop shell.
contextBridge.exposeInMainWorld('fleexDesktop', {
  capture: (webContentsId, rect) => ipcRenderer.invoke('fleex:browser-capture', webContentsId, rect),
  onOpenTab: (cb) => {
    const handler = (_e, url) => cb(url);
    ipcRenderer.on('fleex:browser-open-tab', handler);
    return () => ipcRenderer.removeListener('fleex:browser-open-tab', handler);
  },
  // The window's display mode: 'windowed', or 'fullscreen' (kiosk: the window alone on the screen).
  display: {
    get: () => ipcRenderer.invoke('fleex:display-get'),
    set: (mode) => ipcRenderer.invoke('fleex:display-set', mode),
    onChange: (cb) => {
      const handler = (_e, mode) => cb(mode);
      ipcRenderer.on('fleex:display-changed', handler);
      return () => ipcRenderer.removeListener('fleex:display-changed', handler);
    },
  },
});

// ── Stream Deck bridge ────────────────────────────────────────────────────────
// Only with `--with-stream-deck`: without it the page finds no `fleexStreamDeck` and draws nothing for a deck.
if (process.argv.includes('--fleex-stream-deck')) {
  contextBridge.exposeInMainWorld('fleexStreamDeck', {
    /** What the fifteen keys show: `{ keys: (dataURL | null)[] }`, or null to put them to rest. */
    publish: (state) => ipcRenderer.send('fleex:sd-state', state),
    /** A key was pressed on the deck: its slot, 0 to 14. Returns the way to stop listening. */
    onPress: (cb) => {
      const handler = (_e, slot) => cb(slot);
      ipcRenderer.on('fleex:sd-press', handler);
      return () => ipcRenderer.removeListener('fleex:sd-press', handler);
    },
    /** The bridge has just come up: what the keys show is wanted again. Returns the way to stop listening. */
    onReady: (cb) => {
      const handler = () => cb();
      ipcRenderer.on('fleex:sd-ready', handler);
      return () => ipcRenderer.removeListener('fleex:sd-ready', handler);
    },
    /** Whether the Fleex window is the one in front (it has the focus), now. */
    isFront: () => ipcRenderer.invoke('fleex:sd-front'),
    /** The Fleex window came to the front, or another application or window took its place. Returns the way to stop listening. */
    onFront: (cb) => {
      const handler = (_e, front) => cb(!!front);
      ipcRenderer.on('fleex:sd-front', handler);
      return () => ipcRenderer.removeListener('fleex:sd-front', handler);
    },
    /** Bring the Fleex window to the front. */
    focusWindow: () => ipcRenderer.send('fleex:sd-focus'),
  });
}
