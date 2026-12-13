/**
 * The real writes, on a real migrated SQLite file: the same rows as the former
 * bash installer (AC 20), and a re-run after Ctrl-C does not add a second
 * `Personal` board (RG-SEED, AC 23).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, it, expect, beforeAll } from 'vitest';
import { Database } from 'bun:sqlite';
import { sqliteStore } from '../src/store-sqlite.ts';

const repoRoot = path.resolve(__dirname, '../../..');
let dir: string;
let db: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleex-store-'));
  db = path.join(dir, 'fleex.db');
  const r = spawnSync('bun', ['--conditions', 'development', path.join(repoRoot, 'packages/server/src/infrastructure/migrations/cli-migrate.ts')], {
    cwd: repoRoot,
    env: { ...process.env, FLEEX_STORAGE_DRIVER: 'sqlite', FLEEX_SQLITE_PATH: db },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
});

const query = <T>(sql: string): T[] => {
  const d = new Database(db, { readonly: true });
  try {
    return d.prepare(sql).all() as T[];
  } finally {
    d.close();
  }
};

describe('sqliteStore', () => {
  it('writes the app_config the server expects, then the chosen repositories', () => {
    sqliteStore.writeAppConfig(db, {
      basePath: '/home/camille/projects',
      defaultShell: '/bin/zsh',
      humanDisplayName: 'Camille Durand',
      humanMentionName: 'camille',
    });
    sqliteStore.writeRepositories(db, ['lumen-travel/api', 'oliviermadre/fleex']);
    const [row] = query<{ id: string; data: string }>("SELECT id, data FROM app_config WHERE id = 'singleton'");
    expect(JSON.parse(row!.data)).toEqual({
      basePath: '/home/camille/projects',
      defaultShell: '/bin/zsh',
      repositoryRefreshIntervalMs: 0,
      humanDisplayName: 'Camille Durand',
      humanMentionName: 'camille',
      repositories: ['lumen-travel/api', 'oliviermadre/fleex'],
      resolvedRepositories: [],
    });
  });

  it('seeds three personas and one Personal board, however many times it runs', () => {
    sqliteStore.seed(db, 'camille');
    sqliteStore.seed(db, 'camille');
    const personas = query<{ name: string; human_mention_name: string }>("SELECT name, human_mention_name FROM agent_personas WHERE name IN ('jarvis', 'the-catalyst', 'the-builder') ORDER BY name");
    expect(personas).toEqual([
      { name: 'jarvis', human_mention_name: 'camille' },
      { name: 'the-builder', human_mention_name: 'camille' },
      { name: 'the-catalyst', human_mention_name: 'camille' },
    ]);
    expect(query<{ name: string; emoji: string }>("SELECT name, emoji FROM boards WHERE name = 'Personal'")).toEqual([
      { name: 'Personal', emoji: '🏠' },
    ]);
  });

  it('writes workspaces.json readable by its owner only', () => {
    const file = path.join(dir, 'workspaces.json');
    sqliteStore.writeWorkspaces(file, { basePath: '/home/camille/projects', sqlitePath: db });
    expect((fs.statSync(file).mode & 0o777).toString(8)).toBe('600');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
      workspaces: [
        {
          name: 'default',
          is_default: true,
          basePath: '/home/camille/projects',
          env: { FLEEX_STORAGE_DRIVER: 'sqlite', FLEEX_SQLITE_PATH: db },
        },
      ],
    });
  });
});
