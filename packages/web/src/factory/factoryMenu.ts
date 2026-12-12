/**
 * The Factory's command card, as menus. Three levels at most:
 *
 *   Factory ─ Build ─┬─ Move      (belt, bridge, arm, the way they face)
 *                    ├─ Station   (agent, skill, panel, gate, status)
 *                    ├─ Place     (zone, exit, label, area)
 *                    ├─ Inbound   (desk, intake, scheduler, webhook, github: where tickets are born)
 *                    └─ a selection (turn, remove)
 *           ├ Floor   (the floors of the factory: all of them at once, up, down, a new one, this one's settings)
 *           └ a ticket or a machine selected on the floor (a machine: stop or start it, and Edit opens its popup)
 *
 * The card is five columns by three rows, and a command's key is its place on the keyboard (`keys.ts`). A command
 * keeps its place from one menu to the next. The bottom row never moves: Undo and Redo second and third (build mode),
 * Next fourth (the floor), and last the way in and out: Build, Done, Previous, Cancel. Only the top row and the middle
 * row change. The floor's own keys (H frames it, O, U, N: `FLOOR_CODES`) are outside the card.
 */
import type { Tool } from './layoutOps';
import type { TicketGroup } from './pick';

/** An arm out of a zone, as Release offers it: its id, its letter, how it is called ("A · Ship") and where it drops. */
export interface ZoneExit { id: string; letter: string; label: string; to: string }
import { BACK_SLOT, menu, type Command, type Menu } from './menu';
import { SET_ASIDE, type Dir, type MachineSpec, type TicketPhase } from './types';

const ARROW = ['→', '↓', '←', '↑'];

