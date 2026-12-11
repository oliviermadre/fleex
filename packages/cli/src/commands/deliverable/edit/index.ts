import { readFileSync } from 'node:fs';
import type { DeliverableVersion, DeliverableVersionMeta, TicketDeliverable } from '@fleex/shared';
import { isSystemDeliverableType } from '@fleex/shared';
import type { CommandDef } from '../../../core/types.ts';
import { c, die, isJsonMode, present } from '../../../core/colors.ts';
import { apiBase, apiGet, apiRequest } from '../../../core/api.ts';
import { assertValidStatus } from '../../ticket/deliverable/_shared.ts';
import { parseVersion, replaceExact, shortId } from '../_versions.ts';

export interface EditOptions {
  file?: string;
  replace?: string;
  with?: string;
  all?: boolean;
  title?: string;
  status?: string;
  name?: string;
  baseVersion?: string;
  agentName?: string;
}

interface CreatedResponse { deliverable: TicketDeliverable; version: DeliverableVersionMeta }
interface UnchangedResponse { unchanged: boolean; deliverable: TicketDeliverable }
interface ErrorResponse {
  error?: string;
  message?: string;
  current?: DeliverableVersionMeta;
  currentVersion?: number;
}

/**
 * Print a refusal and exit 1. Every refusal of this command ends with "No version
 * created." when it is about content: the caller must be able to trust that an
 * error left the deliverable untouched.
 */
function fail(code: string, message: string, extra: Record<string, unknown> = {}): never {
  if (isJsonMode()) {
    process.stdout.write(JSON.stringify({ ok: false, error: code, message, ...extra }) + '\n');
  } else {
    process.stderr.write(`${c.red(message)}\n`);
  }
  process.exit(1);
}

const SYSTEM_MESSAGE = "✗ System deliverables can't be edited.";

function conflictMessage(base: number, current: number, author: string | undefined): string {
  return `✗ --base-version ${base} but current is v${current}${author ? ` (saved by ${author})` : ''}. No version created.`;
}

