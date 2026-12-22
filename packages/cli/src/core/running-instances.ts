/**
 * Two stacks on the same data do everything twice: two Factory engines move the same tickets and pull the same mails.
 * An instance goes by `workspace@branch`, so changing branch is enough to start a second one: `start` asks here first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { die } from './colors.ts';
import { FLEEX_HOME, readInstanceMetaAt, resolveInstance, slugify, type InstanceContext } from './instance.ts';
import { isAlive } from './process.ts';
import { isPerInstanceSqlitePath } from './sqlite-path.ts';

function serverAlive(dir: string): boolean {
  try { return isAlive(parseInt(fs.readFileSync(path.join(dir, 'server.pid'), 'utf8').trim(), 10)); } catch { return false; }
}

/** The other running instances of this workspace, unless each instance has its own SQLite file. */
export function instancesSharingData(ctx: Pick<InstanceContext, 'instanceSlug' | 'workspace'>, env: NodeJS.ProcessEnv = process.env): string[] {
  if (!ctx.workspace) return [];
  if ((env.FLEEX_STORAGE_DRIVER ?? 'sqlite') === 'sqlite' && isPerInstanceSqlitePath(env.FLEEX_SQLITE_PATH)) return [];
  const base = path.join(FLEEX_HOME, '.run');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).filter((slug) => {
    if (slug === ctx.instanceSlug) return false;
    const dir = path.join(base, slug), workspace = readInstanceMetaAt(dir)?.workspace;
    const same = workspace ? workspace === ctx.workspace : slug.startsWith(`${slugify(ctx.workspace!)}@`);
    return same && serverAlive(dir);
  });
}

/** Stop here when another instance already runs on this workspace's data. */
export function refuseDuplicate(allow: boolean | undefined, ctx: InstanceContext = resolveInstance()): void {
  const others = allow ? [] : instancesSharingData(ctx);
  if (others.length === 0) return;
  die(`Workspace '${ctx.workspace}' already runs as ${others.map((s) => `'${s}'`).join(', ')}: a second stack on the same data would do everything twice.
  Stop it first:  ${others.map((s) => `fleex stop ${s}`).join(' && ')}
  Or, on purpose: add --allow-duplicate`);
}
