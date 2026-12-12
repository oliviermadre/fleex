import { describe, it, expect, vi } from 'vitest';
import { factoryMenu, NEXT_SLOT, REDO_SLOT, UNDO_SLOT, type MenuContext } from './factoryMenu';
import { BACK_SLOT, byKey, COLS, depth, menu, menuAt, problems, ROWS, SLOTS, type Menu } from './menu';
import type { Tool } from './layoutOps';

/** Every action as a spy, made the first time it is asked for. */
const act = (): MenuContext['act'] => { const seen: Record<string, ReturnType<typeof vi.fn>> = {}; return new Proxy({}, { get: (_, name: string) => (seen[name] ??= vi.fn()) }) as MenuContext['act']; };
const ctx = (over: Partial<MenuContext> = {}): MenuContext => ({ building: false, tool: 'select', dir: 0, ticket: null, machine: null, many: 0, undoable: true, redoable: false, hasClip: true, mod: 'Ctrl+', act: act(), ...over });
const labels = (m: Menu) => m.slots.map((c) => c?.label ?? null);
const at = (m: Menu, i: number) => m.slots[i]?.label ?? null;

/** A factory of three floors, seen from the middle one: a name that fits a tile, and one that does not. */
const SEVERAL: NonNullable<MenuContext['floors']> = { count: 3, up: true, down: true, others: [{ id: 'default', label: 'Product', name: 'Product' }, { id: 'f-2', label: 'Floor 3', name: 'Release management' }] };

/** Every menu a person can reach: out of build mode, in it, and with each kind of thing selected. */
const everyMenu = (): [string, Menu][] => {
  const tools: Tool[] = ['select', 'belt', 'fastbelt', 'agent', 'zone', 'erase', 'paste'];
  const out: [string, Menu][] = [
    ['floor', factoryMenu(ctx())],
    ['gate ticket', factoryMenu(ctx({ ticket: { phase: 'review', released: false, favorite: false, outcomes: ['approve', 'rework', 'reject', 'park'] } }))],
    ['zone ticket', factoryMenu(ctx({ ticket: { phase: 'zone', released: false, favorite: true, outcomes: [] } }))],
    ['failed ticket', factoryMenu(ctx({ ticket: { phase: 'failed', released: false, favorite: null, outcomes: [] } }))],
    ['zone ticket whose agent failed', factoryMenu(ctx({ ticket: { phase: 'zone', released: false, favorite: false, outcomes: [], releaseRun: 'failed' } }))],
    ['ticket set aside', factoryMenu(ctx({ ticket: { phase: 'aside', released: false, favorite: false, outcomes: ['ok', 'redo', 'drop', 'later'] } }))],
    ['running ticket', factoryMenu(ctx({ ticket: { phase: 'running', released: false, favorite: false, outcomes: ['ok'], canAside: true } }))],
    ['zone', factoryMenu(ctx({ machine: { kind: 'zone', waiting: true, popup: true } }))],
    ['desk', factoryMenu(ctx({ machine: { kind: 'desk', waiting: false, popup: true } }))],
    ['station running', factoryMenu(ctx({ machine: { kind: 'station', waiting: false, popup: true, power: 'on' } }))],
    ['station stopped', factoryMenu(ctx({ machine: { kind: 'station', waiting: false, popup: true, power: 'off' } }))],
    ['station, building', factoryMenu(ctx({ building: true, machine: { kind: 'station', waiting: false, popup: true, power: 'on' } }))],
    ['belt, not building', factoryMenu(ctx({ machine: { kind: 'belt', waiting: false } }))],
    ['arm, building', factoryMenu(ctx({ building: true, machine: { kind: 'arm', waiting: false } }))],
    ['group, building', factoryMenu(ctx({ building: true, many: 7 }))],
    ['belts, building', factoryMenu(ctx({ building: true, many: 7, speed: 'up' }))],
    ['fast belt, building', factoryMenu(ctx({ building: true, machine: { kind: 'belt', waiting: false, popup: false }, speed: 'down' }))],
  ];
  for (const tool of tools) out.push([`build with ${tool}`, factoryMenu(ctx({ building: true, tool }))]);
  out.push(['floor of several', factoryMenu(ctx({ floors: SEVERAL }))]);
  out.push(['ticket, several floors', factoryMenu(ctx({ floors: SEVERAL, ticket: { phase: 'zone', released: false, favorite: false, outcomes: [] } }))]);
  out.push(['item, several floors', factoryMenu(ctx({ floors: SEVERAL, ticket: { phase: 'zone', released: false, favorite: null, outcomes: [], item: { url: null } } }))]);
  return out;
};

/** A menu's three rows of five. */
const rows = (m: Menu) => [0, 1, 2].map((r) => labels(m).slice(r * COLS, r * COLS + COLS));

