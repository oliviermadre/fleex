import { describe, it, expect, vi, beforeEach } from 'vitest';
import { commandName, commandsFor, matching, resetCommands, type CommandActs } from './talkCommands';

const acts = (): CommandActs & Record<string, ReturnType<typeof vi.fn>> => ({
  retry: vi.fn(async () => {}), setAside: vi.fn(async () => {}), release: vi.fn(async () => {}), star: vi.fn(async () => {}),
  giveBack: vi.fn(async () => {}), open: vi.fn(), newConversation: vi.fn(),
}) as never;
const tk = (over: object) => ({ kind: 'ticket' as const, ticketId: 't1', label: '#788', favorite: false, ...over });
const names = (t: Parameters<typeof commandsFor>[0]) => commandsFor(t).map((c) => c.name);

beforeEach(resetCommands);

describe('the commands of the talk line', () => {
  it('out of a zone with several arms, one release per arm, by its name or its letter', async () => {
    const exits = [{ id: 'r', letter: 'A', label: 'Go to Split' }, { id: 'u', letter: 'B', label: 'B' }], a = acts();
    const cmds = commandsFor(tk({ phase: 'zone', released: false, exits }));
    expect(cmds.map((c) => c.name).filter((n) => n.startsWith('release'))).toEqual(['release', 'release-go-to-split', 'release-b']);
    await cmds.find((c) => c.name === 'release-b')!.run(a);
    expect(a.release).toHaveBeenCalledWith('t1', 'u');
    expect(names(tk({ phase: 'zone', released: false, exits: exits.slice(0, 1) })).filter((n) => n.startsWith('release'))).toEqual(['release']);
    /* released by an arm picked by hand: it can be released again */
    expect(names(tk({ phase: 'zone', released: true, releasedTo: 'u', exits })).filter((n) => n.startsWith('release'))).toEqual(['release', 'release-go-to-split', 'release-b']);
    expect(names(tk({ phase: 'zone', released: true, exits })).filter((n) => n.startsWith('release'))).toEqual([]);
  });

  it('out of a zone that runs its agent on each ticket, says the agent runs first, never that it was released', async () => {
    const run = (t: object, name = 'release') => { const a = acts(); return { a, said: commandsFor(tk({ phase: 'zone', released: false, ...t })).find((c) => c.name === name)!.run(a) }; };
    let r = run({ agent: true });
    expect(await r.said).toBe("#788: its zone's agent runs on it first; it leaves once the agent is done");
    expect(r.a.release).toHaveBeenCalledWith('t1');
    const exits = [{ id: 'r', letter: 'A', label: 'A' }, { id: 'u', letter: 'B', label: 'B' }];
    r = run({ agent: true, exits }, 'release-b');
    expect(await r.said).toBe("#788: its zone's agent runs on it first; arm B takes it once the agent is done");
    expect(r.a.release).toHaveBeenCalledWith('t1', 'u');
    /* queued or running: nothing to do but say so */
    for (const s of ['open', 'running']) {
      r = run({ agent: true, releaseRun: s });
      expect(await r.said).toBe('#788: its agent is already running; it leaves once the agent is done');
      expect(r.a.release).not.toHaveBeenCalled();
    }
    /* failed: a Release is a Retry */
    r = run({ agent: true, releaseRun: 'failed' });
    expect(await r.said).toBe("#788: its zone's agent runs on it again, from its first try");
    expect(r.a.release).toHaveBeenCalledWith('t1');
    /* no agent: as before */
    expect(await run({}).said).toBe('#788: released');
  });

  it('offers what makes sense where the ticket stands', () => {
    expect(names(tk({ phase: 'question' }))).toEqual(['run', 'open', 'star', 'giveback']);
    expect(names(tk({ phase: 'running', canAside: true }))).toEqual(['stop', 'open', 'star', 'giveback']);
    expect(names(tk({ phase: 'zone', released: false, favorite: true }))).toEqual(['release', 'open', 'unstar', 'giveback']);
    expect(names(tk({ phase: 'review', favorite: null }))).toEqual(['open', 'giveback']);              // a gate's decision stays on its buttons
    expect(names({ kind: 'assistant' })).toEqual(['new']);
  });

  it('does what it says, and asks twice before giving a ticket back', async () => {
    const a = acts(), list = commandsFor(tk({ phase: 'failed' }));
    expect(await list.find((c) => c.name === 'run')!.run(a)).toBe('#788: its station runs again');
    expect(a.retry).toHaveBeenCalledWith('t1');
    const give = list.find((c) => c.name === 'giveback')!;
    expect(await give.run(a)).toContain('type /giveback again');
    expect(a.giveBack).not.toHaveBeenCalled();
    expect(await give.run(a)).toBe('#788: given back, out of the Factory');
    expect(a.giveBack).toHaveBeenCalledWith('t1');
  });

  it('reads a slash and lists what starts with what is typed', () => {
    expect(commandName('/run now')).toBe('run');
    expect(commandName('/')).toBe('');
    expect(commandName('use the staging key')).toBeNull();
    expect(matching(commandsFor(tk({ phase: 'question' })), 'R').map((c) => c.name)).toEqual(['run']);
  });
});
