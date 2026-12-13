/** Small path helpers for what the user reads and types. */

/** `/Users/camille/.fleex/fleex.db` → `~/.fleex/fleex.db`. */
export function tildify(p: string, home: string): string {
  return home && (p === home || p.startsWith(home + '/')) ? `~${p.slice(home.length)}` : p;
}

/** `~/projects` → `/Users/camille/projects`. */
export function expandHome(p: string, home: string): string {
  return p === '~' ? home : p.startsWith('~/') ? `${home}${p.slice(1)}` : p;
}

/** The rc file to reload after install, as the user would type it. */
export function rcFileFor(shell: string): string {
  const name = shell.split('/').pop() ?? '';
  if (name === 'zsh') return '~/.zshrc';
  if (name === 'bash') return '~/.bashrc';
  if (name === 'fish') return '~/.config/fish/config.fish';
  return '~/.profile';
}

/**
 * The rc file to reload, from what install.sh hands over (`FLEEX_SHELL`,
 * `FLEEX_RC_FILE`). An empty `FLEEX_RC_FILE` means the PATH already has
 * ~/.fleex/bin: nothing to reload. Without install.sh, guess from the shell.
 */
export function resolveRcFile(env: Record<string, string | undefined>, shell: string, home: string): string | null {
  const given = env['FLEEX_RC_FILE'];
  if (given !== undefined) return given === '' ? null : given;
  return expandHome(rcFileFor(shell), home);
}

/** The command that reloads an rc file. `sh`/`dash` have no `source`, only `.`. */
export function reloadCommand(rcFile: string, home: string): string {
  const shown = tildify(rcFile, home);
  return rcFile.endsWith('/.profile') ? `. ${shown}` : `source ${shown}`;
}

/** Mention names are lowercase, without the `@` people tend to type. */
export function normalizeMention(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

/** Lowercase first word of the display name, as the former installer did. */
export function defaultMention(displayName: string): string {
  return (displayName.trim().split(/\s+/)[0] ?? '').toLowerCase();
}
