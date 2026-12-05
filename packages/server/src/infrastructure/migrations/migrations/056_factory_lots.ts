import type { Migration } from '../types.js';

/**
 * The lots of the Factory's batch zones (experimental Factory, behind `factoryEnabled`): which tickets a zone froze
 * together, what formed the lot, and where its run stands. The members are written once, when the lot forms, and
 * never change. One lot at most is open per zone: the unique index on the lots that are not done is that claim, so
 * two instances sharing the storage cannot each form one.
 */
const migration: Migration = {
  name: '056_factory_lots',

  async up(ctx) {
    const ts = ctx.adapter === 'sqlite' ? 'TEXT' : 'TIMESTAMPTZ';
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_lots (
      id TEXT PRIMARY KEY,
      floor_id TEXT NOT NULL,
      machine_id TEXT NOT NULL,
      machine_name TEXT NOT NULL DEFAULT '',
      trigger TEXT NOT NULL,
      status TEXT NOT NULL,
      ticket_ids TEXT NOT NULL,
      due_at ${ts},
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at ${ts} NOT NULL,
      started_at ${ts},
      finished_at ${ts},
      execution_id TEXT,
      error TEXT,
      reply TEXT
    )`);
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_lots_machine ON factory_lots(machine_id, created_at)');
    await ctx.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_factory_lots_open ON factory_lots(machine_id) WHERE status <> 'done'`);
    if (ctx.adapter === 'supabase') {
      await ctx.exec('ALTER TABLE factory_lots ENABLE ROW LEVEL SECURITY');
      await ctx.exec(`CREATE POLICY "service_role_factory_lots" ON factory_lots FOR ALL USING (true) WITH CHECK (true)`);
    }
  },

  async down(ctx) {
    await ctx.exec('DROP TABLE IF EXISTS factory_lots');
  },
};

export default migration;
