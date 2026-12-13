/**
 * Update (`done-update`): install.sh already pulled, installed and built; this
 * runs the pending migrations and says so. No question, no suggestion (D12).
 */
import fs from 'node:fs';
import { styleText } from 'node:util';
import type { InstallContext } from '../context.ts';
import { MARKETPLACE_NAME } from '../context.ts';
import type { InstallerStep } from '../step.ts';
import { appendLog, installLogPath, migrationScript } from './storage.ts';
import { MARKETPLACE_ADD_COMMAND } from './marketplace.ts';
import { tildify } from '../lib/paths.ts';

/** `KEY=value` lines of a legacy `.env`, quotes stripped. */
export function parseDotEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

/**
 * The environment migrations run with: the default workspace of
 * workspaces.json, else the legacy per-repo `.env`; null when neither exists.
 */
export function migrationEnv(ctx: InstallContext): Record<string, string> | null {
  const { workspacesFile, legacyEnvFile, dbFile } = ctx.paths;
  if (fs.existsSync(workspacesFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(workspacesFile, 'utf8')) as { workspaces?: Array<{ is_default?: boolean; env?: Record<string, string> }> };
      const list = Array.isArray(raw.workspaces) ? raw.workspaces : [];
      const def = list.find((w) => w.is_default) ?? list[0];
      const env = { ...(def?.env ?? {}) };
      if (!env['FLEEX_SQLITE_PATH']) env['FLEEX_SQLITE_PATH'] = dbFile;
      return env;
    } catch {
      return { FLEEX_SQLITE_PATH: dbFile };
    }
  }
  if (fs.existsSync(legacyEnvFile)) {
    return { ...parseDotEnv(fs.readFileSync(legacyEnvFile, 'utf8')), FLEEX_SQLITE_PATH: dbFile };
  }
  return null;
}

function marketplaceRegistered(file: string): boolean {
  try {
    return fs.readFileSync(file, 'utf8').includes(`"${MARKETPLACE_NAME}"`);
  } catch {
    return false;
  }
}

export const updateStep: InstallerStep = {
  id: 'update',
  title: 'Update',
  shouldRun: (ctx) => ctx.mode === 'update',
  async run(ctx, ui) {
    const sha = ctx.system.run('git', ['-C', ctx.paths.repoDir, 'rev-parse', '--short', 'HEAD']).stdout.trim();
    const branch = ctx.system.run('git', ['-C', ctx.paths.repoDir, 'rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim() || 'main';
    ui.section('Updating fleex');
    ui.line(`Pulled latest (${branch}${sha ? ` @ ${sha}` : ''})`, 'ok');
    ui.line('Dependencies up to date', 'ok');

    const env = migrationEnv(ctx);
    if (env) {
      const r = ctx.system.run('bun', ['--conditions', 'development', migrationScript(ctx)], {
        cwd: ctx.paths.repoDir,
        env: { ...process.env, ...env },
      });
      appendLog(ctx, 'migrations (update)', r.stdout + r.stderr);
      if (r.code === 0) ui.line('Migrations checked', 'ok');
      else ui.line(`Migrations failed — details in ${tildify(installLogPath(ctx), ctx.paths.home)}`, 'warn');
    }

    ui.success('fleex updated successfully!');
    if (!marketplaceRegistered(ctx.paths.marketplacesFile)) {
      ui.line(`Add the default marketplace: ${MARKETPLACE_ADD_COMMAND}`);
    }
    ui.line('Start the stack:');
    ui.line(`  ${styleText('cyan', 'fleex start')}`);
    ui.outro('Your repos are unchanged. Add more with fleex repo register.');
  },
  summary: () => '',
};