describe('the command card', () => {
  it('is five columns by three rows, and its last slot leads back', () => {
    expect([COLS, ROWS, SLOTS, BACK_SLOT]).toEqual([5, 3, 15, 14]);
    expect(menu('x', { 0: null, 3: undefined, 5: false }).slots).toHaveLength(15);
  });

  it('no menu of the Factory has too many commands, a key used twice, or a label that would be cut', () => {
    for (const [name, m] of everyMenu()) expect([name, problems(m)]).toEqual([name, []]);
  });

  it('is three levels deep at most: the floor, build, and what build opens', () => {
    for (const [name, m] of everyMenu()) expect([name, depth(m) + (name.startsWith('build') || name.includes('building') ? 1 : 0) <= 3]).toEqual([name, true]);
    expect(depth(factoryMenu(ctx({ building: true })))).toBe(2);
    /* the floor opens one menu: Floor (and a ticket, in a factory of several floors, Send to) */
    expect(depth(factoryMenu(ctx()))).toBe(2);
  });

  it('the commands that never move are where they are in every menu: Undo, Redo, Next and the last slot', () => {
    expect([UNDO_SLOT, REDO_SLOT, NEXT_SLOT, BACK_SLOT]).toEqual([11, 12, 13, 14]);
    /* framing the floor is a key of the floor's own (H), not a command of the card */
    expect(everyMenu().some(([, m]) => m.slots.some((c) => c?.id === 'fit'))).toBe(false);
  });

  it('an exit selected: View (what left by it) first, Edit under E', () => {
    const c = ctx({ machine: { kind: 'exit', waiting: false, popup: true } }), m = factoryMenu(c);
    expect(rows(m)[0]).toEqual(['View', null, 'Edit', null, null]);
    expect(rows(m)[1]).toEqual([null, null, null, null, null]);
    m.slots[0]!.run!(); expect(c.act.viewExit).toHaveBeenCalled();
    m.slots[2]!.run!(); expect(c.act.openMachine).toHaveBeenCalled();
  });

  it('with nothing selected: what the floor offers on the first row, and Build where Done will be', () => {
    const c = ctx(), root = factoryMenu(c);
    expect(rows(root)).toEqual([['Intake', 'Tickets', 'Stats', 'Limits', 'New ticket'], [null, 'Archived', 'Exits', null, 'Floor'], [null, null, null, 'Next', 'Build']]);
    expect(byKey(root, 'Tab')).toMatchObject({ id: 'tickets', label: 'Tickets' });
    /* under Stats: what left by every exit */
    root.slots[7]!.run!(); expect(c.act.exits).toHaveBeenCalled();
    root.slots[6]!.run!(); expect(c.act.archived).toHaveBeenCalled();
    root.slots[2]!.run!(); expect(c.act.floor).toHaveBeenCalled();
    root.slots[3]!.run!(); expect(c.act.limits).toHaveBeenCalled();
    /* T on any keyboard: a ticket is created from the floor itself, never through the Work view */
    root.slots[4]!.run!(); expect(c.act.newTicket).toHaveBeenCalled();
    /* the way into build mode and the way out of it are the same slot, so the same key */
    root.slots[BACK_SLOT]!.run!(); expect(c.act.build).toHaveBeenCalled();
    expect(at(factoryMenu(ctx({ building: true })), BACK_SLOT)).toBe('Done');
  });

  it('an intake selected makes an item by hand at it', () => {
    const c = ctx({ machine: { kind: 'intake', waiting: false, popup: true } }), m = factoryMenu(c);
    expect(rows(m)[0]).toEqual(['New item', 'Archived', null, null, null]);
    m.slots[0]!.run!(); expect(c.act.newItem).toHaveBeenCalled();
  });

  it('a desk selected creates a ticket at it, where a zone releases and a station starts', () => {
    const c = ctx({ machine: { kind: 'desk', waiting: false, popup: true } }), desk = factoryMenu(c);
    expect(rows(desk)[0]).toEqual(['New ticket', null, null, null, null]);
    desk.slots[0]!.run!(); expect(c.act.newTicket).toHaveBeenCalled();
    expect(at(desk, 5)).toBe('Edit');
  });

  it('a Scheduler selected runs now from the floor, without opening its popup; a paused one says why it cannot', () => {
    const c = ctx({ machine: { kind: 'scheduler', waiting: false, popup: true, runNow: null } }), m = factoryMenu(c);
    expect(at(m, 0)).toBe('Run now');
    expect(at(m, 5)).toBe('Edit');
    m.slots[0]!.run!(); expect(c.act.runNow).toHaveBeenCalled();
    const paused = factoryMenu(ctx({ machine: { kind: 'scheduler', waiting: false, popup: true, runNow: 'paused after 3 failures, Resume it first (Edit)' } }));
    expect(paused.slots[0]).toMatchObject({ label: 'Run now', disabled: true });
    expect(paused.slots[0]!.title).toContain('paused after 3 failures');
  });

  it('an item selected: release it, open its source, archive it; nothing a ticket only has', () => {
    const c = ctx({ ticket: { phase: 'zone', released: false, favorite: null, outcomes: [], item: { url: 'https://x.slack.com/a' } } }), m = factoryMenu(c);
    expect(m.title).toBe('Item');
    expect(rows(m)).toEqual([['Release', null, null, null, null], ['Open', 'Source', null, null, 'Archive'], [null, null, null, 'Next', 'Previous']]);
    m.slots[5]!.run!(); expect(c.act.openTicket).toHaveBeenCalled();
    m.slots[6]!.run!(); expect(c.act.openSource).toHaveBeenCalled();
    m.slots[9]!.run!(); expect(c.act.archive).toHaveBeenCalled();
    expect(factoryMenu(ctx({ ticket: { phase: 'belt', released: false, favorite: null, outcomes: [], item: { url: null } } })).slots[6]!.disabled).toBe(true);
  });

  it('an item a station asked about, or failed on: run again, or send it on by an outcome; at a gate, decide', () => {
    const c = ctx({ ticket: { phase: 'question', released: false, favorite: null, outcomes: ['junk', 'mine'], item: { url: null } } }), m = factoryMenu(c);
    expect(rows(m)[0]).toEqual(['Run again', 'junk', 'mine', null, null]);
    m.slots[0]!.run!(); expect(c.act.retry).toHaveBeenCalled();
    m.slots[2]!.run!(); expect(c.act.putBack).toHaveBeenCalledWith('mine');
    expect(rows(factoryMenu(ctx({ ticket: { phase: 'review', released: false, favorite: null, outcomes: ['approve', 'reject'], item: { url: null } } })))[0]).toEqual(['approve', 'reject', null, null, null]);
  });

  it('build sorts what can be placed into Move, Station, Place and Inbound', () => {
    const build = factoryMenu(ctx({ building: true }));
    expect(rows(build)).toEqual([['Move', 'Station', 'Place', 'Inbound', null], ['Plan', 'Export', 'Import', null, 'Floor'], [null, 'Undo', 'Redo', 'Erase', 'Done']]);
    /* what goes on a line of belts is in Move: the Set gantry is there, next to the toll */
    expect(rows(menuAt(build, ['move']).menu)).toEqual([['Belt', 'Arm', 'Bridge', 'Teleporter', 'Set'], ['Fast belt', 'Fast arm', 'Toll', null, 'Face →'], [null, 'Undo', 'Redo', null, 'Previous']]);
    expect(rows(menuAt(build, ['station']).menu).slice(0, 2)).toEqual([['Agent', 'Skill', 'Panel', 'Script', 'Gate'], ['Qualify', 'Dispatch', 'Jev', 'Splitter', null]]);
    expect(rows(menuAt(build, ['place']).menu).slice(0, 2)).toEqual([['Zone', 'Exit', 'Label', 'Area', null], [null, null, null, null, null]]);
    /* what puts tickets and items on the floor has its own menu */
    expect(rows(menuAt(build, ['inbound']).menu).slice(0, 2)).toEqual([['Desk', 'Intake', 'Scheduler', 'Webhook', 'GitHub'], [null, null, null, null, null]]);
    expect(menuAt(build, ['inbound']).titles).toEqual(['Build', 'Inbound']);
    expect(menuAt(build, ['move']).titles).toEqual(['Build', 'Move']);
  });

  it('the Exit button says it can set done or cancelled, since an Exit may cancel', () => {
    const place = menuAt(factoryMenu(ctx({ building: true })), ['place']).menu;
    expect(place.slots[1]!.title).toContain('Hands the ticket back to Fleex, set to done or cancelled');
    expect(place.slots[1]!.title).not.toContain('Sets the ticket to done');
  });

  it('exports the floor and imports one from the build card; with machines selected, Export takes only them', () => {
    const c = ctx({ building: true }), build = factoryMenu(c);
    build.slots[6]!.run!(); build.slots[7]!.run!();
    expect(c.act.exportFloor).toHaveBeenCalledTimes(1); expect(c.act.importFloor).toHaveBeenCalledTimes(1);
    const sel = factoryMenu(ctx({ building: true, many: 3 }));
    expect(sel.slots[3]).toMatchObject({ id: 'export', title: expect.stringContaining('3 machines selected') });
    expect(sel.slots[7]).toBeFalsy();
  });

  it('speeds up arms as belts: Fast arm to place, and Speed up on an arm selected', () => {
    const c = ctx({ building: true }), move = menuAt(factoryMenu(c), ['move']).menu;
    move.slots[6]!.run!();
    expect(c.act.tool).toHaveBeenCalledWith('fastarm');
    const arm = factoryMenu(ctx({ building: true, machine: { kind: 'arm', waiting: false, popup: true }, speed: 'up' }));
    expect(arm.slots[1]).toMatchObject({ label: 'Speed up', title: expect.stringContaining('belts and arms') });
  });

  it('keeps Undo, Redo and the way back at the same place in every build menu, and leaves copy, cut and paste to the keyboard', () => {
    const build = factoryMenu(ctx({ building: true }));
    const menus = [build, menuAt(build, ['move']).menu, menuAt(build, ['station']).menu, menuAt(build, ['place']).menu, menuAt(build, ['inbound']).menu,
      factoryMenu(ctx({ building: true, machine: { kind: 'belt', waiting: false } })), factoryMenu(ctx({ building: true, many: 4 }))];
    for (const m of menus) {
      expect([UNDO_SLOT, REDO_SLOT].map((i) => at(m, i))).toEqual(['Undo', 'Redo']);
      expect(m.slots.some((c) => c && ['Copy', 'Cut', 'Paste'].includes(c.label))).toBe(false);
      expect(m.slots[BACK_SLOT]).toMatchObject({ id: 'back', also: 'Escape' });
    }
    expect(menus.map((m) => at(m, BACK_SLOT))).toEqual(['Done', 'Previous', 'Previous', 'Previous', 'Previous', 'Previous', 'Previous']);
  });

  it('undo and redo wait for something to take back; a selection has its own commands', () => {
    const idle = factoryMenu(ctx({ building: true, undoable: false, hasClip: false }));
    expect([UNDO_SLOT, REDO_SLOT].map((i) => idle.slots[i]!.disabled)).toEqual([true, true]);
    const sel = factoryMenu(ctx({ building: true, many: 3, redoable: true }));
    expect([UNDO_SLOT, REDO_SLOT].map((i) => !!sel.slots[i]!.disabled)).toEqual([false, false]);
    expect([at(sel, 0), at(sel, 4)]).toEqual([null, 'Remove']);
    expect(byKey(sel, 'Delete')).toMatchObject({ id: 'remove' });
    const arm = factoryMenu(ctx({ building: true, machine: { kind: 'arm', waiting: false } }));
    expect([at(arm, 0), at(arm, 4)]).toEqual(['Turn', 'Remove']);
  });

  it('shows the tool in hand, and offers to put it down instead of leaving', () => {
    const erasing = factoryMenu(ctx({ building: true, tool: 'erase' }));
    expect(erasing.slots[13]).toMatchObject({ label: 'Erase', active: true });
    expect(erasing.slots.some((c) => c?.label === 'Select')).toBe(false);          // a click or a drag selects: no command for it
    expect(at(erasing, BACK_SLOT)).toBe('Cancel');
    const belts = menuAt(factoryMenu(ctx({ building: true, tool: 'belt', dir: 1 })), ['move']).menu;
    expect(belts.slots[0]).toMatchObject({ label: 'Belt', active: true });
    expect(at(belts, 9)).toBe('Face ↓');
    expect(at(factoryMenu(ctx({ building: true, tool: 'paste' })), BACK_SLOT)).toBe('Cancel');   // what was pasted from the keyboard is put down the same way
  });

  it('a command is run by its place; named keys only run what answers to them in the menu shown', () => {
    const c = ctx({ building: true }), build = factoryMenu(c), move = menuAt(build, ['move']).menu;
    move.slots[0]!.run!();
    expect(c.act.tool).toHaveBeenCalledWith('belt');
    expect(build.slots[0]!.menu).toBe(move);
    byKey(move, 'Escape')!.run!();
    expect(c.act.back).toHaveBeenCalled();
    byKey(build, 'Escape')!.run!();
    expect(c.act.done).toHaveBeenCalled();
    expect(byKey(build, 'Delete')).toBeNull();     // nothing to remove in this menu
    expect(byKey(build, '')).toBeNull();           // most commands answer to no named key
  });

  it('a ticket whose zone\'s agent failed on it offers Retry and Let it out where Release was', () => {
    const a = act(), m = factoryMenu(ctx({ act: a, ticket: { phase: 'zone', released: false, favorite: false, outcomes: [], releaseRun: 'failed' } }));
    expect([at(m, 0), at(m, 1), at(m, 5)]).toEqual(['Retry', 'Let it out', 'Open']);
    m.slots[0]!.run!(); m.slots[1]!.run!();
    expect(a.releaseRun).toHaveBeenNthCalledWith(1, 'retry');
    expect(a.releaseRun).toHaveBeenNthCalledWith(2, 'skip');
    /* queued or running: Release stays, and says the agent already runs (FactoryPage) */
    for (const r of ['open', 'running'] as const) expect(at(factoryMenu(ctx({ ticket: { phase: 'zone', released: false, favorite: false, outcomes: [], releaseRun: r } })), 0)).toBe('Release');
  });

  it('a ticket shows what it waits for on the first row, then the same commands on the second', () => {
    const gate = factoryMenu(ctx({ ticket: { phase: 'review', released: false, favorite: false, outcomes: ['approve', 'rework'] } }));
    expect(rows(gate)).toEqual([['approve', 'rework', null, null, null], ['Open', 'Star', null, 'Delete', 'Give back'], [null, null, null, 'Next', 'Previous']]);
    expect(gate.slots[8]!.menu!.slots[0]!.title).toBe('Delete this ticket for good. It cannot be undone');
    const zone = factoryMenu(ctx({ ticket: { phase: 'zone', released: false, favorite: true, outcomes: [] } }));
    expect([at(zone, 0), at(zone, 5), at(zone, 6), at(zone, 9)]).toEqual(['Release', 'Open', 'Unstar', 'Give back']);
    expect(at(factoryMenu(ctx({ ticket: { phase: 'question', released: false, favorite: false, outcomes: [] } })), 0)).toBe('Run again');
    expect(at(factoryMenu(ctx({ ticket: { phase: 'belt', released: false, favorite: false, outcomes: [] } })), 0)).toBeNull();
    /* set aside in its station: back for another run at the same place as after a failure, then one tile per outcome to leave by */
    const aside = factoryMenu(ctx({ ticket: { phase: 'aside', released: false, favorite: false, outcomes: ['ok', 'drop'] } }));
    expect([0, 1, 2, 3].map((i) => at(aside, i))).toEqual(['Run again', 'ok', 'drop', null]);
    expect(at(aside, 7)).toBeNull();
    expect(at(factoryMenu(ctx({ ticket: { phase: 'running', released: false, favorite: false, outcomes: ['ok'], canAside: true } })), 7)).toBe('Set aside');
    /* a gate with four ways out shows them all, and a station's four outcomes fit after Run again */
    expect(rows(factoryMenu(ctx({ ticket: { phase: 'review', released: false, favorite: false, outcomes: ['a', 'b', 'c', 'd', 'e'] } })))[0]).toEqual(['a', 'b', 'c', 'd', null]);
    expect(rows(factoryMenu(ctx({ ticket: { phase: 'failed', released: false, favorite: false, outcomes: ['a', 'b', 'c', 'd', 'e'] } })))[0]).toEqual(['Run again', 'a', 'b', 'c', 'd']);
  });

  it('a machine whose popup has tabs gets one key a tab on the second line, in the popup\'s order, in place of Edit', () => {
    const tabs = [{ id: 'inside', label: 'Inside', icon: 'stack' }, { id: 'setup', label: 'Setup', icon: 'build' }, { id: 'routing', label: 'Routing', icon: 'arm' }, { id: 'activity', label: 'Activity', icon: 'gauge' }];
    const c = ctx({ machine: { kind: 'station', waiting: false, popup: true, power: 'on', tabs } }), on = factoryMenu(c);
    expect(rows(on)[1]).toEqual(['Inside', 'Setup', 'Routing', 'Activity', null]);
    on.slots[7]!.run!(); expect(c.act.openMachine).toHaveBeenLastCalledWith('routing');
    /* in build mode too, where Export leaves the line to them */
    const b = factoryMenu(ctx({ building: true, many: 1, machine: { kind: 'station', waiting: false, popup: true, tabs } }));
    expect([5, 6, 7, 8].map((i) => b.slots[i]?.label)).toEqual(['Inside', 'Setup', 'Routing', 'Activity']);
    expect(b.slots[3]).toMatchObject({ id: 'export' });
  });

  it('a machine is stopped or started from the card, and Edit opens its popup where a ticket has Open', () => {
    const c = ctx({ machine: { kind: 'station', waiting: false, popup: true, power: 'on' } }), on = factoryMenu(c);
    expect(rows(on)).toEqual([['Stop', null, null, null, null], ['Edit', null, null, null, null], [null, null, null, 'Next', 'Previous']]);
    on.slots[0]!.run!(); expect(c.act.power).toHaveBeenCalled();
    on.slots[5]!.run!(); expect(c.act.openMachine).toHaveBeenCalled();
    expect(at(factoryMenu(ctx({ machine: { kind: 'station', waiting: false, popup: true, power: 'off' } })), 0)).toBe('Start');
    /* a gate or a status station has no switch; a zone keeps Release at that place; a belt has nothing to edit */
    const first = (m: Menu) => [at(m, 0), at(m, 5)];
    expect(first(factoryMenu(ctx({ machine: { kind: 'station', waiting: false, popup: true, power: null } })))).toEqual([null, 'Edit']);
    expect(first(factoryMenu(ctx({ machine: { kind: 'zone', waiting: true, popup: true } })))).toEqual(['Release 1', 'Edit']);
    expect(first(factoryMenu(ctx({ machine: { kind: 'belt', waiting: false, popup: false } })))).toEqual([null, null]);
    /* in build mode the machine selected keeps Edit at the same place, a group has none */
    expect(at(factoryMenu(ctx({ building: true, machine: { kind: 'arm', waiting: false, popup: true } })), 5)).toBe('Edit');
    expect(at(factoryMenu(ctx({ building: true, many: 3, machine: null })), 5)).toBeNull();
  });

  it('out of build mode, Next is always at the same place: the next ticket that waits, when one does', () => {
    const c = ctx({ waiting: 2 });
    for (const m of [factoryMenu(c), factoryMenu({ ...c, machine: { kind: 'zone', waiting: false, popup: true } }), factoryMenu({ ...c, ticket: { phase: 'belt', released: false, favorite: false, outcomes: [] } })]) {
      expect(m.slots[NEXT_SLOT]).toMatchObject({ label: 'Next', also: 'N', disabled: false });
    }
    byKey(factoryMenu(c), 'N')!.run!(); expect(c.act.next).toHaveBeenCalled();
    expect(factoryMenu(ctx()).slots[NEXT_SLOT]).toMatchObject({ label: 'Next', disabled: true });
    expect(labels(factoryMenu(ctx({ building: true, waiting: 2 })))).not.toContain('Next');
  });

  it('in build mode, the belts selected are sped up or slowed down from the card', () => {
    const c = ctx({ building: true, machine: { kind: 'belt', waiting: false, popup: false }, speed: 'up' }), up = factoryMenu(c);
    expect(rows(up)[0]).toEqual(['Turn', 'Speed up', null, 'Export', 'Remove']);
    up.slots[1]!.run!(); expect(c.act.speed).toHaveBeenCalled();
    expect(at(factoryMenu(ctx({ building: true, machine: { kind: 'belt', waiting: false, popup: false }, speed: 'down' })), 1)).toBe('Slow down');
    expect(at(factoryMenu(ctx({ building: true, many: 6, speed: 'up' })), 1)).toBe('Speed up');
    /* nothing to speed up without a belt in the selection, nor out of build mode */
    expect(at(factoryMenu(ctx({ building: true, machine: { kind: 'arm', waiting: false, popup: true }, speed: null })), 1)).toBeNull();
    expect(labels(factoryMenu(ctx({ machine: { kind: 'belt', waiting: false, popup: false }, speed: 'up' })))).not.toContain('Speed up');
  });

  it('a path that no longer exists stops where it breaks', () => {
    const build = factoryMenu(ctx({ building: true }));
    expect(menuAt(build, ['move', 'nope']).path).toEqual(['move']);
    expect(menuAt(build, ['gone']).menu).toBe(build);
  });

  it('says what is wrong with a menu', () => {
    const bad: Menu = { title: 'Bad', slots: [
      { id: 'a', also: 'Escape', label: 'One', icon: 'x', run: () => {} }, { id: 'a', also: 'Escape', label: 'A label far too long', icon: 'x', run: () => {} },
      { id: 'c', label: 'More...', icon: 'x' }, ...Array.from({ length: 14 }, () => null),
    ] };
    const said = problems(bad).join('\n');
    expect(said).toMatch(/17 slots for a grid of 15/);
    expect(said).toMatch(/two commands are called a/);
    expect(said).toMatch(/share the key Escape/);
    expect(said).toMatch(/too long to be shown whole/);
    expect(said).toMatch(/trails off/);
    expect(said).toMatch(/More\.\.\. does nothing/);
  });
});

