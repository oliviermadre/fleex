import type { CommandDef } from '../../../core/types.ts';
import { c, die, present } from '../../../core/colors.ts';
import { apiBase, apiGet } from '../../../core/api.ts';
import type { DeliverableVersion } from '@fleex/shared';
import type { ListedDeliverable } from '../_shared.ts';
import { parseVersion } from '../_versions.ts';

const def: CommandDef = {
  workspaceAware: true,
  name: 'show',
  access: 'read',
  aliases: ['view', 'get'],
  description: 'Read one deliverable by id, whatever it belongs to (ticket or routine run): metadata and full content',
  setup(cmd) {
    cmd.argument('<id>', 'Deliverable UUID (from `deliverable search`, `agenda show`, `ticket deliverable list`)');
    cmd.option('--content-only', 'Print only the raw content (no header)');
    cmd.option('--version <n>', 'Show this version instead of the current one (see `fleex deliverable versions`)');
  },
  action: async (id: string, opts: { contentOnly?: boolean; version?: string }) => {
    const url = `${apiBase()}/api/deliverables/${encodeURIComponent(id.trim())}`;
    let d = await apiGet<ListedDeliverable>(url);
    let version: DeliverableVersion | null = null;
    if (opts.version !== undefined) {
      const n = parseVersion(opts.version);
      if (n === null) die(`Invalid --version "${opts.version}".`);
      version = await apiGet<DeliverableVersion>(`${url}/versions/${n}`);
      // The version's own title, content and status, on the deliverable's identity.
      d = { ...d, title: version.title, content: version.content, status: version.status, version: version.version };
    }
    present(version ? { ok: true, deliverable: d, version } : { ok: true, deliverable: d }, () => {
      if (opts.contentOnly) {
        process.stdout.write(d.content.endsWith('\n') ? d.content : `${d.content}\n`);
        return;
      }
      const out = (l = '') => process.stdout.write(`${l}\n`);
      out();
      out(`  ${c.bold(d.title)}  ${c.dim(`[${d.type}]`)}  by ${c.cyan(d.agentName)}  ${d.status}  ${c.dim(`v${d.version}`)}`);
      out(`  ${c.bold('UUID:')}     ${c.dim(d.id)}`);
      if (d.ticketId) out(`  ${c.bold('Ticket:')}   ${c.dim(d.ticketId)}`);
      if (d.workflowRunId) out(`  ${c.bold('Run:')}      ${c.dim(d.workflowRunId)}`);
      out(`  ${c.bold('Created:')}  ${c.dim(d.createdAt)}`);
      if (version) {
        const current = version.isCurrent ? ' (current)' : '';
        const named = version.name ? ` « ${version.name} »` : '';
        out(`  ${c.bold('Version:')}  ${c.dim(`v${version.version}${named} by ${version.authorName}, ${version.createdAt}${current}`)}`);
      }
      out('  ────────────────────────────────────────────────────────');
      for (const line of String(d.content).split('\n')) out(`    ${line}`);
      out();
    });
  },
};

export default def;
