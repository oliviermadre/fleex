import type { Migration } from '../types.js';

/**
 * The history of a deliverable (#992). Each save that changes its title or its content freezes a full copy here;
 * `deliverables` keeps a copy of the current version, so every existing read (lists, search, prompts, mobile) is
 * untouched. Each existing deliverable gets one row carrying its current counter (not 1): numbers already quoted
 * ("v3") stay right, and a lowest kept version > 1 tells the reader the earlier history was not kept.
 */
const migration: Migration = {
  name: '058_deliverable_versions',

  async up(ctx) {
    const ts = ctx.adapter === 'sqlite' ? 'TEXT' : 'TIMESTAMPTZ';
    await ctx.exec(`CREATE TABLE IF NOT EXISTS deliverable_versions (
      id TEXT PRIMARY KEY,
      deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      status TEXT NOT NULL,
      name TEXT,
      author_kind TEXT NOT NULL,
      author_name TEXT NOT NULL,
      restored_from INTEGER,
      created_at ${ts} NOT NULL
    )`);
    await ctx.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_deliverable_versions_deliverable_version ON deliverable_versions(deliverable_id, version)',
    );

    // Backfill: one row per deliverable that has none yet (a rerun inserts nothing). The id is derived from the
    // deliverable's so the statement stays one portable INSERT … SELECT.
    await ctx.exec(`INSERT INTO deliverable_versions
        (id, deliverable_id, version, title, content, status, name, author_kind, author_name, restored_from, created_at)
      SELECT d.id || ':v' || d.version, d.id, d.version, d.title, d.content, d.status, NULL,
        CASE WHEN d.agent_name = 'user' THEN 'human' WHEN d.agent_name = 'cli' THEN 'cli' ELSE 'agent' END,
        d.agent_name, NULL, d.updated_at
      FROM deliverables d
      WHERE NOT EXISTS (SELECT 1 FROM deliverable_versions v WHERE v.deliverable_id = d.id)`);

    if (ctx.adapter === 'supabase') {
      await ctx.exec('ALTER TABLE deliverable_versions ENABLE ROW LEVEL SECURITY');
      await ctx.exec(
        `CREATE POLICY "service_role_deliverable_versions" ON deliverable_versions FOR ALL USING (true) WITH CHECK (true)`,
      );
    }
  },

  async down(ctx) {
    await ctx.exec('DROP TABLE IF EXISTS deliverable_versions');
  },
};

export default migration;
