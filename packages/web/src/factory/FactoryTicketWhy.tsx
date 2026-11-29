import { conditionsOf, evaluate, evaluateAll, isConditional, longCondition } from './armRules';
import { isLinkField, linkReason, mergeTimedOut, type Verdict } from './linkRules';
import { DX, DY, type ArmSpec, type FactoryLayout, type FactoryTicket, type MachineSpec, type PrSnapshot } from './types';

const inside = (m: MachineSpec, x: number, y: number) => m.kind !== 'label' && m.kind !== 'area' && x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h;
const machineAt = (layout: FactoryLayout, x: number, y: number) => layout.machines.find((m) => inside(m, x, y)) ?? null;
/** The arms that take from where the ticket stands: the arms of its departure. */
export function takersOf(layout: FactoryLayout, t: FactoryTicket): ArmSpec[] {
  const here = t.machineId ? layout.machines.find((m) => m.id === t.machineId) ?? null : null;
  return layout.machines.filter((m): m is ArmSpec => m.kind === 'arm' && (() => {
    const sx = m.x - DX[m.dir], sy = m.y - DY[m.dir];
    return here ? inside(here, sx, sy) : !t.machineId && sx === t.x && sy === t.y;
  })());
}
const MARK: Record<Verdict, string> = { yes: '✓', no: '✗', unknown: '…' };
const stateOf = (p: PrSnapshot) => (p.state === 'OPEN' ? (p.isDraft ? 'draft' : 'open') : p.state.toLowerCase());
const ciOf = (p: PrSnapshot) => ({ passed: 'passing', failed: 'failing', running: 'running', none: 'no CI' })[p.ciStatus];
const mergeOf = (p: PrSnapshot) => {
  if (p.state !== 'OPEN') return '—';
  if (p.mergeable === undefined) return 'not asked';
  if (p.mergeable === 'CONFLICTING' || p.mergeStateStatus === 'DIRTY') return 'conflicting';
  if (p.mergeable === 'UNKNOWN' || p.mergeStateStatus === 'UNKNOWN') return 'computing…';
  return ({ BEHIND: 'behind base', BLOCKED: 'blocked' } as Record<string, string>)[p.mergeStateStatus ?? ''] ?? 'clean';
};

/**
 * Why a ticket went where it went, or why it waits (picked on the #842 mock-up, state `ticket-why`): its links, its
 * pull requests as GitHub read them, and each condition of each arm of its departure with ✓, ✗ or …. Shown only when
 * the ticket has links or an arm of its departure looks at them.
 */
export function FactoryTicketWhy({ t, layout, serverTime }: { t: FactoryTicket; layout: FactoryLayout; serverTime?: string }) {
  const info = t.info, now = Date.parse(serverTime ?? '') || Date.now();
  const arms = takersOf(layout, t), conditional = arms.filter(isConditional);
  const lookAtLinks = conditional.some((a) => conditionsOf(a).some((c) => isLinkField(c.field)));
  const links = info?.links, gh = info?.github, repos = info?.repos ?? [];
  if (!info || t.item || (!lookAtLinks && !links?.prs.length && !links?.issues && !links?.slack && !repos.length)) return null;
  const dest = (a: ArmSpec) => { const m = machineAt(layout, a.x + DX[a.dir], a.y + DY[a.dir]); return m ? ('name' in m && m.name) || m.kind : 'the floor'; };
  const name = (a: ArmSpec) => conditionsOf(a).map((c) => longCondition(c)).join(' and ');
  const verdicts = conditional.map((a) => ({ a, v: evaluateAll(conditionsOf(a), info, t.outcome, now) }));
  const plain = arms.find((a) => !isConditional(a));
  const yes = verdicts.filter((x) => x.v === 'yes');
  const verdict = verdicts.some((x) => x.v === 'unknown') ? 'Waits: GitHub has not answered yet'
    : yes.length ? `Taken by the arm « ${name(yes[0]!.a)} » → ${dest(yes[0]!.a)}`
    : plain ? `Taken by the arm without condition → ${dest(plain)}` : 'NO ARM: read again in 30 s';
  const ago = gh?.readAt ? Math.max(0, Math.round((now - Date.parse(gh.readAt)) / 1000)) : null;
  const head = !gh ? 'not read' : gh.status === 'error' ? 'GitHub did not answer' : gh.status === 'pending' || ago === null ? 'not read yet' : `read on GitHub ${ago} s ago`;
  const row = 'grid grid-cols-[auto_1fr] gap-x-2 text-[11px]';
  return (
    <section aria-label="Why it went this way" className="flex flex-none flex-col gap-1.5 border-b border-[var(--theme-border)] px-2.5 py-2 text-[11px]">
      <div className={row}>
        <span className="text-[var(--theme-text-muted)]">Repository</span><span className="truncate">{repos.length ? repos.join(', ') : '—'}</span>
        <span className="text-[var(--theme-text-muted)]">GitHub issue</span><span>{links?.issues ? links.issues : '—'}</span>
        <span className="text-[var(--theme-text-muted)]">Slack message</span><span>{links?.slack ? links.slack : '—'}</span>
      </div>
      <div>
        <div className="font-semibold text-[var(--theme-text-secondary)]">Pull requests · {head}</div>
        {!links?.prs.length ? <div className="text-[var(--theme-text-muted)]">No pull request linked.</div> : (
          <table className="w-full text-left">
            <thead className="text-[var(--theme-text-muted)]"><tr><th className="font-normal">PR</th><th className="font-normal">Repo</th><th className="font-normal">State</th><th className="font-normal">CI</th><th className="font-normal">Merge</th></tr></thead>
            <tbody>
              {(gh?.prs.length ? gh.prs : links.prs.map((ref) => ({ ref, repo: ref.split('#')[0] ?? ref, number: Number(ref.split('#')[1]) } as PrSnapshot))).map((p) => (
                <tr key={p.ref}>
                  <td className="font-mono">#{p.number}</td><td className="truncate">{p.repo.split('/').pop()}</td>
                  {p.state ? <><td>{stateOf(p)}</td><td>{ciOf(p)}</td><td>{mergeTimedOut(p, now) ? 'unknown for 2 min' : mergeOf(p)}</td></> : <td colSpan={3} className="text-[var(--theme-text-muted)]">…</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {conditional.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <b className="text-[var(--theme-text-primary)]">{verdict}</b>
          {verdicts.map(({ a }) => conditionsOf(a).map((c, i) => {
            const v = evaluate(c, info, t.outcome, now);
            return (
              <div key={`${a.id}:${i}`} className="flex gap-1.5">
                <span aria-label={v} className={v === 'yes' ? 'text-[var(--theme-success)]' : v === 'no' ? 'text-[var(--theme-text-muted)]' : 'text-[var(--theme-warning)]'}>{MARK[v]}</span>
                <span className="min-w-0 flex-1">{longCondition(c)} <span className="text-[var(--theme-text-muted)]">→ {dest(a)}{isLinkField(c.field) ? ` · ${linkReason(c, info, now)}` : ''}</span></span>
              </div>
            );
          }))}
          {yes.length > 1 && <div className="text-[var(--theme-text-muted)]">Also matches: {yes.slice(1).map((x) => `« ${name(x.a)} »`).join(', ')}. The ticket goes to the first of them that is free.</div>}
        </div>
      )}
    </section>
  );
}
