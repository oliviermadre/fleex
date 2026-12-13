/** Prerequisites, You, Storage, Done and Update: same answers and writes as before, new presentation. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { youStep } from '../src/steps/you.ts';
import { prerequisitesStep, rootPrefix, ghAptScript } from '../src/steps/prerequisites.ts';
import { storageStep } from '../src/steps/storage.ts';
import { marketplaceStep } from '../src/steps/marketplace.ts';
import { doneStep } from '../src/steps/done.ts';
import { updateStep, migrationEnv, parseDotEnv } from '../src/steps/update.ts';
import { StepFailed } from '../src/step.ts';
import { defaultMention, expandHome, normalizeMention, rcFileFor, reloadCommand, resolveRcFile, tildify } from '../src/lib/paths.ts';
import { parseArgs } from '../src/main-args.ts';
import { BACK } from '../src/ui/ui.ts';
import { ScriptedUi, makeContext, fakeSystem } from './helpers.ts';

describe('You', () => {
  it('keeps the pre-filled answers with a single choice', async () => {
    const ctx = makeContext();
    const ui = new ScriptedUi(['keep']);
    await youStep.run(ctx, ui);
    expect(ui.prompts[0]!.options).toEqual(['Keep and continue', 'Edit a field']);
    expect(ui.output.some((l) => l.includes('@camille'))).toBe(true);
    expect(youStep.summary(ctx)).toBe('Camille Durand (@camille)');
  });

  it('edits one field, normalising a mention typed with @ and capitals', async () => {
    const ctx = makeContext();
    await youStep.run(ctx, new ScriptedUi(['edit', 'mentionName', '@Camille', 'keep']));
    expect(ctx.answers.mentionName).toBe('camille');
  });

  it('refuses an empty display name and stays in the field', async () => {
    const ctx = makeContext();
    const ui = new ScriptedUi(['edit', 'displayName', '  ', 'Cam', 'keep']);
    await youStep.run(ctx, ui);
    expect(ui.prompts.find((p) => p.kind === 'text')!.errors).toEqual(['Type a name, e.g. Camille']);
    expect(ctx.answers.displayName).toBe('Cam');
  });

  it('expands ~ in paths', async () => {
    const ctx = makeContext();
    await youStep.run(ctx, new ScriptedUi(['edit', 'basePath', '~/code', 'keep']));
    expect(ctx.answers.basePath).toBe('/home/camille/code');
  });

  it('Esc does nothing here: no screen of this step offers a way back', async () => {
    const ui = new ScriptedUi([BACK]);
    await expect(youStep.run(makeContext(), ui)).rejects.toThrow('has no back');
  });
});

describe('Prerequisites', () => {
  it('asks before installing a missing required tool and stops with its install hint on refusal', async () => {
    const ctx = makeContext({ system: fakeSystem({ has: (t) => t !== 'tmux' }) });
    const ui = new ScriptedUi([false]);
    const error = await prerequisitesStep.run(ctx, ui).catch((e: unknown) => e);
    expect(ui.prompts[0]).toMatchObject({ kind: 'confirm', message: 'Install tmux now?', initialValue: true });
    expect(error).toBeInstanceOf(StepFailed);
    expect((error as Error).message).toMatch(/^tmux is required\. Install it with: /);
  });

  it('offers python3 as optional, defaulting to no', async () => {
    const ctx = makeContext({ system: fakeSystem({ has: (t) => t !== 'python3' }) });
    const ui = new ScriptedUi([false, 'continue']);
    await prerequisitesStep.run(ctx, ui);
    expect(ui.prompts[0]).toMatchObject({ message: 'Install python3? (optional, has fallback)', initialValue: false });
    expect(ui.prompts[1]!.message).toBe('Everything needed is here.');
    expect(prerequisitesStep.summary(ctx)).toBe('tmux, claude, gh found');
  });

  it('shows who gh is signed in as, and warns without blocking when it is not', async () => {
    const signedIn = makeContext({
      system: fakeSystem({
        run: (cmd, args) =>
          cmd === 'gh' && args[0] === 'auth'
            ? { code: 0, stdout: '', stderr: '  ✓ Logged in to github.com account camille-d (keyring)' }
            : { code: 0, stdout: cmd === 'claude' ? '{"loggedIn": true}' : '', stderr: '' },
      }),
    });
    const ui = new ScriptedUi(['continue']);
    await prerequisitesStep.run(signedIn, ui);
    expect(ui.output.some((l) => l.endsWith('· signed in as camille-d'))).toBe(true);

    const signedOut = makeContext({ system: fakeSystem({ run: () => ({ code: 1, stdout: '', stderr: '' }) }) });
    const ui2 = new ScriptedUi(['continue']);
    await prerequisitesStep.run(signedOut, ui2);
    expect(ui2.output.filter((l) => l.startsWith('warn:'))).toHaveLength(2);
  });
});

describe('Storage', () => {
  it('migrates the chosen SQLite file, then writes config, workspaces and seed', async () => {
    const system = fakeSystem();
    const ctx = makeContext({ system });
    await storageStep.run(ctx, new ScriptedUi([]));
    expect(system.ran[0]).toMatch(/^bun --conditions development .*cli-migrate\.ts$/);
    expect(ctx.store.writes).toEqual(['app_config', 'workspaces', 'seed']);
  });

  it('writes nothing and points at the log when migrations fail', async () => {
    const ctx = makeContext({ system: fakeSystem({ run: () => ({ code: 1, stdout: '', stderr: 'boom' }) }) });
    await expect(storageStep.run(ctx, new ScriptedUi([]))).rejects.toBeInstanceOf(StepFailed);
    expect(ctx.store.writes).toEqual([]);
    expect(fs.readFileSync(path.join(ctx.paths.fleexHome, 'install.log'), 'utf8')).toContain('boom');
  });
});

describe('Marketplace', () => {
  it('never stops the install when registration fails', async () => {
    const ctx = makeContext({ system: fakeSystem({ run: () => ({ code: 1, stdout: '', stderr: '' }) }) });
    const ui = new ScriptedUi([]);
    await marketplaceStep.run(ctx, ui);
    expect(ui.output).toContain(
      'warn: Add it once your shell is reloaded: fleex marketplace add git@github.com:oliviermadre/fleex-marketplace.git --name default',
    );
  });
});

describe('Done', () => {
  it('deletes install-state.json and points at the two next commands', async () => {
    const ctx = makeContext();
    fs.writeFileSync(ctx.paths.stateFile, '{}');
    const ui = new ScriptedUi([]);
    await doneStep.run(ctx, ui);
    expect(fs.existsSync(ctx.paths.stateFile)).toBe(false);
    expect(ui.output).toContain('◆ fleex installed successfully!');
    expect(ui.output.some((l) => l.includes('source ~/.zshrc'))).toBe(true);
    expect(ui.output.some((l) => l.includes('fleex start'))).toBe(true);
    expect(ui.output.at(-1)).toBe('└ Happy shipping.');
  });
});

describe('Done: reload command follows the shell install.sh detected', () => {
  // Regression: a bash user in a fresh Docker container ($SHELL unset) was told
  // to `source ~/.zshrc`, a file that does not exist there.
  it('names the bash rc file for a bash user', async () => {
    const ctx = makeContext({ shell: '/bin/bash', rcFile: '/home/camille/.bashrc' });
    const ui = new ScriptedUi([]);
    await doneStep.run(ctx, ui);
    expect(ui.output.some((l) => l.includes('source ~/.bashrc'))).toBe(true);
    expect(ui.output.some((l) => l.includes('zshrc'))).toBe(false);
  });

  it('skips the reload line when the PATH already has ~/.fleex/bin', async () => {
    const ctx = makeContext({ rcFile: null });
    const ui = new ScriptedUi([]);
    await doneStep.run(ctx, ui);
    expect(ui.output.some((l) => l.includes('source'))).toBe(false);
    expect(ui.output.some((l) => l.includes('Next: start fleex'))).toBe(true);
    expect(ui.output.some((l) => l.includes('fleex start'))).toBe(true);
  });

  it('prints a one-liner without reload in non-interactive mode when nothing to reload', async () => {
    const ctx = makeContext({ interactive: false, rcFile: null });
    const ui = new ScriptedUi([]);
    await doneStep.run(ctx, ui);
    expect(ui.output.some((l) => l.includes('Done. Run: fleex start'))).toBe(true);
  });
});

describe('Update', () => {
  it('runs only in update mode and asks nothing', async () => {
    const ctx = makeContext({ mode: 'update' });
    fs.writeFileSync(ctx.paths.workspacesFile, JSON.stringify({ workspaces: [{ name: 'default', is_default: true, env: {} }] }));
    const ui = new ScriptedUi([]);
    expect(updateStep.shouldRun(ctx)).toBe(true);
    expect(youStep.shouldRun(ctx)).toBe(false);
    await updateStep.run(ctx, ui);
    expect(ui.prompts).toEqual([]);
    expect(ui.output).toContain('ok: Migrations checked');
    expect(ui.output).toContain('◆ fleex updated successfully!');
    expect(ui.output.at(-1)).toBe('└ Your repos are unchanged. Add more with fleex repo register.');
  });

  it('migrates the default workspace, falling back to the legacy .env', () => {
    const ctx = makeContext({ mode: 'update' });
    expect(migrationEnv(ctx)).toBeNull();
    fs.mkdirSync(ctx.paths.repoDir, { recursive: true });
    fs.writeFileSync(ctx.paths.legacyEnvFile, 'FLEEX_STORAGE_DRIVER="sqlite"\n# comment\n');
    expect(migrationEnv(ctx)).toEqual({ FLEEX_STORAGE_DRIVER: 'sqlite', FLEEX_SQLITE_PATH: ctx.paths.dbFile });
    fs.writeFileSync(
      ctx.paths.workspacesFile,
      JSON.stringify({ workspaces: [{ name: 'x', env: { A: '1' } }, { name: 'default', is_default: true, env: { FLEEX_SQLITE_PATH: '/db' } }] }),
    );
    expect(migrationEnv(ctx)).toEqual({ FLEEX_SQLITE_PATH: '/db' });
  });

  it('parses a legacy .env', () => {
    expect(parseDotEnv("export A='1'\nB=two\n\nnot a line")).toEqual({ A: '1', B: 'two' });
  });
});

describe('helpers', () => {
  it('handles paths and names the way users type them', () => {
    expect(tildify('/home/camille/.fleex/fleex.db', '/home/camille')).toBe('~/.fleex/fleex.db');
    expect(tildify('/home/camillex/a', '/home/camille')).toBe('/home/camillex/a');
    expect(expandHome('~/projects', '/home/camille')).toBe('/home/camille/projects');
    expect(normalizeMention(' @@Camille ')).toBe('camille');
    expect(defaultMention('Camille Durand')).toBe('camille');
    expect(rcFileFor('/usr/bin/fish')).toBe('~/.config/fish/config.fish');
    expect(rcFileFor('/bin/sh')).toBe('~/.profile');
  });

  it('uses the rc file install.sh wrote to, not a guess', () => {
    const home = '/root';
    expect(resolveRcFile({ FLEEX_RC_FILE: '/root/.bashrc' }, '/bin/zsh', home)).toBe('/root/.bashrc');
    expect(resolveRcFile({ FLEEX_RC_FILE: '' }, '/bin/bash', home)).toBeNull();
    expect(resolveRcFile({}, '/bin/bash', home)).toBe('/root/.bashrc');
    expect(resolveRcFile({}, '/usr/bin/fish', home)).toBe('/root/.config/fish/config.fish');
  });

  it('reloads with `.` for ~/.profile, since sh/dash have no `source`', () => {
    expect(reloadCommand('/root/.bashrc', '/root')).toBe('source ~/.bashrc');
    expect(reloadCommand('/root/.profile', '/root')).toBe('. ~/.profile');
    expect(reloadCommand('/root/.config/fish/config.fish', '/root')).toBe('source ~/.config/fish/config.fish');
  });

  it('reads the mode install.sh hands over', () => {
    expect(parseArgs(['--mode', 'update'])).toEqual({ mode: 'update', interactive: true });
    expect(parseArgs(['--mode', 'fresh', '--non-interactive'])).toEqual({ mode: 'fresh', interactive: false });
    expect(parseArgs([])).toEqual({ mode: 'fresh', interactive: true });
  });
});

describe('Marketplace on a re-run', () => {
  it('does not try again, nor warn, when the default marketplace is already registered', async () => {
    const system = fakeSystem({ run: () => ({ code: 1, stdout: '', stderr: 'already exists' }) });
    const ctx = makeContext({ system });
    fs.writeFileSync(ctx.paths.marketplacesFile, '{"marketplaces":[{"name":"default"}]}');
    const ui = new ScriptedUi([]);
    await marketplaceStep.run(ctx, ui);
    expect(system.ran).toEqual([]);
    expect(marketplaceStep.summary(ctx)).toBe('default registered · import with fleex import --marketplace default');
  });
});

describe('plain UI', () => {
  it('prints no color codes in CI logs', async () => {
    const { createPlainUi } = await import('../src/ui/plain-ui.ts');
    const lines: string[] = [];
    createPlainUi((l) => lines.push(l)).line('\x1b[36mfleex start\x1b[39m');
    expect(lines).toEqual(['[fleex] fleex start']);
  });
});

describe('root commands in containers (no sudo when already root)', () => {
  // Docker images run as root and usually ship without sudo: prefixing with
  // `sudo` there makes every package install fail with "sudo: not found".
  it('drops sudo when running as root', () => {
    expect(rootPrefix(0, true)).toBe('');
    expect(rootPrefix(0, false)).toBe('');
  });
  it('uses sudo for a regular user who has it', () => {
    expect(rootPrefix(1000, true)).toBe('sudo ');
  });
  it('runs the command as is when sudo is missing', () => {
    expect(rootPrefix(1000, false)).toBe('');
  });
  it('builds the gh apt script without any sudo for root', () => {
    expect(ghAptScript('')).not.toMatch(/sudo/);
    expect(ghAptScript('sudo ')).toContain('sudo apt install gh -y');
  });
});