describe('several tickets selected together', () => {
  const group = { count: 5, release: 2, retry: 1, aside: 3, starred: false };

  it('have each command where a single ticket has it, and only those that apply to some of them', () => {
    const c = ctx({ group }), m = factoryMenu(c);
    expect(rows(m)).toEqual([['Release', 'Run again', null, null, null], [null, 'Star', 'Set aside', 'Delete', 'Give back'], [null, null, null, 'Next', 'Previous']]);
    expect(m.title).toBe('Tickets');
    m.slots[0]!.run!(); expect(c.act.release).toHaveBeenCalled();
    m.slots[7]!.run!(); expect(c.act.setAside).toHaveBeenCalled();
    m.slots[9]!.run!(); expect(c.act.giveBack).toHaveBeenCalled();
    byKey(m, 'Escape')!.run!(); expect(c.act.deselect).toHaveBeenCalled();
    expect(m.slots[0]!.title).toContain('2 of the 5 tickets');
    const quiet = factoryMenu(ctx({ group: { count: 3, release: 0, retry: 0, aside: 0, starred: true } }));
    expect(rows(quiet)).toEqual([[null, null, null, null, null], [null, 'Unstar', null, 'Delete', 'Give back'], [null, null, null, 'Next', 'Previous']]);
  });

  it('Delete asks first, on a second level: Yes deletes, No (or Escape) goes back; the items are said to be archived', () => {
    const c = ctx({ group: { ...group, items: 2 } }), del = factoryMenu(c).slots[8]!;
    expect(del).toMatchObject({ label: 'Delete', tone: 'danger' });
    expect(del.run).toBeUndefined();
    const sure = del.menu!;
    expect(sure.title).toBe('Delete');
    expect(labels(sure).filter(Boolean)).toEqual(['Yes', 'No']);
    expect(sure.slots[0]!.title).toBe('Delete 3 tickets for good, archive 2 items. It cannot be undone');
    expect(c.act.deleteTickets).not.toHaveBeenCalled();
    sure.slots[0]!.run!(); expect(c.act.deleteTickets).toHaveBeenCalled();
    byKey(sure, 'Escape')!.run!(); expect(c.act.back).toHaveBeenCalled();
    expect(sure.slots[BACK_SLOT]!.label).toBe('No');
    expect(problems(sure)).toEqual([]);
    /* only items: archived, nothing deleted for good */
    expect(factoryMenu(ctx({ group: { ...group, count: 2, items: 2 } })).slots[8]!.menu!.slots[0]!.title).toBe('Archive 2 items');
  });

  it('fit the grid like every other menu, and give way to build mode', () => {
    expect(problems(factoryMenu(ctx({ group })))).toEqual([]);
    expect(factoryMenu(ctx({ group, building: true })).title).toBe('Build');
  });
});

