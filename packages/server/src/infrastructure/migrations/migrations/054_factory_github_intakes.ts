import type { Migration } from '../types.js';

/**
 * The GitHub Intakes of the experimental Factory (behind `factoryEnabled`, see `src/factory/github-intake.ts`): a dock
 * that reads the issues of a GitHub Project matching a filter, and creates a ticket for each one entering it. What it
 * needs beside its spec is kept here, never in the layout, so that none of it travels with an exported floor:
 *
 * - `factory_github_state`: one row per machine: the issues that matched at its last pull (`known`, JSON), when it was
 *   started, its last pull, the rate limit, an import in progress;
 * - `factory_github_log`: its log, the last 7 days;
 * - `factory_github_stats`: what it created and found already on the floor, hour by hour, for its 24-hour counters;
 * - `factory_github_claims`: one row per issue (`owner/name#n`, lower case) a GitHub Intake created a ticket for, so
 *   that two intakes, or two servers, seeing it at once create one ticket only.
 */
const migration: Migration = {
  name: '054_factory_github_intakes',

  async up(ctx) {
    const ts = ctx.adapter === 'sqlite' ? 'TEXT' : 'TIMESTAMPTZ';
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_github_state (
      machine_id TEXT PRIMARY KEY,
      floor_id TEXT NOT NULL,
      known TEXT NOT NULL DEFAULT '[]',
      config_key TEXT NOT NULL DEFAULT '',
      started_at ${ts},
      last_pull_at ${ts},
      last_pull_ok INTEGER,
      last_error TEXT,
      rate_limited_until ${ts},
      import_total INTEGER,
      import_done INTEGER NOT NULL DEFAULT 0,
      import_failed INTEGER NOT NULL DEFAULT 0,
      updated_at ${ts} NOT NULL
    )`);
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_github_log (
      id TEXT PRIMARY KEY,
      machine_id TEXT NOT NULL,
      at ${ts} NOT NULL,
      kind TEXT NOT NULL,
      text TEXT,
      ticket_id TEXT,
      ticket_display_id INTEGER,
      issue_key TEXT,
      issue_title TEXT,
      repeat INTEGER NOT NULL DEFAULT 1
    )`);
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_github_log_machine_at ON factory_github_log(machine_id, at DESC)');
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_github_stats (
      machine_id TEXT NOT NULL,
      hour TEXT NOT NULL,
      created INTEGER NOT NULL DEFAULT 0,
      skipped INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (machine_id, hour)
    )`);
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_github_claims (
      issue_key TEXT PRIMARY KEY,
      machine_id TEXT NOT NULL,
      ticket_id TEXT NOT NULL,
      created_at ${ts} NOT NULL
    )`);
    if (ctx.adapter === 'supabase') {
      for (const table of ['factory_github_state', 'factory_github_log', 'factory_github_stats', 'factory_github_claims']) {
        await ctx.exec(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
        await ctx.exec(`CREATE POLICY "service_role_${table}" ON ${table} FOR ALL USING (true) WITH CHECK (true)`);
      }
    }
  },

  async down(ctx) {
    for (const table of ['factory_github_claims', 'factory_github_stats', 'factory_github_log', 'factory_github_state']) await ctx.exec(`DROP TABLE IF EXISTS ${table}`);
  },
};

export default migration;
