import { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { DEFAULT_BOARD, PERSONAS, PERSONA_MODEL, writeWorkspacesFile, type Store } from './store.ts';

function open(dbFile: string): Database {
  const db = new Database(dbFile, { create: true });
  db.exec('PRAGMA journal_mode = WAL');
  return db;
}

function saveConfig(db: Database, config: Record<string, unknown>): void {
  db.prepare('INSERT OR REPLACE INTO app_config (id, data, updated_at) VALUES (?, ?, ?)').run(
    'singleton',
    JSON.stringify(config),
    new Date().toISOString(),
  );
}

export const sqliteStore: Store = {
  writeAppConfig(dbFile, input) {
    const db = open(dbFile);
    try {
      saveConfig(db, {
        basePath: input.basePath,
        defaultShell: input.defaultShell,
        repositoryRefreshIntervalMs: 0,
        humanDisplayName: input.humanDisplayName,
        humanMentionName: input.humanMentionName,
        repositories: [],
        resolvedRepositories: [],
      });
    } finally {
      db.close();
    }
  },

  writeRepositories(dbFile, repositories) {
    const db = open(dbFile);
    try {
      const row = db.prepare('SELECT data FROM app_config WHERE id = ?').get('singleton') as { data: string } | null;
      const config = row ? (JSON.parse(row.data) as Record<string, unknown>) : {};
      config['repositories'] = repositories;
      config['resolvedRepositories'] = [];
      saveConfig(db, config);
    } finally {
      db.close();
    }
  },

  seed(dbFile, mentionName) {
    const db = open(dbFile);
    try {
      db.exec('PRAGMA foreign_keys = ON');
      const now = new Date().toISOString();
      const insertPersona = db.prepare(
        'INSERT OR IGNORE INTO agent_personas (id, name, display_name, model, soul_md, identity_md, memory_md, human_mention_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const p of PERSONAS) {
        insertPersona.run(randomUUID(), p.name, p.displayName, PERSONA_MODEL, p.soul, '', '', mentionName, now, now);
      }
      const board = db.prepare('SELECT 1 FROM boards WHERE name = ? LIMIT 1').get(DEFAULT_BOARD.name);
      if (!board) {
        db.prepare('INSERT INTO boards (id, name, emoji, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
          randomUUID(),
          DEFAULT_BOARD.name,
          DEFAULT_BOARD.emoji,
          now,
          now,
        );
      }
    } finally {
      db.close();
    }
  },

  writeWorkspaces: writeWorkspacesFile,
};
