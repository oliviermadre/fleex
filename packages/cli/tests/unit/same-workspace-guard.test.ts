import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fleex-guard-'));
process.env.FLEEX_HOME = home;
const { instancesSharingData } = await import('../../src/core/running-instances.ts');

const run = path.join(home, '.run');
function instance(slug: string, workspace: string | null, pid: number | null): void {
  const dir = path.join(run, slug);
  fs.mkdirSync(dir, { recursive: true });
  if (workspace) fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ workspace, branch: 'x', driver: 'supabase', startedAt: '' }));
  if (pid !== null) fs.writeFileSync(path.join(dir, 'server.pid'), String(pid));
}
beforeEach(() => { fs.rmSync(run, { recursive: true, force: true }); fs.mkdirSync(run, { recursive: true }); fs.writeFileSync(path.join(run, 'companion.pid'), '1'); });
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

const me = { instanceSlug: 'default@HEAD', workspace: 'default' }, shared = { FLEEX_STORAGE_DRIVER: 'supabase' };

describe('instancesSharingData', () => {
  it('finds a running instance of the same workspace on another branch', () => {
    instance('default@main', 'default', process.pid);
    expect(instancesSharingData(me, shared)).toEqual(['default@main']);
  });
  it('reads the workspace from the slug when the instance has no metadata', () => {
    instance('default@main', null, process.pid);
    expect(instancesSharingData(me, shared)).toEqual(['default@main']);
  });
  it('leaves out itself, stopped instances and other workspaces', () => {
    instance('default@HEAD', 'default', process.pid);
    instance('default@old', 'default', 999999999);
    instance('default@never', 'default', null);
    instance('tada@main', 'tada', process.pid);
    expect(instancesSharingData(me, shared)).toEqual([]);
  });
  it('lets a workspace with one SQLite file per instance run side by side, not one with a single file', () => {
    instance('default@main', 'default', process.pid);
    expect(instancesSharingData(me, { FLEEX_STORAGE_DRIVER: 'sqlite', FLEEX_SQLITE_PATH: '~/qa/{instance}.db' })).toEqual([]);
    expect(instancesSharingData(me, { FLEEX_STORAGE_DRIVER: 'sqlite', FLEEX_SQLITE_PATH: '~/fleex.db' })).toEqual(['default@main']);
    expect(instancesSharingData(me, { FLEEX_STORAGE_DRIVER: 'supabase', FLEEX_SQLITE_PATH: '~/qa/{instance}.db' })).toEqual(['default@main']);
  });
});