export interface MenuContext {
  building: boolean;
  tool: Tool;
  dir: Dir;
  /** The ticket selected, with the outcomes of the station it is in (empty elsewhere), and whether it can be set aside there. */
  ticket: { phase: TicketPhase; released: boolean; favorite: boolean | null; outcomes: string[]; canAside?: boolean; /** The arms out of its zone, when it waits in one: with two or more, Release asks which. */ exits?: ZoneExit[]; /** Released by an arm picked by hand: its letter. It can then be released again. */ picked?: string; /** Let out by a zone that runs its agent on it: where that run stands. */ releaseRun?: 'open' | 'running' | 'failed'; /** An item, not a ticket: it has a source to open and is archived, not given back. */ item?: { url: string | null } } | null;
  /**
   * The machine selected. `waiting` is true for a zone that holds a ticket not yet released; `power` says whether a
   * station that runs something is switched on (null for what has no switch); `popup` whether it opens in a popup.
   */
  machine: { kind: MachineSpec['kind']; waiting: boolean; power?: 'on' | 'off' | null; popup?: boolean; /** The tabs of its popup, in order: one key each, in place of Edit. */ tabs?: { id: string; label: string; icon: string }[]; /** A zone: its arms. With two or more, Release asks which and lets out every ticket waiting there by it. */ exits?: ZoneExit[]; /** A Scheduler: why Run now cannot start a run (paused, not set up, halted), or null when it can. */ runNow?: string | null; /** A zone that lets out by lots: none open, one open or running (it leaves first), one that failed (it waits for you), or a zone not set up for its agent. */ lot?: 'none' | 'open' | 'failed' | 'unset' } | null;
  /** In build mode, what the selection's belts and arms can be made: `up` when one of them is plain, `down` when all are fast, null with none selected. */
  speed?: 'up' | 'down' | null;
  /** How many machines are selected together (0 or 1 when it is not a group). */
  many: number;
  /** How many tickets wait for someone on the floor. */
  waiting?: number;
  /** Several tickets selected together (a frame dragged out of build mode): how many each command would act on. */
  group?: (TicketGroup & { /** Set only when all those to release wait in one same zone: its arms. */ exits?: ZoneExit[] }) | null;
  undoable: boolean; redoable: boolean; hasClip: boolean;
  /**
   * The floors of the factory: how many, whether there is one above the one shown and one under it, and the others,
   * which a ticket can be sent to (`label` fits a tile; `name` is said whole in its title).
   */
  floors?: { count: number; up: boolean; down: boolean; others: { id: string; label: string; name: string }[] } | null;
  /** How the platform writes its chord key: `⌘` or `Ctrl+`. */
  mod: string;
  act: {
    build(): void; done(): void; intake(): void; plan(): void;
    /** Open the ticket creation form: at the desk selected, else at the floor's first desk, else for Inbound. */
    newTicket(): void;
    /** Open the list of the tickets on the floor. */
    tickets(): void;
    /** Take a tool in hand, or put it down when it already is. */
    tool(t: Tool): void;
    /** Put down whatever tool is in hand. */
    select(): void;
    /** Leave a sub-menu. */
    back(): void;
    face(): void; undo(): void; redo(): void; copy(): void; cut(): void; paste(): void;
    turn(): void; remove(): void; deselect(): void;
    openTicket(): void; star(): void; giveBack(): void;
    /** Delete the ticket or the tickets selected for good (their items are archived), once Yes is chosen. */
    deleteTickets(): void;
    /** An item: open its conversation where it lives, and archive it. */
    openSource(): void; archive(): void;
    /** Make an item by hand at the intake selected. */
    newItem(): void; resolve(outcome: string): void; /** With an arm's id: by that arm only, whatever its conditions. */ release(armId?: string): void; retry(): void;
    /** A ticket whose zone's agent failed on it: run that agent again from its first try, or let it out without it. */
    releaseRun(what: 'retry' | 'skip'): void;
    /** Take the ticket off its station's hands; and put it back as one of the station's outcomes (`retry` puts it back for another run). */
    setAside(): void; putBack(outcome: string): void;
    /** Open the popup of the machine selected: its settings, what it holds, what it did. On that tab, when one is named. */
    openMachine(tab?: string): void; releaseNext(): void;
    /** Form a lot now of everything waiting in the zone selected, whatever its threshold and slots say. */
    formLot(): void;
    /** Let out every ticket waiting in the zone selected; with an arm's id, by that arm only. */
    releaseAll(armId?: string): void;
    /** Stop the station selected, or start it again. */
    power(): void;
    /** Start a run of the Scheduler selected now, beside those running. */
    runNow(): void;
    /** Open the popup of the floor itself: its figures and its limits. */
    floor(): void;
    /** The floor's run limits, in a popup of their own. */
    limits(): void;
    /** What left by the exit selected (`exits`: by every exit of the floor). */
    viewExit(): void; exits(): void;
    /** The items archived over the period (`archivedHere`: those the intake selected let in). */
    archived(): void; archivedHere(): void;
    /** Go to the next ticket that waits for someone. */
    next(): void;
    /** Make the belts selected fast, or plain again. */
    speed(): void;
    /** Download the floor as a file (what is selected only, when machines are); read one back. */
    exportFloor(): void; importFloor(): void;
    /** The floors of the factory: see them all at once, go to the one above or under, add one, open this one's settings. */
    floorsView(): void; floorUp(): void; floorDown(): void; newFloor(): void; editFloor(): void;
    /** Send the ticket selected, or every ticket of the group selected, to another floor's Inbound. */
    sendTo(floorId: string): void;
  };
}

/** Where the commands that never move are: Undo, Redo, Next, and the last slot (`BACK_SLOT`). */
export const UNDO_SLOT = 11, REDO_SLOT = 12, NEXT_SLOT = 13;

/** What Form lot says, by where the zone's lot stands. */
const LOT_TITLE: Record<NonNullable<NonNullable<MenuContext['machine']>['lot']>, string> = {
  none: 'Form a lot now of every ticket waiting here, and let it out (its agent runs on it first)',
  open: 'A lot is already open here: it leaves first',
  failed: 'A lot waits for you: its agent failed. Open the zone to run it again or let it out',
  unset: 'The agent of this zone is not set up: open the zone to finish it',
};