describe('the floors of the factory', () => {
  it('Floor is at the same place in and out of build mode, and opens the same five commands', () => {
    for (const building of [false, true]) {
      const root = factoryMenu(ctx({ building, floors: SEVERAL }));
      expect(at(root, 9)).toBe('Floor');
      expect(rows(menuAt(root, ['floors']).menu)).toEqual([['Floors', 'Go up', 'Go down', 'New floor', null], ['Edit', null, null, null, null], [null, null, null, null, 'Previous']]);
      expect(menuAt(root, ['floors']).titles).toEqual([building ? 'Build' : 'Factory', 'Floor']);
    }
  });

  it('each command does what it says; the way back leaves the menu', () => {
    const c = ctx({ floors: SEVERAL }), floor = menuAt(factoryMenu(c), ['floors']).menu;
    for (const [slot, name] of [[0, 'floorsView'], [1, 'floorUp'], [2, 'floorDown'], [3, 'newFloor'], [5, 'editFloor'], [BACK_SLOT, 'back']] as const) {
      floor.slots[slot]!.run!();
      expect(c.act[name]).toHaveBeenCalledTimes(1);
    }
  });

  it('with one floor there is nowhere to go, but a floor can be added and this one named', () => {
    const floor = menuAt(factoryMenu(ctx()), ['floors']).menu;
    expect([0, 1, 2, 3, 5].map((i) => !!floor.slots[i]!.disabled)).toEqual([true, true, true, false, false]);
    /* at the top floor there is none above; at the ground floor, none under */
    const top = menuAt(factoryMenu(ctx({ floors: { ...SEVERAL, up: false } })), ['floors']).menu;
    expect([top.slots[1]!.disabled, top.slots[1]!.title, top.slots[2]!.disabled]).toEqual([true, 'This is the top floor', false]);
  });

  it('a ticket or an item is sent to another floor from its own menu, in a factory that has several', () => {
    const one = factoryMenu(ctx({ ticket: { phase: 'zone', released: false, favorite: false, outcomes: [] } }));
    expect(at(one, 10)).toBeNull();
    const c = ctx({ floors: SEVERAL, ticket: { phase: 'zone', released: false, favorite: false, outcomes: [] } }), root = factoryMenu(c);
    expect(at(root, 10)).toBe('Send to');
    const send = menuAt(root, ['send']).menu;
    /* a name too long for a tile gives way to the floor's number; the title says it whole */
    expect(rows(send)[0]).toEqual(['Product', 'Floor 3', null, null, null]);
    expect(send.slots[1]!.title).toContain('Release management');
    send.slots[1]!.run!();
    expect(c.act.sendTo).toHaveBeenCalledWith('f-2');
    const item = factoryMenu(ctx({ floors: SEVERAL, ticket: { phase: 'zone', released: false, favorite: null, outcomes: [], item: { url: null } } }));
    expect(at(item, 10)).toBe('Send to');
    /* twelve floors fit: the F key, Next and the way back keep their places */
    const many = factoryMenu(ctx({ floors: { ...SEVERAL, others: Array.from({ length: 20 }, (_, i) => ({ id: `f-${i}`, label: `Floor ${i + 2}`, name: `Floor ${i + 2}` })) }, ticket: { phase: 'zone', released: false, favorite: false, outcomes: [] } }));
    const all = menuAt(many, ['send']).menu;
    expect(all.slots.filter((s) => s && s.id.startsWith('to-'))).toHaveLength(12);
    expect([all.slots[NEXT_SLOT]?.id ?? null, all.slots[BACK_SLOT]!.label]).toEqual([null, 'Previous']);
  });

  it('several tickets selected together are sent to another floor at once', () => {
    const group = { count: 3, release: 0, retry: 0, aside: 0, starred: false };
    expect(at(factoryMenu(ctx({ group })), 10)).toBeNull();
    const c = ctx({ floors: SEVERAL, group }), root = factoryMenu(c);
    expect(at(root, 10)).toBe('Send to');
    expect(root.slots[10]!.title).toContain('the 3 tickets');
    const send = menuAt(root, ['send']).menu;
    send.slots[1]!.run!();
    expect(c.act.sendTo).toHaveBeenCalledWith('f-2');
    expect(send.slots[BACK_SLOT]!.title).toBe('Back to the tickets');
  });
});

