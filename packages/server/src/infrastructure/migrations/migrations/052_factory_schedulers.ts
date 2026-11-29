import type { Migration } from '../types.js';

/**
 * The Factory's Schedulers (experimental Factory, behind `factoryEnabled`): where each one stands, apart from the layout
 * (its next slot, its failures in a row, its automatic pause), and its history, one row per run or skipped slot.
 * `next_run_at` is also the claim: a slot is taken by the instance whose compare-and-set moves it on, as routines do.
 */
const migration: Migration = {
  name: '052_factory_schedulers',

  async up(ctx) {
    const ts = ctx.adapter === 'sqlite' ? 'TEXT' : 'TIMESTAMPTZ';
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_scheduler_states (
      machine_id TEXT PRIMARY KEY,
      floor_id TEXT NOT NULL,
      next_run_at ${ts},
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      paused_at ${ts},
      paused_reason TEXT,
      updated_at ${ts} NOT NULL
    )`);
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_scheduler_states_floor ON factory_scheduler_states(floor_id)');
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_scheduler_runs (
      id TEXT PRIMARY KEY,
      floor_id TEXT NOT NULL,
      machine_id TEXT NOT NULL,
      trigger TEXT NOT NULL,
      outcome TEXT NOT NULL,
      due_at ${ts},
      started_at ${ts} NOT NULL,
      finished_at ${ts},
      ticket_id TEXT,
      reason TEXT,
      execution_id TEXT,
      deliverable_id TEXT
    )`);
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_scheduler_runs_machine ON factory_scheduler_runs(machine_id, started_at)');
    if (ctx.adapter === 'supabase') {
      await ctx.exec('ALTER TABLE factory_scheduler_states ENABLE ROW LEVEL SECURITY');
      await ctx.exec(`CREATE POLICY "service_role_factory_scheduler_states" ON factory_scheduler_states FOR ALL USING (true) WITH CHECK (true)`);
      await ctx.exec('ALTER TABLE factory_scheduler_runs ENABLE ROW LEVEL SECURITY');
      await ctx.exec(`CREATE POLICY "service_role_factory_scheduler_runs" ON factory_scheduler_runs FOR ALL USING (true) WITH CHECK (true)`);
    }
  },

  async down(ctx) {
    await ctx.exec('DROP TABLE IF EXISTS factory_scheduler_runs');
    await ctx.exec('DROP TABLE IF EXISTS factory_scheduler_states');
  },
};

export default migration;
