import type { Migration } from '../types.js';

/**
 * The chiefs of the experimental Factory (behind `factoryEnabled`, see `src/factory/chief.ts`): what each one did and
 * proposed, kept apart from the layout so that none of it travels with an exported floor. One row per case:
 *
 * - `kind`: `andon` (a question it answered, drafted or passed), `gate` (a decision it took, or watched in shadow),
 *   `atelier` (a workbench it convened), `proposal` (an improvement it proposes: a rung up the ladder, a capacity, a
 *   variant on trial), `deposit` (something handed to it to be done);
 * - `status`: where the case stands (drafted, sent, replaced by the human, contested…);
 * - `payload`: what it is about, as JSON (the question and its answer, the decision and why, the proposal);
 * - `cost_usd`, `execution_id`: what its agent run cost, and which run it was.
 *
 * The registry of cases is what makes precedents: a chief reads how the same station's questions were answered before.
 */
const migration: Migration = {
  name: '055_factory_chief_cases',

  async up(ctx) {
    const ts = ctx.adapter === 'sqlite' ? 'TEXT' : 'TIMESTAMPTZ';
    const json = ctx.adapter === 'sqlite' ? 'TEXT' : 'JSONB';
    const num = ctx.adapter === 'sqlite' ? 'REAL' : 'DOUBLE PRECISION';
    await ctx.exec(`CREATE TABLE IF NOT EXISTS factory_chief_cases (
      id TEXT PRIMARY KEY,
      floor_id TEXT NOT NULL,
      chief_id TEXT NOT NULL,
      chief_name TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      ticket_id TEXT,
      machine_id TEXT,
      status TEXT NOT NULL,
      payload ${json} NOT NULL,
      cost_usd ${num},
      execution_id TEXT,
      created_at ${ts} NOT NULL,
      updated_at ${ts} NOT NULL
    )`);
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_chief_cases_floor ON factory_chief_cases(floor_id, created_at DESC)');
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_chief_cases_ticket ON factory_chief_cases(ticket_id)');
    await ctx.exec('CREATE INDEX IF NOT EXISTS idx_factory_chief_cases_machine ON factory_chief_cases(machine_id, kind)');
    if (ctx.adapter === 'supabase') {
      await ctx.exec('ALTER TABLE factory_chief_cases ENABLE ROW LEVEL SECURITY');
      await ctx.exec(`CREATE POLICY "service_role_factory_chief_cases" ON factory_chief_cases FOR ALL USING (true) WITH CHECK (true)`);
    }
  },

  async down(ctx) {
    await ctx.exec('DROP TABLE IF EXISTS factory_chief_cases');
  },
};

export default migration;
