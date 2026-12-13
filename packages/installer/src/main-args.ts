import type { InstallMode } from './context.ts';

/** `--mode fresh|update [--non-interactive]`, as install.sh passes them. */
export function parseArgs(argv: string[]): { mode: InstallMode; interactive: boolean } {
  const i = argv.indexOf('--mode');
  const mode: InstallMode = i !== -1 && argv[i + 1] === 'update' ? 'update' : 'fresh';
  return { mode, interactive: !argv.includes('--non-interactive') };
}
