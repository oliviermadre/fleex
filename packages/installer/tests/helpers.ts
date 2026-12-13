/**
 * Test doubles: a UI that answers from a script and records what it showed,
 * and a context whose GitHub, processes and database are fakes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BACK, CancelledError, type SelectOpts, type TextOpts, type Ui } from '../src/ui/ui.ts';
import type { InstallContext } from '../src/context.ts';
import type { GhClient } from '../src/gh.ts';
import type { Store } from '../src/store.ts';
import type { System } from '../src/system.ts';
import type { ContributionEntry, OrgRepo } from '../src/lib/suggestions.ts';

/** A scripted answer: a select value, a typed text, Esc, or Ctrl-C. */
export type Answer = unknown | typeof BACK | typeof CTRL_C;
export const CTRL_C = Symbol('ctrl-c');

export interface Prompted {
  kind: 'select' | 'text' | 'confirm';
  message: string;
  options?: string[];
  initialValue?: unknown;
  back?: boolean;
  /** Text prompts: validation errors shown before an accepted answer. */
  errors?: string[];
}

export class ScriptedUi implements Ui {
  readonly output: string[] = [];
  readonly prompts: Prompted[] = [];
  private readonly script: Answer[];

  constructor(script: Answer[]) {
    this.script = [...script];
  }

  private next(message: string): Answer {
    if (this.script.length === 0) throw new Error(`No scripted answer left for “${message}”`);
    const a = this.script.shift();
    if (a === CTRL_C) throw new CancelledError();
    return a;
  }

  get remaining(): number {
    return this.script.length;
  }

  intro(title: string) {
    this.output.push(`intro: ${title}`);
  }
  header(steps: Array<{ title: string; status: string }>) {
    this.output.push(`header: ${steps.map((s) => `${s.status}:${s.title}`).join(' ')}`);
  }
  section(title: string, lines: string[] = []) {
    this.output.push(`◇ ${title}`, ...lines.map((l) => `│ ${l}`));
  }
  line(text: string, tone?: string) {
    this.output.push(tone ? `${tone}: ${text}` : text);
  }
  stepDone(title: string, summary: string) {
    this.output.push(`◇ ${title} · ${summary}`);
  }
  outro(text: string) {
    this.output.push(`└ ${text}`);
  }
  success(text: string) {
    this.output.push(`◆ ${text}`);
  }
  cancelled(m: { title: string; detail: string; next: string; command: string }) {
    this.output.push(`■ ${m.title}`, m.detail, m.next);
  }
  async select<T>(opts: SelectOpts<T>): Promise<T | typeof BACK> {
    this.prompts.push({ kind: 'select', message: opts.message, options: opts.options.map((o) => o.label), initialValue: opts.initialValue, back: !!opts.back });
    const a = this.next(opts.message);
    if (a === BACK) {
      // Esc only goes back where the screen allows it; elsewhere it does nothing.
      if (!opts.back) throw new Error(`Esc pressed on “${opts.message}”, which has no back`);
      return BACK;
    }
    if (!opts.options.some((o) => o.value === a)) {
      throw new Error(`“${String(a)}” is not an option of “${opts.message}”: ${opts.options.map((o) => String(o.value)).join(', ')}`);
    }
    return a as T;
  }
  async text(opts: TextOpts): Promise<string | typeof BACK> {
    const prompted: Prompted = { kind: 'text', message: opts.message, initialValue: opts.initialValue, back: !!opts.back, errors: [] };
    this.prompts.push(prompted);
    // Like the terminal: a refused Enter keeps the user in the field for the next try.
    for (;;) {
      const a = this.next(opts.message);
      if (a === BACK) {
        if (!opts.back) throw new Error(`Esc pressed on “${opts.message}”, which has no back`);
        return BACK;
      }
      const error = opts.validate?.(String(a));
      if (!error) return String(a);
      prompted.errors!.push(error);
    }
  }
  async confirm(opts: { message: string; initialValue: boolean }): Promise<boolean> {
    this.prompts.push({ kind: 'confirm', message: opts.message, initialValue: opts.initialValue });
    return this.next(opts.message) === true;
  }
  spinner(message: string) {
    this.output.push(`spinner: ${message}`);
    return { stop: (m: string) => this.output.push(`◇ ${m}`) };
  }
  stopSpinner() {}
}

export interface FakeGh extends GhClient {
  calls: string[];
}

