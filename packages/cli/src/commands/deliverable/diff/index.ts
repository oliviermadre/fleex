import type { DeliverableVersion, DeliverableVersionList } from '@fleex/shared';
import { computeLineDiff, diffStats, formatUnifiedDiff } from '@fleex/shared';
import type { CommandDef } from '../../../core/types.ts';
import { c, die, present } from '../../../core/colors.ts';
import { apiBase, apiGet } from '../../../core/api.ts';
import { parseVersion, renderColouredDiff } from '../_versions.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'diff',
  access: 'read',
  description: 'Unified diff between two versions of a deliverable (one number: that version → the current one)',
  setup(cmd) {
    cmd.argument('<id>', 'Deliverable UUID');
    cmd.argument('<a>', 'From version (e.g. 2)');
    cmd.argument('[b]', 'To version (default: the current one)');
  },
  action: async (idArg: string, aArg: string, bArg: string | undefined) => {
    const a = parseVersion(aArg);
    if (a === null) die(`Invalid version "${aArg}".`);
    let b: number;
    const url = `${apiBase()}/api/deliverables/${encodeURIComponent(idArg.trim())}/versions`;
    if (bArg === undefined) {
      b = (await apiGet<DeliverableVersionList>(url)).current;
    } else {
      const n = parseVersion(bArg);
      if (n === null) die(`Invalid version "${bArg}".`);
      b = n;
    }
    const [from, to] = await Promise.all([apiGet<DeliverableVersion>(`${url}/${a}`), apiGet<DeliverableVersion>(`${url}/${b}`)]);
    const stats = diffStats(computeLineDiff(from.content, to.content));
    present(
      { ok: true, from: from.version, to: to.version, titleChanged: from.title !== to.title, ...stats, diff: formatUnifiedDiff(from, to) },
      () => {
        const out = (l = '') => process.stdout.write(`${l}\n`);
        if (from.title === to.title && from.content === to.content) {
          out(c.dim(`No difference between v${from.version} and v${to.version}.`));
          return;
        }
        out(renderColouredDiff(from, to));
        out(c.dim(`v${from.version} → v${to.version}  `) + c.green(`+${stats.added}`) + ' ' + c.red(`−${stats.removed}`));
      },
    );
  },
};

export default def;
