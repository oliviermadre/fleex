import type { CommandDef } from '../../../core/types.ts';
import { c, info, present } from '../../../core/colors.ts';
import { apiGet } from '../../../core/api.ts';
import { renderTable, trunc } from '../../../core/agentic.ts';
import { ago, floorFlag, floorOf, fx, onFloor, refOf, spansFloors, type Need } from '../_shared.ts';

/** What to do about each thing a ticket waits for. */
const HINT: Record<string, string> = {
  decision: 'fleex factory ticket decide <ref> <outcome>',
  question: 'answer in its thread (fleex ticket comment <ref> "…"): its station runs again',
  failed: 'fleex factory ticket retry <ref>, or put-back <ref> --as <outcome>',
  aside: 'fleex factory ticket put-back <ref> [--as <outcome>]',
  floor: 'fleex factory ticket move <ref> --to <machine>',
  zone: 'do the work, then fleex factory ticket move <ref> --to <machine>',
};

const def: CommandDef = {
  workspaceAware: true,
  name: 'needs',
  access: 'read',
  description: 'What waits for someone on the floor (on every floor of the factory, or on one with --floor) — a decision at a gate, a question, a failed run, a ticket set aside or lying on the floor; longest wait first',
  setup(cmd) {
    floorFlag(cmd, 'Only what waits on this floor');
  },
  action: async (opts: { floor?: string }) => {
    const needs = await apiGet<(Need & { floorId?: string; floor?: string })[]>(fx(onFloor('/needs', await floorOf(opts))));
    present(needs, () => {
      if (needs.length === 0) { info('Nothing on the floor waits for anyone.'); return; }
      const floors = spansFloors(needs);
      renderTable(['REF', 'WAITS FOR', ...(floors ? ['FLOOR'] : []), 'WHERE', 'FOR', 'TITLE', 'OUTCOMES'], needs.map((n) => [
        refOf(n.token), c.yellow(n.label), ...(floors ? [trunc(n.floor ?? '-', 16)] : []), trunc(n.token.where, 22), ago(n.waitMs), trunc(n.token.title, 44), n.token.outcomes.join(', ') || '-',
      ]));
      for (const kind of [...new Set(needs.map((n) => n.kind))]) process.stdout.write(`  ${c.dim(`${kind.padEnd(9)} → ${HINT[kind]}`)}\n`);
      info(`${needs.length} waiting`);
    });
  },
};

export default def;
