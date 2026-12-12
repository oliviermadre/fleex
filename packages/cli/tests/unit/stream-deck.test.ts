import { describe, it, expect } from 'vitest';
import { Command } from 'commander';
import { addStreamDeckOptions, streamDeckPort, DEFAULT_STREAM_DECK_PORT } from '../../src/core/stream-deck.ts';

describe('the Stream Deck flags', () => {
  it('asks for no bridge unless told', () => {
    expect(streamDeckPort({})).toBeUndefined();
  });
  it('--with-stream-deck alone takes the plugin\'s default port', () => {
    expect(streamDeckPort({ withStreamDeck: true })).toBe(DEFAULT_STREAM_DECK_PORT);
  });
  it('--sd-port gives the port, and asks for the bridge by itself', () => {
    expect(streamDeckPort({ withStreamDeck: true, sdPort: '58700' })).toBe(58700);
    expect(streamDeckPort({ sdPort: '58700' })).toBe(58700);
  });
  it('refuses what is not a usable port', () => {
    for (const bad of ['abc', '80', '70000', '58612.5', '-1', '']) expect(() => streamDeckPort({ sdPort: bad }), bad).toThrow(/--sd-port/);
  });
  it('is read by commander under the names the code uses', () => {
    const cmd = new Command('start');
    addStreamDeckOptions(cmd);
    cmd.parse(['--with-stream-deck', '--sd-port', '58612'], { from: 'user' });
    expect(cmd.opts()).toEqual({ withStreamDeck: true, sdPort: '58612' });
  });
});
