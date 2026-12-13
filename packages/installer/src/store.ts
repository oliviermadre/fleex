/**
 * The writes of a fresh install. Same rows and files as the former bash
 * installer: `app_config` singleton, `workspaces.json` (0600), three personas
 * and the `Personal` board. The SQLite implementation is in `store-sqlite.ts`,
 * kept apart because `bun:sqlite` only loads under Bun.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface AppConfigInput {
  basePath: string;
  defaultShell: string;
  humanDisplayName: string;
  humanMentionName: string;
}

export interface Store {
  writeAppConfig(dbFile: string, input: AppConfigInput): void;
  /** Replace `repositories` and clear `resolvedRepositories` (RG-WRITE). */
  writeRepositories(dbFile: string, repositories: string[]): void;
  /** Personas (idempotent) and the `Personal` board, only when no board has that name (RG-SEED). */
  seed(dbFile: string, mentionName: string): void;
  writeWorkspaces(file: string, input: { basePath: string; sqlitePath: string }): void;
}

export const PERSONAS = [
  {
    name: 'jarvis',
    displayName: 'Jarvis',
    soul: 'You are Jarvis, a personal AI assistant. You are helpful, efficient, and proactive.',
  },
  {
    name: 'the-catalyst',
    displayName: 'The Catalyst',
    soul: 'You are The Catalyst, a project manager agent. You break down complex projects into actionable tasks, track progress, and keep teams aligned.',
  },
  {
    name: 'the-builder',
    displayName: 'The Builder',
    soul: 'You are The Builder, a software developer agent. You write clean, tested, production-quality code. You follow best practices and focus on maintainability.',
  },
] as const;

export const PERSONA_MODEL = 'claude-sonnet-4-20250514';
export const DEFAULT_BOARD = { name: 'Personal', emoji: '🏠' } as const;

/** `workspaces.json` with the single `default` workspace; it holds secrets later, hence 0600. */
export function writeWorkspacesFile(file: string, input: { basePath: string; sqlitePath: string }): void {
  const workspaces = {
    workspaces: [
      {
        name: 'default',
        is_default: true,
        basePath: input.basePath,
        env: { FLEEX_STORAGE_DRIVER: 'sqlite', FLEEX_SQLITE_PATH: input.sqlitePath },
      },
    ],
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(workspaces, null, 2) + '\n', { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}