export function factoryMenu(c: MenuContext): Menu {
  const a = c.act;
  const back = (label: string, title: string, run: () => void): Command => ({ id: 'back', also: 'Escape', label, icon: 'back', tone: 'back', title, run });

  /* the floors, at the same place in and out of build mode: all of them at once, the one above, the one under, a new one, this one */
  const fl = c.floors ?? { count: 1, up: false, down: false, others: [] };
  const floors = (previous: Command): Command => ({
    id: 'floors', label: 'Floor', icon: 'layers', tone: 'plan', title: 'The floors of the factory: see them all, go up or down, add one, name this one',
    menu: menu('Floor', {
      0: { id: 'all', label: 'Floors', icon: 'stack', tone: 'plan', disabled: fl.count < 2, title: fl.count < 2 ? 'This factory has one floor: New floor adds one' : 'Every floor of the factory at once: click one to go there (also O)', run: a.floorsView },
      1: { id: 'up', label: 'Go up', icon: 'up', tone: 'move', disabled: !fl.up, title: fl.up ? 'To the floor above (also PgUp)' : fl.count < 2 ? 'This factory has one floor' : 'This is the top floor', run: a.floorUp },
      2: { id: 'down', label: 'Go down', icon: 'down', tone: 'move', disabled: !fl.down, title: fl.down ? 'To the floor under this one (also PgDn)' : fl.count < 2 ? 'This factory has one floor' : 'This is the ground floor', run: a.floorDown },
      3: { id: 'new', label: 'New floor', icon: 'newfloor', tone: 'go', title: 'Add a floor on top of the others: it starts empty, with an Inbound zone of its own', run: a.newFloor },
      5: { id: 'edit', label: 'Edit', icon: 'edit', tone: 'station', title: 'This floor: its name, its colour, its place among the others; or remove it', run: a.editFloor },
      [BACK_SLOT]: previous,
    }),
  });
  /* a ticket or an item goes to another floor by a teleporter, or by hand: it then lands in that floor's Inbound */
  const SEND_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12];
  /* `count`: several tickets selected together, all sent at once */
  const sendTo = (count?: number): Command | null => {
    if (fl.others.length === 0) return null;
    const what = count ? `the ${count} tickets` : 'it', land = count ? 'they land' : 'it lands';
    return {
      id: 'send', label: 'Send to', icon: 'send', tone: 'plain', title: `Send ${what} to another floor of the factory: ${land} in that floor's Inbound, as one handed over does`,
      menu: menu('Send to', {
        ...Object.fromEntries(fl.others.slice(0, SEND_SLOTS.length).map((f, i) => [SEND_SLOTS[i]!, { id: `to-${f.id}`, label: f.label, icon: 'layers', tone: 'plan', title: `Send ${what} to ${f.name}: ${land} in its Inbound`, run: () => a.sendTo(f.id) } satisfies Command])),
        [BACK_SLOT]: back('Previous', count ? 'Back to the tickets' : 'Back to the ticket', a.back),
      }),
    };
  };

  /**
   * Delete, beside Give back: a second level asks first, Yes or No (No, or Escape, goes back). `tickets` are deleted for
   * good in Fleex, `items` archived (an item is not Fleex's to delete; it can be brought back).
   */
  const del = (tickets: number, items: number, previous: string): Command => {
    const what = [tickets && (tickets === 1 && !items ? 'this ticket' : `${tickets} ticket${tickets === 1 ? '' : 's'}`), items && `${items} item${items === 1 ? '' : 's'}`].filter(Boolean);
    const does = [tickets && `delete ${what[0]} for good`, items && `archive ${what[what.length - 1]}`].filter(Boolean).join(', ');
    const said = does.charAt(0).toUpperCase() + does.slice(1);
    return {
      id: 'delete', label: 'Delete', icon: 'trash', tone: 'danger', title: `${said} (asked first)${tickets ? ': a deleted ticket cannot be brought back' : ''}`,
      menu: menu('Delete', {
        0: { id: 'yes', label: 'Yes', icon: 'trash', tone: 'danger', title: `${said}${tickets ? '. It cannot be undone' : ''}`, run: a.deleteTickets },
        [BACK_SLOT]: back('No', `Keep ${tickets + items === 1 ? 'it' : 'them'}: back to the ${previous}`, a.back),
      }),
    };
  };

  /* Release: at once, or, out of a zone with several arms, by the arm picked (the floor shows their letters) */
  /* a named arm by its name, cut to fit its tile; the others by their letter */
  const exitLabel = (e: ZoneExit) => (e.label === e.letter ? `Release ${e.letter}` : e.label.length <= 18 ? e.label : `${e.label.slice(0, 18).trimEnd()}…`);
  const release = (title: string, exits: ZoneExit[] | undefined, what = 'it', go: (armId?: string) => void = (armId) => (armId ? a.release(armId) : a.release())): Command => {
    const base = { id: 'release', label: 'Release', icon: 'play', tone: 'go' } as const;
    if (!exits || exits.length < 2) return { ...base, title, run: () => go() };
    return {
      ...base, title: `${title}: pick the arm that takes ${what} out`,
      menu: menu('Release', {
        ...Object.fromEntries(exits.slice(0, SEND_SLOTS.length).map((e, i) => [SEND_SLOTS[i]!, { id: `by-${e.id}`, label: exitLabel(e), icon: 'play', tone: 'go', title: `Release ${what} by arm ${e.label}, to ${e.to}: that arm takes ${what}, whatever its conditions`, run: () => go(e.id) } satisfies Command])),
        /* as Release did before arms could be picked: the arms' conditions decide */
        8: { id: 'by-any', label: 'Any arm', icon: 'play', tone: 'plain', title: `Release ${what}: the first arm whose conditions hold takes ${what}`, run: () => go() },
        [BACK_SLOT]: back('Previous', 'Back', a.back),
      }),
    };
  };

  /* out of build mode, always at the same place: the next ticket that waits for someone */
  const next: Command = { id: 'next', also: 'N', label: 'Next', icon: 'person', tone: 'plan', disabled: !c.waiting, title: c.waiting ? 'Go to the next ticket that waits for you (Shift+N: the one before)' : 'No ticket waits for you', run: a.next };

  // ---------- several tickets ----------
  if (c.group && !c.building) {
    /* each command where a single ticket has it; it acts on those of the group it applies to */
    const g = c.group, of = (n: number) => (n === g.count ? `the ${n} tickets` : `${n} of the ${g.count} tickets`);
    return menu('Tickets', {
      0: g.release > 0 && release(`Let an arm take ${of(g.release)} out of their zone`, g.exits, 'them'),
      1: g.retry > 0 && { id: 'retry', label: 'Run again', icon: 'loop', tone: 'ticket', title: `Put back ${of(g.retry)}: their station runs on them again`, run: a.retry },
      6: { id: 'star', label: g.starred ? 'Unstar' : 'Star', icon: 'star', tone: 'plan', active: g.starred, title: g.starred ? 'Remove them from your favourites' : 'Make them favourites: they then carry their name on the floor', run: a.star },
      7: g.aside > 0 && { id: 'aside', label: 'Set aside', icon: 'person', tone: 'plan', title: `Keep ${of(g.aside)} in their station until you put them back; a run in progress is stopped`, run: a.setAside },
      8: del(g.count - (g.items ?? 0), g.items ?? 0, 'tickets'),
      9: { id: 'give', label: 'Give back', icon: 'give', tone: 'plain', title: `Take the ${g.count} tickets out of the Factory (asked first)`, run: a.giveBack },
      10: sendTo(g.count),
      [NEXT_SLOT]: next,
      [BACK_SLOT]: back('Previous', 'Back to the floor', a.deselect),
    });
  }

  // ---------- a ticket ----------
  if (c.ticket?.item && !c.building) {
    const t = c.ticket, url = c.ticket.item.url, first: Record<number, Command> = {};
    if (t.phase === 'review') t.outcomes.slice(0, 4).forEach((o, i) => { first[i] = { id: `decide-${i}`, label: o, icon: i ? 'loop' : 'check', tone: i ? 'ticket' : 'go', title: `Decide: ${o}`, run: () => a.resolve(o) }; });
    else if (t.phase === 'zone' && !t.released) first[0] = release('Let an arm take this item out now, without waiting for its conversation to be quiet', t.exits);
    else if (SET_ASIDE.includes(t.phase)) {
      /* as a ticket: the station runs again (with what it said before), or the item leaves by an outcome */
      first[0] = { id: 'retry', label: 'Run again', icon: 'loop', tone: 'go', title: 'The station runs on it again, told what it said before', run: a.retry };
      t.outcomes.slice(0, 4).forEach((o, i) => { first[i + 1] = { id: `as-${i}`, label: o, icon: 'exit', tone: 'ticket', title: `Send it on as "${o}": it leaves the station by that arm`, run: () => a.putBack(o) }; });
    }
    return menu('Item', {
      ...first,
      5: { id: 'open', label: 'Open', icon: 'open', tone: 'ticket', title: 'The item: what the Factory keeps of it, its tags, its source\'s fields, what stations said (also Enter)', run: a.openTicket },
      6: { id: 'source', label: 'Source', icon: 'exit', tone: 'ticket', disabled: !url, title: url ? 'Open it where it lives' : 'This item has no link to its source', run: a.openSource },
      9: { id: 'archive', label: 'Archive', icon: 'trash', tone: 'danger', title: 'Junk, or done with: it leaves the floor. A new message in its conversation brings it back', run: a.archive },
      10: sendTo(),
      [NEXT_SLOT]: next,
      [BACK_SLOT]: back('Previous', 'Back to the floor', a.deselect),
    });
  }
  if (c.ticket && !c.building) {
    const t = c.ticket, first: Record<number, Command> = {};
    if (t.phase === 'review') t.outcomes.slice(0, 4).forEach((o, i) => { first[i] = { id: `decide-${i}`, label: o, icon: i ? 'loop' : 'check', tone: i ? 'ticket' : 'go', title: `Decide: ${o}`, run: () => a.resolve(o) }; });
    else if (t.phase === 'zone' && t.releaseRun === 'failed') {
      /* its zone's agent failed on it: the zone keeps it aside, and a human says what becomes of it */
      first[0] = { id: 'retry-run', label: 'Retry', icon: 'loop', tone: 'go', title: "Run the zone's agent on it again, from its first try", run: () => a.releaseRun('retry') };
      first[1] = { id: 'let-out', label: 'Let it out', icon: 'play', tone: 'ticket', title: "Let it out now, without the zone's agent", run: () => a.releaseRun('skip') };
    }
    else if (t.phase === 'zone' && (!t.released || t.picked)) first[0] = release(t.picked ? `Released by arm ${t.picked}: pick another arm, or let the conditions decide` : 'Let an arm take this ticket out of its zone', t.exits);
    else if (SET_ASIDE.includes(t.phase)) {
      /* set aside in its station: back for another run, or out by the arm of an outcome, as done by hand */
      first[0] = { id: 'retry', label: 'Run again', icon: 'loop', tone: 'go', title: 'Put it back: the station runs on it again', run: a.retry };
      t.outcomes.slice(0, 4).forEach((o, i) => { first[i + 1] = { id: `as-${i}`, label: o, icon: 'exit', tone: 'ticket', title: `Put it back as "${o}": it leaves the station by that arm, as done by hand`, run: () => a.putBack(o) }; });
    }
    return menu('Ticket', {
      ...first,
      5: { id: 'open', label: 'Open', icon: 'open', tone: 'ticket', title: 'The ticket, its thread and its actions, without leaving the floor (also a double-click; Enter talks to it)', run: a.openTicket },
      6: t.favorite === null ? null : { id: 'star', label: t.favorite ? 'Unstar' : 'Star', icon: 'star', tone: 'plan', active: t.favorite, title: t.favorite ? 'Remove from your favourites' : 'Make it a favourite: it then carries its name on the floor', run: a.star },
      7: t.canAside ? { id: 'aside', label: 'Set aside', icon: 'person', tone: 'plan', title: t.phase === 'running' ? 'Stop the run and keep the ticket in its station until you put it back' : 'Keep the ticket in its station until you put it back', run: a.setAside } : null,
      8: del(1, 0, 'ticket'),
      9: { id: 'give', label: 'Give back', icon: 'give', tone: 'plain', title: 'Take this ticket out of the Factory', run: a.giveBack },
      10: sendTo(),
      [NEXT_SLOT]: next,
      [BACK_SLOT]: back('Previous', 'Back to the floor', a.deselect),
    });
  }

  /* at the place where a ticket has Open: the popup of what is selected */
  const edit: Command = { id: 'edit', label: 'Edit', icon: 'edit', tone: 'station', title: 'Its settings, the tickets it holds and what it did, in a popup over the floor (also Enter, or a double-click)', run: () => a.openMachine() };
  /*
   * The second line of the card is the popup's: one key a tab, in the popup's own order (five at most, the line's
   * length), so one lands on the tab one means; Edit alone for a popup that has no tab.
   */
  const doors = (here: boolean): Record<number, Command | false> => {
    const mc = c.machine;
    if (!here || !mc?.popup) return {};
    const tabs = (mc.tabs ?? []).slice(0, 5);
    if (!tabs.length) return { 5: edit };
    return Object.fromEntries(tabs.map((t, i) => [5 + i, { id: `tab-${t.id}`, label: t.label, icon: t.icon, tone: 'station', title: `Open its popup on ${t.label}${i === 0 ? ' (Enter and a double-click open it where it was left)' : ''}`, run: () => a.openMachine(t.id) } satisfies Command]));
  };
  /* an exit's double-click is what left by it; its settings are Edit */
  const exitEdit: Command = { ...edit, title: 'Its name and size, in a popup over the floor' };

  // ---------- the floor, out of build mode ----------
  if (!c.building) {
    if (c.machine) {
      const off = c.machine.power === 'off';
      return menu('Machine', {
        0: c.machine.kind === 'intake' ? { id: 'new-item', label: 'New item', icon: 'newticket', tone: 'go', title: 'Make an item of this source by hand, as its connector would send it', run: a.newItem }
          : c.machine.kind === 'desk' ? { id: 'new-ticket', label: 'New ticket', icon: 'newticket', tone: 'go', title: 'Create a ticket at this desk: it is born here, with the desk\'s board, type and priority', run: a.newTicket }
          : c.machine.kind === 'zone' && c.machine.lot ? { id: 'form-lot', label: 'Form lot', icon: 'play', tone: 'go', disabled: !c.machine.waiting || c.machine.lot !== 'none', title: LOT_TITLE[c.machine.lot], run: a.formLot }
          : c.machine.kind === 'zone' && (c.machine.exits?.length ?? 0) >= 2 ? { ...release('Let out every ticket waiting here', c.machine.exits, 'them', (armId) => (armId ? a.releaseAll(armId) : a.releaseAll())), disabled: !c.machine.waiting }
          : c.machine.kind === 'zone' ? { id: 'release-next', label: 'Release 1', icon: 'play', tone: 'go', disabled: !c.machine.waiting, title: 'Release the ticket that has waited longest', run: a.releaseNext }
          : c.machine.kind === 'scheduler' ? { id: 'run-now', label: 'Run now', icon: 'play', tone: 'go', disabled: !!c.machine.runNow, title: c.machine.runNow ? `Run now: ${c.machine.runNow}` : 'Start a run now, beside those running: its agent proposes one ticket, born on this dock', run: a.runNow }
          : c.machine.kind === 'exit' ? { id: 'view-exit', label: 'View', icon: 'list', tone: 'ticket', title: 'What left by this exit over the period: the tickets it shipped, the items archived there, the throughput (also Enter, or a double-click)', run: a.viewExit }
          : c.machine.power ? { id: 'power', label: off ? 'Start' : 'Stop', icon: off ? 'play' : 'stop', tone: off ? 'go' : 'danger', title: off ? 'Start the station again: it runs on the tickets it holds' : 'Stop the station: it keeps taking tickets in and starts nothing on them; what runs finishes', run: a.power }
          : null,
        /* an exit's Edit is under E, beside View; everywhere else it is where a ticket has Open */
        /* an intake: what it let in that was archived since */
        1: c.machine.kind === 'intake' ? { id: 'archived-here', label: 'Archived', icon: 'list', tone: 'plain', title: 'The items this intake let in that were archived over the period: by hand, by an exit; open one, or bring it back', run: a.archivedHere } : null,
        2: c.machine.kind === 'exit' && c.machine.popup && exitEdit,
        ...doors(c.machine.kind !== 'exit'),
        [NEXT_SLOT]: next,
        [BACK_SLOT]: back('Previous', 'Back to the floor', a.deselect),
      });
    }
    return menu('Factory', {
      0: { id: 'intake', label: 'Intake', icon: 'inbound', tone: 'ticket', title: 'Hand tickets over to the Factory: they land in Inbound', run: a.intake },
      1: { id: 'tickets', also: 'Tab', label: 'Tickets', icon: 'list', tone: 'ticket', title: 'Every ticket on the floor, as a list to filter and to jump from', run: a.tickets },
      2: { id: 'floor', label: 'Stats', icon: 'coin', tone: 'plain', title: 'What the floor did over the period, where tickets stand, and its safety limits', run: a.floor },
      3: { id: 'limits', label: 'Limits', icon: 'gauge', tone: 'plain', title: 'How many runs the floor may start per hour, and how many at once', run: a.limits },
      4: { id: 'new-ticket', label: 'New ticket', icon: 'newticket', tone: 'go', title: 'Create a ticket on the floor: at your first desk, or in Inbound when there is none (select a desk to create at that one)', run: a.newTicket },
      /* beside Exits */
      6: { id: 'archived', label: 'Archived', icon: 'list', tone: 'plain', title: 'The items archived over the period: by hand, by an exit; open one, or bring it back', run: a.archived },
      /* under Stats */
      7: { id: 'exits', label: 'Exits', icon: 'exit', tone: 'plain', title: 'What left by every exit of the floor over the period, exit by exit: the tickets shipped, the throughput', run: a.exits },
      9: floors(back('Previous', 'Back to the floor', a.back)),
      [NEXT_SLOT]: next,
      /* the way into build mode is where the way out of it is */
      [BACK_SLOT]: { id: 'build', label: 'Build', icon: 'build', tone: 'go', title: 'Lay belts, arms, stations and zones', run: a.build },
    });
  }

  // ---------- build mode: one frame, whatever the menu ----------
  /* copy, cut and paste are on the keyboard only, and a click or a drag selects: none of them takes a place on the card */
  const selected = c.tool === 'select' && (c.many > 1 || !!c.machine);
  const frame = (title: string, top: Record<number, Command | null | false>, last: Command): Menu => menu(title, {
    ...top,
    [UNDO_SLOT]: { id: 'undo', label: 'Undo', icon: 'undo', tone: 'plain', disabled: !c.undoable, title: `Take back the last change to the floor (also ${c.mod}Z)`, run: a.undo },
    [REDO_SLOT]: { id: 'redo', label: 'Redo', icon: 'redo', tone: 'plain', disabled: !c.redoable, title: `Put back the change you took back (also ${c.mod}Shift+Z)`, run: a.redo },
    [BACK_SLOT]: last,
  });
  const place = (id: Tool, label: string, tone: Command['tone'], title: string): Command => ({ id, label, icon: id, tone, active: c.tool === id, title, run: () => a.tool(id) });
  const previous = back('Previous', 'Back to the build menu', a.back);

  if (selected) {
    const turns = c.many <= 1 && (c.machine?.kind === 'belt' || c.machine?.kind === 'arm');
    return frame(c.many > 1 ? 'Selection' : 'Machine', {
      0: turns && { id: 'turn', label: 'Turn', icon: 'rotate', tone: 'move', title: 'Quarter turn', run: a.turn },
      1: !!c.speed && { id: 'speed', label: c.speed === 'up' ? 'Speed up' : 'Slow down', icon: c.speed === 'up' ? 'fastbelt' : 'belt', tone: 'move', title: c.speed === 'up' ? 'Make the belts and arms selected fast: twice as fast' : 'Make the belts and arms selected plain again', run: a.speed },
      4: { id: 'remove', also: 'Delete', label: 'Remove', icon: 'trash', tone: 'danger', title: c.many > 1 ? `Remove the ${c.many} selected machines` : c.machine?.kind === 'area' ? 'Remove this area: the machines on it stay' : 'Remove this machine from the floor', run: a.remove },
      /* the second line is the popup's tabs: Export stands on the first */
      ...(c.many <= 1 && c.machine ? doors(true) : {}),
      3: { id: 'export', label: 'Export', icon: 'give', tone: 'plain', title: c.many > 1 ? `Download the ${c.many} machines selected as a JSON file, to import elsewhere` : 'Download this machine as a JSON file, to import elsewhere', run: a.exportFloor },
    }, back('Previous', 'Back to the build menu', a.deselect));
  }

  /* what goes on a line of belts is in Move: the gantry that sets, like the toll */
  const move = frame('Move', {
    0: place('belt', 'Belt', 'move', 'Drag to lay belts: each tile points the way you drag'),
    1: place('arm', 'Arm', 'move', 'Takes from the tile behind it, drops on the tile in front'),
    2: place('bridge', 'Bridge', 'move', 'Where two belts cross: each ticket goes straight across, the lines do not mix'),
    3: place('teleporter', 'Teleporter', 'move', 'A jump across the floor: a departure sends its ticket to the arrival it is set to. Its popup says which of the two it is'),
    4: place('set', 'Set', 'move', 'A gantry over a belt: it sets fields and tags on every ticket that goes under it, without stopping it'),
    5: place('fastbelt', 'Fast belt', 'move', 'Belts that carry tickets twice as fast. Drag to lay them; over belts already there, it speeds them up'),
    6: place('fastarm', 'Fast arm', 'move', 'An arm that swings twice as fast: a blue pivot, and a blue trail as it swings'),
    7: place('toll', 'Toll', 'move', 'A gantry that sets things on a ticket, then takes it off the belt when a condition holds: what stops a loop'),
    9: { id: 'face', label: `Face ${ARROW[c.dir]}`, icon: 'rotate', tone: 'plain', title: 'Turn what you place, a quarter turn (also a right click while it is in hand). An arm finds its own way from what is round it: from a station, a zone or a belt that ends on it, away from it; turned by hand, it stays as turned', run: a.face },
  }, previous);
  const station = frame('Station', {
    0: place('agent', 'Agent', 'station', 'A station that runs a persona on the ticket'),
    1: place('skill', 'Skill', 'station', 'A station that runs a skill'),
    2: place('panel', 'Panel', 'station', 'A station that runs a panel of personas'),
    3: place('script', 'Script', 'station', 'A station that runs shell commands in the ticket\'s worktrees or its workspace: tests, a build, anything'),
    4: place('gate', 'Gate', 'station', 'Waits for your decision; each outcome leaves by its own arm'),
    5: place('qualify', 'Qualify', 'station', 'An agent station, its instructions written: it links the repositories, estimates the complexity on history and tags what the ticket needs, for a Dispatch further on. Choose its persona'),
    6: place('dispatch', 'Dispatch', 'station', 'Sends each ticket to a lane by rules on what it is (complexity, type, tags, the outcome before): the first rule that holds wins. No agent runs'),
    7: place('jev', 'Jev', 'station', 'Asks Jev closed questions about the ticket (a choice, a yes or no, a score) and sends it to a lane from the answers: its own table decides, Jev never names an arm'),
    8: place('split', 'Splitter', 'station', 'Makes several tickets of one. Its agent reads the ticket and proposes; the Factory creates the tickets (gathered in an epic, or not), says in each where it comes from, and cancels the ticket they replace. Choose its persona'),
    /* no status station any more: a Set gantry on a belt does it (one already built still works) */
  }, previous);
  const where = frame('Place', {
    0: place('zone', 'Zone', 'area', 'Tickets wait here until released'),
    1: place('exit', 'Exit', 'area', 'Hands the ticket back to Fleex, set to done or cancelled'),
    2: place('label', 'Label', 'area', 'A name on the floor'),
    3: place('area', 'Area', 'area', 'Drag a rectangle on the floor: a part of it with a name and a colour, a line or a team. Machines stand on it; nothing runs on it'),
  }, previous);
  /* where tickets and items are born: each puts them on the floor, and an arm takes them out */
  const inbound = frame('Inbound', {
    0: place('desk', 'Desk', 'area', 'Where tickets are born: New ticket opens the creation form on it, with its board, type and priority, and an arm takes the ticket out'),
    1: place('intake', 'Intake', 'area', 'Where items of one source come in (Slack, Gmail, GitHub): they wait while the conversation moves, what its rules recognise is dropped'),
    2: place('scheduler', 'Scheduler', 'area', 'A dock with a clock and an agent: at the times you set (or on Run now) its persona proposes one ticket, which is born here and an arm takes it out. Placed off'),
    3: place('webhook', 'Webhook', 'area', 'Where tickets come in from another tool: each call to its address, with its key, creates a ticket here, and an arm takes it out'),
    4: place('github', 'GitHub', 'area', 'GitHub Intake: a dock that pulls a GitHub Project with a filter; each issue entering the filter becomes a ticket here, and an arm takes it out'),
  }, previous);

  const inHand = c.tool !== 'select';
  return frame('Build', {
    0: { id: 'move', label: 'Move', icon: 'belt', tone: 'move', title: 'What carries tickets: belts, bridges, arms, teleporters, and the gantries that go on a belt', menu: move },
    1: { id: 'station', label: 'Station', icon: 'agent', tone: 'station', title: 'What works on tickets: agents, skills, panels, scripts, gates, status changes', menu: station },
    2: { id: 'place', label: 'Place', icon: 'zone', tone: 'area', title: 'Where tickets wait or leave, names on the floor, and areas', menu: where },
    3: { id: 'inbound', label: 'Inbound', icon: 'inbound', tone: 'area', title: 'Where tickets and items come from: desks, intakes, schedulers, webhooks, GitHub', menu: inbound },
    5: { id: 'plan', label: 'Plan', icon: 'plan', tone: 'plan', title: 'Turn one of your workflows into machines and put them on the floor', run: a.plan },
    6: { id: 'export', label: 'Export', icon: 'give', tone: 'plain', title: 'Download the floor as a JSON file: its machines and their settings, not the tickets. To share it, or keep a copy', run: a.exportFloor },
    7: { id: 'import', label: 'Import', icon: 'inbound', tone: 'plain', title: 'Read a floor from a JSON file: in place of this one, or in hand. What this instance does not have (a persona, a skill, a board) is taken off the machines, and they show it', run: a.importFloor },
    9: floors(previous),
    13: { ...place('erase', 'Erase', 'danger', 'Click or drag to remove machines') },
  }, inHand ? back('Cancel', 'Put down what is in hand', a.select) : back('Done', 'Leave build mode', a.done));
}
