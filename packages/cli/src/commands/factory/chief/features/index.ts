import chalk from 'chalk';
import type { CommandDef } from '../../../../core/types.ts';
import { die, present } from '../../../../core/colors.ts';
import { apiGet, apiPost } from '../../../../core/api.ts';
import { fx } from '../../_shared.ts';

/** The chiefs' features, one switch each, in the order the pistes came; what each does, in a line. */
export const FEATURES: { key: string; what: string }[] = [
  { key: 'andon', what: 'answer (or draft) the questions the agents ask' },
  { key: 'gates', what: 'watch, then decide, at the gates delegated to them (the ladder)' },
  { key: 'receipt', what: 'take deposits, and give a ticket its receipt' },
  { key: 'atelier', what: 'convene workbenches of personas on a ticket' },
  { key: 'who', what: 'paint who decides where (the lens)' },
  { key: 'handover', what: 'tell what happened while you were away' },
  { key: 'kaizen', what: 'propose improvements, and try variants of a station' },
  { key: 'multi', what: 'several chiefs share the factory (off: only the first one placed acts)' },
];

const list = (v?: string) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

const def: CommandDef = {
  workspaceAware: true,
  name: 'features',
  access: 'write',
  description: 'Show or switch the chiefs\' features one by one (each acts only with the chief mode on and itself on; all start off)',
  setup(cmd) {
    cmd.option('--on <features>', 'features to switch on, comma-separated (or `all`)');
    cmd.option('--off <features>', 'features to switch off, comma-separated (or `all`)');
  },
  action: async (opts: { on?: string; off?: string }) => {
    const keys = FEATURES.map((f) => f.key), expand = (v?: string) => (v === 'all' ? keys : list(v));
    const on = expand(opts.on), off = expand(opts.off), bad = [...on, ...off].filter((k) => !keys.includes(k));
    if (bad.length) die(`No such feature: ${bad.join(', ')}. Features: ${keys.join(', ')}.`);
    const res = on.length || off.length
      ? await apiPost<{ on: boolean; features: Record<string, boolean> }>(fx('/chief/features'), { on, off })
      : await apiGet<{ on: boolean; features: Record<string, boolean> }>(fx('/chief/features'));
    present(res, () => {
      console.log(res.on ? chalk.green('Chief mode ON') : chalk.yellow('Chief mode OFF: no feature acts until `fleex factory chief mode on`.'));
      for (const f of FEATURES) console.log(`  ${res.features[f.key] ? chalk.green('● on ') : chalk.dim('○ off')}  ${chalk.bold(f.key.padEnd(9))} ${chalk.dim(f.what)}`);
    });
  },
};
export default def;
