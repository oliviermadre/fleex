import { Option } from 'commander';
import type { CommandDef } from '../../core/types.ts';
import { runStart, type StartOptions } from './_impl.ts';
import { addStreamDeckOptions } from '../../core/stream-deck.ts';

const def: CommandDef = {
  name: 'start',
  access: 'write',
  description: 'Start all services (gateway, server, web) for the current instance',
  setup(cmd) {
    cmd.addOption(new Option('--port <port>', 'Force the web (Vite) service to use a specific port'));
    cmd.option('--desktop', 'Open the Electron desktop window after the stack is healthy');
    addStreamDeckOptions(cmd);
    cmd.option('--allow-duplicate', 'Start even if another instance already runs on the same workspace data');
    cmd.option('--workspace <name>', 'Use the named workspace from ~/.fleex/workspaces.json (defaults to the is_default workspace)');
  },
  action: async (opts: StartOptions) => {
    await runStart(opts);
  },
};

export default def;
