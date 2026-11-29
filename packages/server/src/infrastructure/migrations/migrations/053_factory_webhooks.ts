import type { Migration } from '../types.js';

/**
 * The webhooks of the experimental Factory (behind `factoryEnabled`, see `src/factory/webhooks.ts`): a machine that
 * creates a ticket for every HTTP call that carries its key. What it needs beside its spec is kept here, never in the
 * layout, so that none of it travels with an exported floor:
 *
 * - `factory_webhook_keys`: its one key, hashed (at most one row per machine; revoking deletes it);
 * - `factory_webhook_calls`: its log, the last 50 calls of the last 7 days, without their bodies;
 * - `factory_webhook_stats`: what it received and refused, hour by hour, for its 24-hour counters;
 * - `factory_webhook_tickets`: the ticket each `external_id` created, so that a retried call creates none.
 *
 * Rows of a machine no longer on the floor are left alone, as `factory_intake_pulls` does: its address answers 404.
 */
const migration: Migration = {
  name: '053_factory_webhooks',

  async up(ctx) {
    const ts = ctx.adapter === 'sqlite' ? 'TEXT' : 'TIMESTAMPTZ';
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_webhook_keys (
      machine_id TEXT PRIMARY KEY,
      floor_id TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      created_at ${ts} NOT NULL,
      last_used_at ${ts}
    )`);
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_webhook_calls (
      id TEXT PRIMARY KEY,
      machine_id TEXT NOT NULL,
      at ${ts} NOT NULL,
      status INTEGER NOT NULL,
      reason TEXT,
      ticket_id TEXT,
      ticket_display_id INTEGER,
      repeat INTEGER NOT NULL DEFAULT 1,
      minute TEXT NOT NULL
    )`);
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_webhook_calls_machine_at ON factory_webhook_calls(machine_id, at DESC)');
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_webhook_stats (
      machine_id TEXT NOT NULL,
      hour TEXT NOT NULL,
      received INTEGER NOT NULL DEFAULT 0,
      refused INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (machine_id, hour)
    )`);
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_webhook_tickets (
      machine_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      ticket_id TEXT NOT NULL,
      created_at ${ts} NOT NULL,
      PRIMARY KEY (machine_id, external_id)
    )`);
    if (ctx.adapter === 'supabase') {
      for (const table of ['factory_webhook_keys', 'factory_webhook_calls', 'factory_webhook_stats', 'factory_webhook_tickets']) {
        await ctx.exec(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
        await ctx.exec(`CREATE POLICY "service_role_${table}" ON ${table} FOR ALL USING (true) WITH CHECK (true)`);
      }
    }
  },

  async down(ctx) {
    for (const table of ['factory_webhook_tickets', 'factory_webhook_stats', 'factory_webhook_calls', 'factory_webhook_keys']) await ctx.exec(`DROP TABLE IF EXISTS ${table}`);
  },
};

export default migration;
