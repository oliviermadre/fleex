/**
 * Windowed or full screen. In the desktop app, full screen is the window alone on the screen as a game is (kiosk:
 * no title bar, no dock), asked of the shell. In a browser it is the browser's own full screen of the page.
 * The mode is the window's, not a preference: it is read from it, and not kept from one launch to the next.
 */
import { useCallback, useEffect, useState } from 'react';
import type { DisplayMode } from '../../components/work/panel/browser/webview';

export type { DisplayMode };

const desktopDisplay = () => (typeof window !== 'undefined' ? window.fleexDesktop?.display : undefined);
const browserMode = (): DisplayMode => (typeof document !== 'undefined' && document.fullscreenElement ? 'fullscreen' : 'windowed');

export interface DisplayModeState {
  mode: DisplayMode;
  set(mode: DisplayMode): void;
  /** Who makes the screen full: the desktop shell, the browser, or no one (a desktop window not restarted since it could). */
  by: 'desktop' | 'browser' | null;
}

export function useDisplayMode(): DisplayModeState {
  const shell = desktopDisplay(), inDesktop = typeof window !== 'undefined' && !!window.fleexDesktop;
  const by: DisplayModeState['by'] = shell ? 'desktop' : inDesktop || typeof document === 'undefined' || !document.fullscreenEnabled ? null : 'browser';
  const [mode, setMode] = useState<DisplayMode>(() => (by === 'browser' ? browserMode() : 'windowed'));

  useEffect(() => {
    if (by === 'desktop' && shell) {
      let live = true;
      void shell.get().then((m) => { if (live) setMode(m); }).catch(() => { /* taken for windowed */ });
      const stop = shell.onChange(setMode);
      return () => { live = false; stop(); };
    }
    if (by === 'browser') {
      const on = () => setMode(browserMode());
      document.addEventListener('fullscreenchange', on);
      return () => document.removeEventListener('fullscreenchange', on);
    }
    return undefined;
  }, [by, shell]);

  const set = useCallback((next: DisplayMode) => {
    if (by === 'desktop' && shell) { void shell.set(next).then(setMode).catch(() => { /* the window says so if it changed */ }); return; }
    if (by !== 'browser') return;
    if (next === 'fullscreen') void document.documentElement.requestFullscreen().catch(() => { /* refused by the browser: stays windowed */ });
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* already out */ });
  }, [by, shell]);

  return { mode, set, by };
}
