/**
 * `stop` must not say "Stopped" while a child of the service still runs: a frozen server got SIGTERM, let go of its
 * port, and stayed alive beside the one started after it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fleex-stop-'));
process.env.FLEEX_HOME = home;
const { stopInstance } = await import('../../src/commands/stop/_impl.ts');
const { isAlive } = await import('../../src/core/process.ts');

const waitFor = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); };
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

/** A service as `start` spawns it: a leader that dies on SIGTERM, whose child does what `onTerm` says. */
async function service(slug: string, onTerm: string): Promise<{ leader: number; child: number; childFile: string }> {
  const dir = path.join(home, '.run', slug), childFile = path.join(home, `${slug}.child`);
  fs.mkdirSync(dir, { recursive: true });
  const child = `process.on('SIGTERM', () => { ${onTerm} }); setInterval(() => {}, 1000); require('fs').writeFileSync(${JSON.stringify(childFile)}, String(process.pid));`;
  const leader = spawn(process.execPath, ['-e', `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore' }); setInterval(() => {}, 1000);`], { detached: true, stdio: 'ignore' });
  leader.unref();
  await waitFor(() => fs.existsSync(childFile) && fs.readFileSync(childFile, 'utf8') !== '');
  fs.writeFileSync(path.join(dir, 'server.pid'), String(leader.pid));
  return { leader: leader.pid!, child: Number(fs.readFileSync(childFile, 'utf8')), childFile };
}

describe('stopInstance', () => {
  it('kills a child that ignores SIGTERM once its parent is gone', async () => {
    const s = await service('ws@frozen', '');
    await stopInstance('ws@frozen', { graceMs: 400 });
    expect(isAlive(s.leader)).toBe(false);
    expect(isAlive(s.child)).toBe(false);
    expect(fs.existsSync(path.join(home, '.run', 'ws@frozen', 'server.pid'))).toBe(false);
  });

  it('lets a child that is shutting down finish', async () => {
    const s = await service('ws@clean', `setTimeout(() => { require('fs').writeFileSync(${JSON.stringify(path.join(home, 'done'))}, 'yes'); process.exit(0); }, 600)`);
    await stopInstance('ws@clean', { graceMs: 5000 });
    expect(isAlive(s.child)).toBe(false);
    expect(fs.readFileSync(path.join(home, 'done'), 'utf8')).toBe('yes');
  });
});
