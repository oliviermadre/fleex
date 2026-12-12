import type { Command } from 'commander';

/** The port the Stream Deck plugin (packages/streamdeck) connects to unless told another: the plugin's own default. */
export const DEFAULT_STREAM_DECK_PORT = 58612;

export interface StreamDeckOptions {
  /** `--with-stream-deck`: the desktop window starts the bridge the Stream Deck plugin connects to. */
  withStreamDeck?: boolean;
  /** `--sd-port <port>`: the port of that bridge. Given alone, it asks for the bridge too. */
  sdPort?: string;
}

/** The two flags, on every command that can open the desktop window. */
export function addStreamDeckOptions(cmd: Command): void {
  cmd.option('--with-stream-deck', 'With the desktop window: start the bridge the Stream Deck plugin connects to');
  cmd.option('--sd-port <port>', `Port of the Stream Deck bridge (default ${DEFAULT_STREAM_DECK_PORT}; implies --with-stream-deck)`);
}

/**
 * The port of the bridge to start, or undefined when none was asked for. Throws on a port that cannot be one: better
 * no window than a deck that never connects without a word.
 */
export function streamDeckPort(opts: StreamDeckOptions): number | undefined {
  if (opts.sdPort === undefined) return opts.withStreamDeck ? DEFAULT_STREAM_DECK_PORT : undefined;
  const port = Number(opts.sdPort);
  if (!/^\d+$/.test(opts.sdPort) || port < 1024 || port > 65535) throw new Error(`--sd-port must be a port between 1024 and 65535 (got "${opts.sdPort}").`);
  return port;
}
