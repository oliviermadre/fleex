/**
 * Prerequisites (RG-PRE): tmux, claude and gh are required, python3 is
 * optional. git and bun were already checked by install.sh. Install methods
 * and hints are the former installer's.
 */
import type { InstallContext } from '../context.ts';
import { StepFailed, type InstallerStep } from '../step.ts';
import type { Ui } from '../ui/ui.ts';
import type { System } from '../system.ts';
import { parseLogin } from '../gh.ts';

type Os = 'macos' | 'linux' | 'unknown';
const currentOs = (): Os => (process.platform === 'darwin' ? 'macos' : process.platform === 'linux' ? 'linux' : 'unknown');

interface Tool {
  name: string;
  required: boolean;
  purpose: string;
  version(system: System): string;
  /** Shell script that installs the tool on `os`, or null when it cannot. */
  install(os: Os, system: System): string | null;
  hint(os: Os): string;
}

const firstLine = (s: string): string => s.split('\n')[0]?.trim() ?? '';
const word = (s: string, i: number): string => firstLine(s).split(/\s+/)[i] ?? '';

/**
 * Prefix for commands that need root: none when already root (containers
 * usually have no sudo), `sudo ` otherwise.
 */
export function rootPrefix(uid: number | undefined, hasSudo: boolean): string {
  return uid === 0 || !hasSudo ? '' : 'sudo ';
}

const sudoFor = (system: System): string => rootPrefix(process.getuid?.(), system.has('sudo'));

function packageScript(pkg: string, os: Os, system: System): string | null {
  if (os === 'macos') return system.has('brew') ? `brew install ${pkg}` : null;
  if (os === 'linux') {
    const sudo = sudoFor(system);
    if (system.has('apt-get')) return `${sudo}apt-get update -qq && ${sudo}apt-get install -y ${pkg}`;
    if (system.has('dnf')) return `${sudo}dnf install -y ${pkg}`;
  }
  return null;
}

export const ghAptScript = (sudo: string): string =>
  [
    `(type -p wget >/dev/null || (${sudo}apt update && ${sudo}apt-get install wget -y))`,
    `${sudo}mkdir -p -m 755 /etc/apt/keyrings`,
    `wget -qO- https://cli.github.com/packages/githubcli-archive-keyring.gpg | ${sudo}tee /etc/apt/keyrings/githubcli-archive-keyring.gpg > /dev/null`,
    `${sudo}chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg`,
    `echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" | ${sudo}tee /etc/apt/sources.list.d/github-cli.list > /dev/null`,
    `${sudo}apt update`,
    `${sudo}apt install gh -y`,
  ].join(' && ');

export const TOOLS: Tool[] = [
  {
    name: 'tmux',
    required: true,
    purpose: 'terminal multiplexer for agent sessions',
    version: (s) => word(s.run('tmux', ['-V']).stdout, 1),
    install: (os, s) => packageScript('tmux', os, s),
    hint: (os) => (os === 'macos' ? 'brew install tmux' : 'sudo apt-get install tmux (or your package manager)'),
  },
  {
    name: 'claude',
    required: true,
    purpose: 'Anthropic CLI for AI agents',
    version: (s) => word(s.run('claude', ['--version']).stdout, 0) || 'installed',
    install: (_os, s) =>
      s.has('bun')
        ? 'bun install -g @anthropic-ai/claude-code'
        : s.has('npm')
          ? 'npm install -g @anthropic-ai/claude-code'
          : null,
    hint: () => 'npm install -g @anthropic-ai/claude-code',
  },
  {
    name: 'gh',
    required: true,
    purpose: 'GitHub CLI for repository operations',
    version: (s) => word(s.run('gh', ['--version']).stdout, 2),
    install: (os, s) => (os === 'linux' && s.has('apt-get') ? ghAptScript(sudoFor(s)) : packageScript('gh', os, s)),
    hint: () => 'https://github.com/cli/cli#installation',
  },
  {
    name: 'python3',
    required: false,
    purpose: 'dynamic port allocation (has fallback)',
    version: (s) => word(s.run('python3', ['--version']).stdout, 1),
    install: (os, s) => packageScript('python3', os, s),
    hint: (os) => (os === 'macos' ? 'brew install python3' : 'sudo apt-get install python3'),
  },
];

/** Auth warnings never block the install. */
function authWarnings(ctx: InstallContext, ui: Ui): void {
  const claude = ctx.system.run('claude', ['auth', 'status']);
  if (!/"loggedIn"\s*:\s*true/.test(claude.stdout)) {
    ui.line('claude is installed but not signed in. Run: claude auth login', 'warn');
  }
}

async function ensureTool(tool: Tool, ctx: InstallContext, ui: Ui, os: Os): Promise<boolean> {
  if (ctx.system.has(tool.name)) return true;
  if (!tool.required && ctx.interactive) ui.line(`${tool.name} not found (optional) — ${tool.purpose}`, 'dim');

  const wanted = ctx.interactive
    ? await ui.confirm({
        message: tool.required ? `Install ${tool.name} now?` : `Install ${tool.name}? (optional, has fallback)`,
        initialValue: tool.required,
      })
    : tool.required;
  if (!wanted) {
    if (tool.required) throw new StepFailed(`${tool.name} is required. Install it with: ${tool.hint(os)}`);
    return false;
  }
  const script = tool.install(os, ctx.system);
  const ok = script !== null && ctx.system.interactive('bash', ['-c', script]) === 0 && ctx.system.has(tool.name);
  if (!ok) {
    if (tool.required) throw new StepFailed(`${tool.name} is required. Install it with: ${tool.hint(os)}`);
    ui.line(`Couldn't install ${tool.name}. Install it later with: ${tool.hint(os)}`, 'warn');
    return false;
  }
  return true;
}

export const prerequisitesStep: InstallerStep = {
  id: 'prerequisites',
  title: 'Prerequisites',
  shouldRun: (ctx) => ctx.mode === 'fresh',
  async run(ctx, ui) {
    const os = currentOs();
    const found: string[] = [];
    for (const tool of TOOLS) {
      if (!(await ensureTool(tool, ctx, ui, os))) continue;
      if (tool.required) found.push(tool.name);
      let label = `${tool.name} ${tool.version(ctx.system)}`.trim();
      if (tool.name === 'gh') {
        const auth = ctx.system.run('gh', ['auth', 'status']);
        const login = parseLogin(`${auth.stdout}\n${auth.stderr}`);
        if (auth.code === 0 && login) label += ` · signed in as ${login}`;
        if (ctx.interactive) ui.line(label, 'ok');
        if (auth.code !== 0) ui.line("gh is installed but not signed in. Run: gh auth login (or connect at the Repositories step)", 'warn');
        continue;
      }
      if (ctx.interactive) ui.line(label, 'ok');
      if (tool.name === 'claude') authWarnings(ctx, ui);
    }
    ctx.results.tools = found;
    if (ctx.interactive) {
      await ui.select({ message: 'Everything needed is here.', options: [{ value: 'continue', label: 'Continue' }] });
    }
  },
  summary: (ctx) => `${ctx.results.tools.join(', ')} found`,
};
