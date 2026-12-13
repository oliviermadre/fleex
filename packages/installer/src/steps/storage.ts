/**
 * Storage: no question, the writes. Migrations, `app_config`, `workspaces.json`
 * and the default personas and board, all in the SQLite file chosen at You.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { InstallContext } from '../context.ts';
import { StepFailed, type InstallerStep } from '../step.ts';
import { tildify } from '../lib/paths.ts';

export const installLogPath = (ctx: InstallContext): string => path.join(ctx.paths.fleexHome, 'install.log');

/** Append a command's output to ~/.fleex/install.log, the file users send when something fails. */
export function appendLog(ctx: InstallContext, title: string, output: string): void {
  try {
    fs.appendFileSync(installLogPath(ctx), `\n── ${title} (${new Date().toISOString()})\n${output}\n`);
  } catch {
    /* the log is a convenience */
  }
}

export function migrationScript(ctx: InstallContext): string {
  return path.join(ctx.paths.repoDir, 'packages/server/src/infrastructure/migrations/cli-migrate.ts');
}

export const storageStep: InstallerStep = {
  id: 'storage',
  title: 'Storage',
  shouldRun: (ctx) => ctx.mode === 'fresh',
  async run(ctx, ui) {
    const { sqlitePath, basePath, displayName, mentionName } = ctx.answers;
    const spinner = ui.spinner('Creating your database…');
    fs.mkdirSync(ctx.paths.fleexHome, { recursive: true });
    fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });

    const migrate = ctx.system.run('bun', ['--conditions', 'development', migrationScript(ctx)], {
      cwd: ctx.paths.repoDir,
      env: { ...process.env, FLEEX_STORAGE_DRIVER: 'sqlite', FLEEX_SQLITE_PATH: sqlitePath },
    });
    appendLog(ctx, 'migrations', migrate.stdout + migrate.stderr);
    if (migrate.code !== 0) {
      spinner.stop("Couldn't create the database", 'error');
      throw new StepFailed(
        "Couldn't create the database (migrations failed)",
        `Details: ${tildify(installLogPath(ctx), ctx.paths.home)}`,
      );
    }

    ctx.store.writeAppConfig(sqlitePath, {
      basePath,
      defaultShell: ctx.shell,
      humanDisplayName: displayName,
      humanMentionName: mentionName,
    });
    ctx.store.writeWorkspaces(ctx.paths.workspacesFile, { basePath, sqlitePath });
    ctx.store.seed(sqlitePath, mentionName);
    spinner.stop('Database ready, default personas and board created');
  },
  summary: (ctx) =>
    ctx.interactive
      ? `SQLite · ${tildify(ctx.answers.sqlitePath, ctx.paths.home)}`
      : `SQLite at ${tildify(ctx.answers.sqlitePath, ctx.paths.home)}`,
};
