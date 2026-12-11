import type { Command } from 'commander';
import chalk from 'chalk';
import type { CommandDef } from '../../core/types.ts';

const SECTION = chalk.bold.yellow;
const DIM = chalk.dim;

const def: CommandDef = {
  name: 'deliverable',
  description: 'Deliverables across every ticket and routine run — search, show, edit, versions, diff (ticket-scoped writes: `fleex ticket deliverable`)',
  isParent: true,
  extraHelp: `\n${SECTION('Examples:')}
  ${DIM('$')} fleex deliverable search --q "Wispr" --type transcript       ${DIM('# newest first')}
  ${DIM('$')} fleex deliverable search --origin routine --limit 5
  ${DIM('$')} fleex deliverable show <uuid> --content-only
  ${DIM('$')} fleex deliverable show <uuid> --version 2                    ${DIM('# one past version')}
  ${DIM('$')} fleex deliverable edit <uuid> --file ./spec.md --name "Add period filters"
  ${DIM('$')} fleex deliverable edit <uuid> --replace "current month" --with "previous month"
  ${DIM('$')} fleex deliverable versions <uuid>                            ${DIM('# v | name | status | author | date')}
  ${DIM('$')} fleex deliverable diff <uuid> 2 3                            ${DIM('# one number: that version → current')}
`,
  action: (...args: unknown[]) => {
    (args[args.length - 1] as Command).outputHelp();
  },
};

export default def;
