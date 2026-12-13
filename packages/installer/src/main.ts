#!/usr/bin/env bun
/**
 * The fleex installer app. install.sh bootstraps git, bun, the clone and the
 * dependencies, then hands over here:
 *
 *   bun packages/installer/src/main.ts --mode fresh|update [--non-interactive]
 */
import os from 'node:os';
import path from 'node:path';
import type { InstallContext, Paths } from './context.ts';
import { parseArgs } from './main-args.ts';
import { createGhClient } from './gh.ts';
import { realSystem } from './system.ts';
import { sqliteStore } from './store-sqlite.ts';
import { readState } from './state.ts';
import { runSteps } from './runner.ts';
import { STEPS } from './steps/index.ts';
import { createClackUi } from './ui/clack-ui.ts';
import { createPlainUi } from './ui/plain-ui.ts';
import { defaultMention, resolveRcFile } from './lib/paths.ts';

function buildPaths(): Paths {
  const home = os.homedir();
  const fleexHome = process.env['FLEEX_HOME'] ?? path.join(home, '.fleex');
  const repoDir = path.join(fleexHome, 'repo');
  return {
    home,
    fleexHome,
    repoDir,
    binDir: path.join(fleexHome, 'bin'),
    dbFile: path.join(fleexHome, 'fleex.db'),
    workspacesFile: path.join(fleexHome, 'workspaces.json'),
    marketplacesFile: path.join(fleexHome, 'marketplaces.json'),
    stateFile: path.join(fleexHome, 'install-state.json'),
    legacyEnvFile: path.join(repoDir, '.env'),
  };
}

async function main(): Promise<number> {
  const { mode, interactive } = parseArgs(process.argv.slice(2));
  const paths = buildPaths();
  const state = readState(paths.stateFile);
  const gitName = realSystem.run('git', ['config', '--global', 'user.name']).stdout.trim();
  const displayName = state.answers.displayName ?? (gitName || os.userInfo().username);

  // install.sh detects the shell even when $SHELL is unset (containers).
  const shell = process.env['FLEEX_SHELL'] || process.env['SHELL'] || '/bin/sh';

  const ctx: InstallContext = {
    mode,
    interactive,
    paths,
    shell,
    rcFile: resolveRcFile(process.env, shell, paths.home),
    answers: {
      displayName,
      mentionName: state.answers.mentionName ?? defaultMention(displayName),
      basePath: state.answers.basePath ?? path.join(paths.home, 'projects'),
      sqlitePath: state.answers.sqlitePath ?? paths.dbFile,
    },
    state,
    system: realSystem,
    gh: createGhClient(realSystem),
    store: sqliteStore,
    now: () => new Date(),
    results: { tools: [], repositories: null, marketplaceRegistered: false, installFinished: false },
  };
  const ui = interactive ? createClackUi() : createPlainUi();
  const { code } = await runSteps(STEPS, ctx, ui);
  return code;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