const def: CommandDef = {
  workspaceAware: true,
  name: 'edit',
  access: 'write',
  description:
    'Save a new version of a deliverable: whole content from a file, or an exact text replacement in the current version. ' +
    'Earlier versions are kept (`fleex deliverable versions <id>`).',
  setup(cmd) {
    cmd.argument('<deliverable-id>', 'Deliverable UUID (from `deliverable search`, `ticket deliverable list`)');
    cmd.option('--file <path>', 'Replace the whole content with this file');
    cmd.option('--replace <old>', 'Exact, case-sensitive text to replace in the current version (with --with)');
    cmd.option('--with <new>', 'Replacement text for --replace ("" deletes it)');
    cmd.option('--all', 'With --replace: replace every occurrence');
    cmd.option('--title <title>', 'Also change the title');
    cmd.option('--status <status>', 'Status of the new version: draft | final (default: the current one)');
    cmd.option('--name <name>', 'Version name — what changed, in a few words');
    cmd.option('--base-version <n>', 'Refuse to save if the current version is no longer n');
    cmd.option('--agent-name <name>', 'Author name shown on the version (default: cli)');
  },
  action: async (idArg: string, opts: EditOptions) => {
    const id = idArg.trim();
    const replacing = opts.replace !== undefined;
    if (opts.file !== undefined && replacing) die('Use either --file or --replace, not both.');
    if (opts.file === undefined && !replacing && opts.title === undefined) die('Pass --file, --replace/--with or --title.');
    if (replacing && opts.with === undefined) die('--replace needs --with (use --with "" to delete the text).');
    if (!replacing && opts.with !== undefined) die('--with goes with --replace.');
    if (!replacing && opts.all) die('--all goes with --replace.');
    if (opts.status !== undefined) assertValidStatus(opts.status);
    let userBase: number | undefined;
    if (opts.baseVersion !== undefined) {
      const n = parseVersion(opts.baseVersion);
      if (n === null) die(`Invalid --base-version "${opts.baseVersion}".`);
      userBase = n;
    }

    const base = apiBase();
    const delivUrl = `${base}/api/deliverables/${encodeURIComponent(id)}`;
    const body: Record<string, unknown> = { source: 'cli' };
    if (opts.agentName?.trim()) body.authorName = opts.agentName.trim();
    if (opts.title !== undefined) body.title = opts.title;
    if (opts.status !== undefined) body.status = opts.status;
    if (opts.name !== undefined) body.name = opts.name;
    if (userBase !== undefined) body.baseVersion = userBase;

    if (opts.file !== undefined) {
      try {
        body.content = readFileSync(opts.file, 'utf8');
      } catch (e) {
        die(`Cannot read --file ${opts.file}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    if (replacing) {
      // Read the current version right before writing, and pin the write to it:
      // a save in between must not be overwritten by a replacement computed on
      // content it never saw.
      const current = await apiGet<TicketDeliverable>(delivUrl);
      if (isSystemDeliverableType(current.type)) fail('SYSTEM_DELIVERABLE', SYSTEM_MESSAGE);
      if (userBase !== undefined && userBase !== current.version) {
        const meta = await apiRequest<DeliverableVersion>('GET', `${delivUrl}/versions/${current.version}`);
        fail('VERSION_CONFLICT', conflictMessage(userBase, current.version, meta.ok ? meta.body.authorName : undefined), {
          currentVersion: current.version,
        });
      }
      const r = replaceExact(current.content ?? '', opts.replace!, opts.with!, Boolean(opts.all));
      if (r.kind === 'not-found') {
        fail('TEXT_NOT_FOUND', `✗ Text not found in v${current.version}. No version created.`, { currentVersion: current.version });
      }
      if (r.kind === 'ambiguous') {
        fail(
          'TEXT_AMBIGUOUS',
          `✗ ${r.count} occurrences in v${current.version} — make the text more specific or add --all. No version created.`,
          { occurrences: r.count, currentVersion: current.version },
        );
      }
      body.content = r.content;
      body.baseVersion = current.version;
    }

    const res = await apiRequest<CreatedResponse | UnchangedResponse | ErrorResponse>('POST', `${delivUrl}/versions`, body);

    if (!res.ok) {
      const e = (res.body ?? {}) as ErrorResponse;
      if (res.status === 409 && e.error === 'VERSION_CONFLICT') {
        const now = e.currentVersion ?? e.current?.version ?? 0;
        if (userBase !== undefined) {
          fail('VERSION_CONFLICT', conflictMessage(userBase, now, e.current?.authorName), { currentVersion: now, current: e.current });
        }
        fail('VERSION_CONFLICT', `Deliverable changed while editing (now v${now}). Re-run the command.`, {
          currentVersion: now, current: e.current,
        });
      }
      if (e.error === 'SYSTEM_DELIVERABLE') fail('SYSTEM_DELIVERABLE', SYSTEM_MESSAGE);
      if (e.error === 'CONTENT_EMPTY') fail('CONTENT_EMPTY', "✗ Content can't be empty. No version created.");
      die(`API error (HTTP ${res.status}): ${e.message ?? e.error ?? JSON.stringify(res.body)}`);
    }

    if (res.status === 201) {
      const { deliverable, version } = res.body as CreatedResponse;
      present({ ok: true, deliverable, version }, () => {
        const named = version.name ? ` « ${version.name} »` : '';
        process.stdout.write(`${c.green('✓')} Deliverable ${shortId(deliverable.id)} → v${version.version}${named}\n`);
      });
      return;
    }

    const { unchanged, deliverable } = res.body as UnchangedResponse;
    if (unchanged) {
      present({ ok: true, unchanged: true, deliverable }, () => {
        process.stdout.write(`No change: content is identical to v${deliverable.version}. No version created.\n`);
      });
      return;
    }
    // Same title and content, new status: the current version's status changes in place (RG-3).
    present({ ok: true, unchanged: false, statusOnly: true, deliverable }, () => {
      process.stdout.write(
        `${c.green('✓')} Deliverable ${shortId(deliverable.id)} v${deliverable.version} is now ${deliverable.status} (status only, no new version)\n`,
      );
    });
  },
};

export default def;
