import type { Command } from 'commander';
import chalk from 'chalk';
import type { CommandDef } from '../../../core/types.ts';

const SECTION = chalk.bold.yellow;
const DIM = chalk.dim;

const def: CommandDef = {
  name: 'floor',
  description: 'The floors of the factory — list them, add one on top, rename, repaint or reorder one, remove one',
  isParent: true,
  extraHelp: `\n${SECTION('Examples:')}
  ${DIM('$')} fleex factory floor list                      ${DIM('# every floor from the ground up, and what stands on each')}
  ${DIM('$')} fleex factory floor create "QA" --color "#34d399"
  ${DIM('$')} fleex factory floor edit QA --name "QA & release"
  ${DIM('$')} fleex factory floor edit 3 --down             ${DIM('# one floor lower; --position 1 makes it the ground floor')}
  ${DIM('$')} fleex factory floor remove QA                 ${DIM('# what stood on it goes to the home floor\'s Inbound')}
  ${DIM('$')} fleex factory ticket move 42 --floor QA       ${DIM('# send a ticket to another floor: it lands in its Inbound')}
  ${DIM('$')} fleex factory machine list --floor 2          ${DIM('# most commands take --floor')}

${SECTION('Notes:')}
  A factory has one floor or several (24 at most). Each has its own machines, its own
  Inbound and its own tickets; the run limits and the emergency stop hold for the whole
  factory. A floor is named by its number counted from the ground (${DIM('1')}), its name, or its
  id. A ticket changes floor through a teleporter whose arrival stands on another floor
  (${DIM('machine edit <departure> --spec \'{"to":"<arrival id>","toFloor":"<floor id>"}\'')}), or by
  hand with ${DIM('ticket move --floor')}. The home floor, the one a factory starts with, cannot
  be removed: it is where the tickets of a removed floor go.
`,
  action: (...args: unknown[]) => {
    const cmd = args[args.length - 1] as Command;
    cmd.outputHelp();
  },
};

export default def;
