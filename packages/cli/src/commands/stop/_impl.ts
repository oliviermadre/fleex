import fs from 'node:fs';
import path from 'node:path';
import { info, warn, ok } from '../../core/colors.ts';
import { FLEEX_HOME, resolveInstance, ensureDirs } from '../../core/instance.ts';
import { SERVICES, retirePortsFile } from '../../core/ports.ts';
import { isAlive, killByPort, killGroup, killTree, serviceProcesses, waitForExit } from '../../core/process.ts';
import { countRunningInstances, stopCompanion } from '../../core/companion.ts';

/** Longer than the 5 s a server gives itself to shut down before it forces its own exit. */
const GRACE_MS = 6000;

export async function stopInstance(slug: string, opts: { graceMs?: number } = {}): Promise<void> {
  const runDir = path.join(FLEEX_HOME, '.run', slug);
  let stopped = 0;

  /* Every process is listed before any signal: once the parent is dead its children cannot be found from it, and a
     server that froze while shutting down has let go of its port too. It would go on beside the next one. */
  const running: { svc: string; pid: number; pf: string; pids: number[] }[] = [];
  for (const svc of SERVICES) {
    const pf = path.join(runDir, `${svc}.pid`);
    if (!fs.existsSync(pf)) continue;
    let pid = NaN;
    try { pid = parseInt(fs.readFileSync(pf, 'utf8').trim(), 10); } catch { /* unreadable: removed below */ }
    if (Number.isFinite(pid) && isAlive(pid)) running.push({ svc, pid, pf, pids: serviceProcesses(pid) });
    else try { fs.unlinkSync(pf); } catch { /* ignore */ }
  }
  for (const { pid } of running) {
    killGroup(pid, 'SIGTERM');
    killTree(pid, 'SIGTERM');
  }
  const stuck = await waitForExit(running.flatMap((r) => r.pids), opts.graceMs ?? GRACE_MS);
  for (const pid of stuck) try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  const left = new Set(await waitForExit(stuck, 2000));

  for (const { svc, pid, pf, pids } of running) {
    const alive = pids.filter((p) => left.has(p)), forced = pids.filter((p) => stuck.includes(p));
    if (alive.length > 0) {
      warn(`[${slug}] ${svc} is still running (PID ${alive.join(', ')}): stop it by hand before starting again.`);
      continue;
    }
    info(`[${slug}] Stopped ${svc} (PID ${pid})${forced.length > 0 ? `, by force: ${forced.join(', ')} did not answer` : ''}`);
    stopped += 1;
    try { fs.unlinkSync(pf); } catch { /* ignore */ }
  }

  // Defense in depth: reap anything still bound to this instance's ports.
  // Catches orphans that escaped the PID/group kill — e.g. a `bun --watch`
  // worker reparented to init that would otherwise keep reconnecting to the hub.
  const portsFile = path.join(runDir, 'ports.json');
  try {
    const ports = JSON.parse(fs.readFileSync(portsFile, 'utf8')) as Record<string, unknown>;
    for (const key of ['gateway', 'server', 'web']) {
      const port = ports[key];
      if (typeof port !== 'number') continue;
      const reaped = killByPort(port);
      if (reaped.length > 0) {
        info(`[${slug}] Reaped orphan(s) on ${key} port ${port}: ${reaped.join(', ')}`);
        stopped += 1;
      }
    }
  } catch { /* no ports file — nothing to reap */ }

  retirePortsFile(portsFile);

  if (left.size > 0) return;
  if (stopped === 0) warn(`[${slug}] No services were running.`);
  else ok(`[${slug}] All services stopped.`);
}

export async function stopAllInstances(): Promise<void> {
  const runBase = path.join(FLEEX_HOME, '.run');
  if (!fs.existsSync(runBase)) {
    warn('No instances found.');
    return;
  }
  const entries = fs.readdirSync(runBase).filter((e) => {
    return fs.statSync(path.join(runBase, e)).isDirectory();
  });
  if (entries.length === 0) {
    warn('No instances found.');
    return;
  }
  for (const slug of entries) {
    await stopInstance(slug);
  }
  // `--all` tears down everything, including the shared companion singleton.
  if (await stopCompanion()) ok('Companion stopped.');
}

export async function stopCurrent(): Promise<void> {
  const ctx = resolveInstance();
  ensureDirs(ctx);
  await stopInstance(ctx.instanceSlug);
  // The companion is a machine-wide singleton, so a single `fleex stop` leaves
  // it running for other instances — but if this was the last one, shut it down
  // too so nothing is left dangling.
  if (countRunningInstances() === 0) {
    if (await stopCompanion()) ok('No instances left running — companion stopped.');
  }
}
