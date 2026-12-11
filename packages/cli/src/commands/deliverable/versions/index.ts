import type { DeliverableVersionList } from '@fleex/shared';
import type { CommandDef } from '../../../core/types.ts';
import { c, padEndVisible, present } from '../../../core/colors.ts';
import { apiBase, apiGet } from '../../../core/api.ts';

/** The `versions` table, one string per line: `v | name | status | author | date`, current marked `*`. */
export function versionsTable(list: DeliverableVersionList): string[] {
  const rows = list.versions.map((v) => [
    `${v.isCurrent || v.version === list.current ? '*' : ' '}v${v.version}`,
    v.name ?? '—',
    v.status,
    v.authorName,
    v.createdAt.slice(0, 16).replace('T', ' '),
  ]);
  const header = [' v', 'name', 'status', 'author', 'date'];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const fmt = (cells: string[]) => cells.map((cell, i) => (i === cells.length - 1 ? cell : padEndVisible(cell, widths[i]!))).join('  ');
  const lines = [c.bold(fmt(header)), ...rows.map(fmt)];
  if (list.historyStartsAt > 1) lines.push(c.dim('(earlier versions not kept)'));
  return lines;
}

const def: CommandDef = {
  workspaceAware: true,
  name: 'versions',
  access: 'read',
  aliases: ['history'],
  description: 'List the versions of a deliverable, newest first (current marked *)',
  setup(cmd) {
    cmd.argument('<id>', 'Deliverable UUID');
  },
  action: async (id: string) => {
    const list = await apiGet<DeliverableVersionList>(`${apiBase()}/api/deliverables/${encodeURIComponent(id.trim())}/versions`);
    present({ ok: true, ...list }, () => {
      for (const l of versionsTable(list)) process.stdout.write(`${l}\n`);
    });
  },
};

export default def;
