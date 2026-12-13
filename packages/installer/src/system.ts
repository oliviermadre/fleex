/** The installer's only door to processes, so steps can be tested with a fake. */
import { spawnSync, execFile } from 'node:child_process';

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface System {
  /** Is `tool` on the PATH? */
  has(tool: string): boolean;
  /** Run and capture output. */
  run(cmd: string, args: string[], opts?: { env?: NodeJS.ProcessEnv; cwd?: string }): ExecResult;
  /** Run and capture output without blocking; `signal` kills the process. */
  runAsync(cmd: string, args: string[], opts?: { signal?: AbortSignal }): Promise<ExecResult>;
  /** Run attached to the terminal (installers, `gh auth login`). Returns the exit code. */
  interactive(cmd: string, args: string[], opts?: { env?: NodeJS.ProcessEnv; cwd?: string }): number;
}

export const realSystem: System = {
  has(tool) {
    return spawnSync('sh', ['-c', `command -v ${tool}`], { stdio: 'ignore' }).status === 0;
  },
  run(cmd, args, opts = {}) {
    const r = spawnSync(cmd, args, { encoding: 'utf8', env: opts.env ?? process.env, cwd: opts.cwd });
    return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  },
  runAsync(cmd, args, opts = {}) {
    return new Promise((resolve) => {
      execFile(cmd, args, { encoding: 'utf8', signal: opts.signal, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        resolve({ code, stdout: stdout ?? '', stderr: stderr ?? '' });
      });
    });
  },
  interactive(cmd, args, opts = {}) {
    // spawnSync blocks the event loop, so the installer never reads the
    // keyboard while the child owns the terminal.
    const r = spawnSync(cmd, args, { stdio: 'inherit', env: opts.env ?? process.env, cwd: opts.cwd });
    return r.status ?? 1;
  },
};
