/**
 * How an execution's `mentionId` names the skill it ran.
 *
 * A skill run has no mention behind it, so its `mentionId` is synthetic:
 * - `skill:<skillId>` when it was launched on its own (button, comment);
 * - `workflow:skill:<skillId>:<executionId>` when a workflow step or a Factory
 *   station ran it. The `workflow:` prefix keeps it out of the standalone
 *   listings (Execution Log, agenda), as for any workflow-owned execution; the
 *   skill id is kept so the run still counts as a run of that skill.
 *
 * Runs recorded before the second form existed carry `workflow:<executionId>`:
 * nothing in them names the skill, and they read as plain workflow executions.
 */
const SKILL_PREFIX = 'skill:';
const WORKFLOW_SKILL_PREFIX = 'workflow:skill:';

/** The `mentionId` of a skill run launched by a workflow step or a Factory station. */
export function workflowSkillMentionId(skillId: string, executionId: string): string {
  return `${WORKFLOW_SKILL_PREFIX}${skillId}:${executionId}`;
}

/** The skill an execution ran, whoever launched it; null when it ran none. */
export function skillIdOfMention(mentionId: string | null | undefined): string | null {
  if (!mentionId) return null;
  if (mentionId.startsWith(SKILL_PREFIX)) return mentionId.slice(SKILL_PREFIX.length) || null;
  if (mentionId.startsWith(WORKFLOW_SKILL_PREFIX)) {
    const rest = mentionId.slice(WORKFLOW_SKILL_PREFIX.length);
    const end = rest.lastIndexOf(':');
    return end > 0 ? rest.slice(0, end) : null;
  }
  return null;
}
