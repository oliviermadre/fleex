import type { Migration } from '../types.js';

/**
 * What a Jev station concluded on a visit (experimental Factory, behind `factoryEnabled`): Jev's answers, their
 * probabilities, the lane they led to and the model version that answered, as JSON beside the run. It is what the
 * station's console reads to show its latest verdicts and to try a threshold on them before it is saved.
 */
const TABLES = ['factory_runs', 'factory_item_runs'];

const migration: Migration = {
  name: '055_factory_run_verdicts',

  async up(ctx) {
    for (const table of TABLES) {
      if (ctx.adapter === 'sqlite') {
        // SQLite has no ADD COLUMN IF NOT EXISTS; a failure means it already exists.
        try { await ctx.exec(`ALTER TABLE ${table} ADD COLUMN verdict TEXT`); } catch { /* already there */ }
      } else {
        await ctx.exec(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS verdict TEXT`);
      }
    }
  },

  async down(ctx) {
    for (const table of TABLES) {
      try { await ctx.exec(`ALTER TABLE ${table} DROP COLUMN verdict`); } catch { /* not there */ }
    }
  },
};

export default migration;
