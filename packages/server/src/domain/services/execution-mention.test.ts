import { describe, it, expect } from 'vitest';
import { skillIdOfMention, workflowSkillMentionId } from './execution-mention.js';

describe('skillIdOfMention', () => {
  it('reads a skill launched on its own', () => {
    expect(skillIdOfMention('skill:peer-review')).toBe('peer-review');
  });

  it('reads a skill a workflow step or a Factory station launched', () => {
    const id = workflowSkillMentionId('sk-1', '0b1c-exec');
    expect(id.startsWith('workflow:')).toBe(true);
    expect(skillIdOfMention(id)).toBe('sk-1');
  });

  it('keeps a skill id that holds a colon whole', () => {
    expect(skillIdOfMention(workflowSkillMentionId('ns:sk', 'exec'))).toBe('ns:sk');
  });

  it('names no skill for a mention, an agent step or an older workflow run', () => {
    expect(skillIdOfMention('3f2a-mention')).toBeNull();
    expect(skillIdOfMention('workflow:0b1c-exec')).toBeNull();
    expect(skillIdOfMention('panel:abc')).toBeNull();
    expect(skillIdOfMention(null)).toBeNull();
  });
});
