import type { Command } from 'commander';
import chalk from 'chalk';
import type { CommandDef } from '../../../core/types.ts';

const SECTION = chalk.bold.yellow;
const DIM = chalk.dim;

const def: CommandDef = {
  name: 'chief',
  description: 'The chiefs of the Factory — the chief mode, what they did and propose, deposits, receipts, the handover',
  isParent: true,
  extraHelp: `\n${SECTION('Examples:')}
  ${DIM('$')} fleex factory chief mode on                ${DIM('# the chiefs act where they cover; `off` = the floor as before chiefs')}
  ${DIM('$')} fleex factory chief features --on andon,gates ${DIM('# one switch per feature; none is on at first')}
  ${DIM('$')} fleex factory chief list                   ${DIM('# each chief: duty, what it covers, its day')}
  ${DIM('$')} fleex factory chief cases --kind andon     ${DIM('# its registry: answers, drafts, passes')}
  ${DIM('$')} fleex factory chief send <case>            ${DIM('# send a draft as yours (--text to change it)')}
  ${DIM('$')} fleex factory chief contest <case> --reason "wrong"
  ${DIM('$')} fleex factory chief proposals              ${DIM('# what it proposes; accept/dismiss <case>')}
  ${DIM('$')} fleex factory chief deposit Ada "Export to CSV" --description "…"
  ${DIM('$')} fleex factory chief receipt 42             ${DIM('# what was done, the way ahead, who decides')}
  ${DIM('$')} fleex factory chief handover --hours 12    ${DIM('# what happened while you were away')}
`,
  action: (...args: unknown[]) => { (args[args.length - 1] as Command).outputHelp(); },
};

export default def;