describe('release by an arm picked by hand', () => {
  const exits = [{ id: 'arm-r', letter: 'A', label: 'Go to split', to: 'Splitter' }, { id: 'arm-u', letter: 'B', label: 'B', to: 'Stock' }];
  const zoneTicket = (over: Partial<NonNullable<MenuContext['ticket']>> = {}) => ({ phase: 'zone' as const, released: false, favorite: false, outcomes: [], ...over });

  it('a zone with several arms: Release opens a menu of one Release per arm, which releases by that arm', () => {
    const c = ctx({ ticket: zoneTicket({ exits }) }), m = factoryMenu(c);
    expect(m.slots[0]).toMatchObject({ label: 'Release' });
    const sub = menuAt(m, ['release']).menu;
    expect(at(sub, 0)).toBe('Go to split');                    // a named arm by its name
    expect(at(sub, 1)).toBe('Release B');                      // the others by their letter
    expect(sub.slots[0]!.title).toBe('Release it by arm Go to split, to Splitter: that arm takes it, whatever its conditions');
    expect(sub.slots[BACK_SLOT]).toBeTruthy();
    sub.slots[1]!.run!();
    expect(c.act.release).toHaveBeenCalledWith('arm-u');
  });

  it('a zone with one arm or none: Release releases at once', () => {
    for (const e of [[], exits.slice(0, 1)]) {
      const c = ctx({ ticket: zoneTicket({ exits: e }) }), m = factoryMenu(c);
      expect(m.slots[0]!.menu).toBeUndefined();
      m.slots[0]!.run!();
      expect(c.act.release).toHaveBeenCalledWith();
    }
  });

  it('the menu also lets the conditions decide, as Release did before', () => {
    const c = ctx({ ticket: zoneTicket({ exits }) }), sub = menuAt(factoryMenu(c), ['release']).menu;
    expect(at(sub, 8)).toBe('Any arm');
    sub.slots[8]!.run!();
    expect(c.act.release).toHaveBeenCalledWith();
  });

  it('a ticket already released by an arm picked by hand can be released again, by another arm or by the conditions', () => {
    const m = factoryMenu(ctx({ ticket: zoneTicket({ released: true, picked: 'B', exits }) }));
    expect(m.slots[0]).toMatchObject({ label: 'Release' });
    expect(at(menuAt(m, ['release']).menu, 0)).toBe('Go to split');
    expect(factoryMenu(ctx({ ticket: zoneTicket({ released: true, exits }) })).slots[0]).toBeNull();
  });

  it('a long name is cut to fit its tile', () => {
    const sub = menuAt(factoryMenu(ctx({ ticket: zoneTicket({ exits: [{ ...exits[0]!, label: 'Go to the very long splitter line' }, exits[1]!] }) })), ['release']).menu;
    expect(at(sub, 0)).toBe('Go to the very lon…');
  });

  it('a zone selected with several arms: Release asks which, and lets out every ticket waiting there by it', () => {
    const c = ctx({ machine: { kind: 'zone', waiting: true, popup: true, exits } }), m = factoryMenu(c);
    expect(m.slots[0]).toMatchObject({ label: 'Release' });
    const sub = menuAt(m, ['release']).menu;
    expect([at(sub, 0), at(sub, 1), at(sub, 8)]).toEqual(['Go to split', 'Release B', 'Any arm']);
    sub.slots[0]!.run!();
    sub.slots[8]!.run!();
    expect(c.act.releaseAll).toHaveBeenNthCalledWith(1, 'arm-r');
    expect(c.act.releaseAll).toHaveBeenNthCalledWith(2);
  });

  it('a zone that lets out by lots forms its lot instead of releasing one ticket', () => {
    const c = ctx({ machine: { kind: 'zone', waiting: true, popup: true, lot: 'none' } }), m = factoryMenu(c);
    expect(at(m, 0)).toBe('Form lot');
    m.slots[0]!.run!();
    expect(c.act.formLot).toHaveBeenCalled();
    /* a lot already open, or nothing waiting: nothing to form */
    expect(factoryMenu(ctx({ machine: { kind: 'zone', waiting: true, popup: true, lot: 'open' } })).slots[0]!.disabled).toBe(true);
    expect(factoryMenu(ctx({ machine: { kind: 'zone', waiting: false, popup: true, lot: 'none' } })).slots[0]!.disabled).toBe(true);
    /* one that failed waits for a human; a zone whose agent is half set up is finished first */
    const failed = factoryMenu(ctx({ machine: { kind: 'zone', waiting: true, popup: true, lot: 'failed' } })).slots[0]!;
    expect([failed.disabled, failed.title]).toEqual([true, expect.stringContaining('waits for you')]);
    expect(factoryMenu(ctx({ machine: { kind: 'zone', waiting: true, popup: true, lot: 'unset' } })).slots[0]!.disabled).toBe(true);
  });

  it('a zone with one arm keeps Release 1', () => {
    const c = ctx({ machine: { kind: 'zone', waiting: true, popup: true, exits: exits.slice(0, 1) } }), m = factoryMenu(c);
    expect(at(m, 0)).toBe('Release 1');
    m.slots[0]!.run!();
    expect(c.act.releaseNext).toHaveBeenCalled();
  });

  it('several tickets of one zone get the menu; of several zones, Release alone', () => {
    const group = { count: 2, release: 2, retry: 0, aside: 0, starred: false } as NonNullable<MenuContext['group']>;
    expect(factoryMenu(ctx({ group: { ...group, exits } })).slots[0]!.menu).toBeTruthy();
    expect(factoryMenu(ctx({ group })).slots[0]!.menu).toBeUndefined();
  });
});
