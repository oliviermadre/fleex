import type { Migration } from '../types.js';

/**
 * A zone can run one release per ticket (trigger `release`), alongside its single open lot: those rows are the run
 * of ONE ticket (`ticket_ids` holds that ticket), and several may be open at once on a zone. The unique index that
 * claims "one open lot per zone" (056) therefore leaves the release runs out; the other triggers stay claimed.
 * Partial indexes are accepted by SQLite and PostgreSQL alike, and no table is created, so no new RLS policy.
 */
const migration: Migration = {
  name: '057_factory_release_runs',

  async up(ctx) {
    await ctx.exec('DROP INDEX IF EXISTS idx_factory_lots_open');
    await ctx.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_factory_lots_open ON factory_lots(machine_id) WHERE status <> 'done' AND trigger <> 'release'`);
  },

  async down(ctx) {
    await ctx.exec('DROP INDEX IF EXISTS idx_factory_lots_open');
    await ctx.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_factory_lots_open ON factory_lots(machine_id) WHERE status <> 'done'`);
  },
};

export default migration;