export function fakeGh(opts: {
  authed?: boolean | boolean[];
  contributions?: ContributionEntry[] | Error | 'hang';
  orgRepos?: OrgRepo[] | Error | 'hang';
  loginSucceeds?: boolean;
} = {}): FakeGh {
  const authQueue = Array.isArray(opts.authed) ? [...opts.authed] : null;
  const answer = <T>(v: T[] | Error | 'hang' | undefined, signal: AbortSignal): Promise<T[]> => {
    if (v === 'hang') {
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    if (v instanceof Error) return Promise.reject(v);
    return Promise.resolve(v ?? []);
  };
  const gh: FakeGh = {
    calls: [],
    authStatus() {
      gh.calls.push('auth status');
      const ok: boolean = authQueue ? (authQueue.length > 1 ? authQueue.shift()! : authQueue[0]!) : ((opts.authed as boolean | undefined) ?? true);
      return { ok, login: 'camille-d' };
    },
    contributions(_from, _to, signal) {
      gh.calls.push('contributions');
      return answer(opts.contributions, signal);
    },
    orgRepos(signal) {
      gh.calls.push('orgRepos');
      return answer(opts.orgRepos, signal);
    },
    login() {
      gh.calls.push('login');
      return opts.loginSucceeds ?? false;
    },
  };
  return gh;
}

export interface FakeStore extends Store {
  repositories: string[] | null;
  writes: string[];
}

export function fakeStore(): FakeStore {
  const store: FakeStore = {
    repositories: null,
    writes: [],
    writeAppConfig() {
      store.writes.push('app_config');
    },
    writeRepositories(_db, repos) {
      store.writes.push('repositories');
      store.repositories = repos;
    },
    seed() {
      store.writes.push('seed');
    },
    writeWorkspaces() {
      store.writes.push('workspaces');
    },
  };
  return store;
}

export function fakeSystem(overrides: Partial<System> = {}): System & { ran: string[] } {
  const ran: string[] = [];
  return {
    ran,
    has: () => true,
    run: (cmd, args) => {
      ran.push([cmd, ...args].join(' '));
      return { code: 0, stdout: '', stderr: '' };
    },
    runAsync: async () => ({ code: 0, stdout: '', stderr: '' }),
    interactive: (cmd, args) => {
      ran.push([cmd, ...args].join(' '));
      return 0;
    },
    ...overrides,
  };
}

export const NOW = new Date('2026-12-13T12:00:00Z');

export function makeContext(overrides: Partial<InstallContext> = {}): InstallContext & { store: FakeStore } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleex-installer-'));
  const ctx = {
    mode: 'fresh',
    interactive: true,
    paths: {
      home: '/home/camille',
      fleexHome: dir,
      repoDir: path.join(dir, 'repo'),
      binDir: path.join(dir, 'bin'),
      dbFile: path.join(dir, 'fleex.db'),
      workspacesFile: path.join(dir, 'workspaces.json'),
      marketplacesFile: path.join(dir, 'marketplaces.json'),
      stateFile: path.join(dir, 'install-state.json'),
      legacyEnvFile: path.join(dir, 'repo', '.env'),
    },
    shell: '/bin/zsh',
    rcFile: '/home/camille/.zshrc',
    answers: { displayName: 'Camille Durand', mentionName: 'camille', basePath: '/home/camille/projects', sqlitePath: path.join(dir, 'fleex.db') },
    state: { status: 'in-progress', answers: {}, completedSteps: [] },
    system: fakeSystem(),
    gh: fakeGh(),
    store: fakeStore(),
    now: () => NOW,
    results: { tools: [], repositories: null, marketplaceRegistered: false, installFinished: false },
    ...overrides,
  } as InstallContext & { store: FakeStore };
  return ctx;
}

export const contrib = (name: string, count: number): ContributionEntry => ({ nameWithOwner: name, count, isArchived: false });
export const orgRepo = (name: string, daysAgo: number): OrgRepo => ({
  fullName: name,
  archived: false,
  pushedAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
});

/** The spec's nominal fixture: 10+ contributed repos, so 10 suggestions and fleex 11th. */
export const NOMINAL_CONTRIBUTIONS: ContributionEntry[] = [42, 31, 18, 12, 9, 7, 4, 3, 2, 1, 1].map((n, i) =>
  contrib(`lumen-travel/repo-${String(i + 1).padStart(2, '0')}`, n),
);
