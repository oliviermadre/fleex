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

/** Mention names are lowercase, without the `@` people tend to type. */
export function normalizeMention(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

/** Lowercase first word of the display name, as the former installer did. */
export function defaultMention(displayName: string): string {
  return (displayName.trim().split(/\s+/)[0] ?? '').toLowerCase();
}
