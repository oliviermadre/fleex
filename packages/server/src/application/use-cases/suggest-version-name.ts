import { formatUnifiedDiff } from '@fleex/shared';
import type { JsonModelPort } from './suggest-action.js';
import type { DeliverableVersionsUseCase } from './deliverable-versions.js';
import { normalizeVersionName } from './deliverable-versions.js';

/** The diff sent to Haiku is cut here (S8): a name needs the gist, not a whole rewrite. */
export const SUGGESTION_DIFF_MAX = 8_000;
export const SUGGESTION_TIMEOUT_MS = 10_000;

export class VersionNameSuggestionUnavailableError extends Error {
  constructor(reason: string) {
    super(`Version name suggestion unavailable: ${reason}`);
    this.name = 'VersionNameSuggestionUnavailableError';
  }
}

const SYSTEM_PROMPT = [
  'You name a new version of a document from the diff between the previous version and the new one.',
  'Answer with the name only: 3 to 8 words, in the language of the document, as a noun phrase describing',
  'what changed (e.g. "Ajout des filtres par période", "Fix of the intro typo").',
  'No quotes, no final period, no "v2"/"version" prefix.',
].join(' ');

/**
 * Suggest a version name for an unsaved draft (D4, D5): one non-agentic Haiku call, the same path as
 * `suggest-action`. Never blocks a save: the caller treats any failure as "no suggestion".
 */
export class SuggestVersionNameUseCase {
  constructor(
    private readonly versions: DeliverableVersionsUseCase,
    private readonly model: JsonModelPort,
    private readonly timeoutMs = SUGGESTION_TIMEOUT_MS,
  ) {}

  async execute(input: { deliverableId: string; baseVersion: number; title: string; content: string }): Promise<string> {
    const base = await this.versions.get(input.deliverableId, input.baseVersion);
    const diff = formatUnifiedDiff(base, { title: input.title, content: input.content }).slice(0, SUGGESTION_DIFF_MAX);
    const prompt = `Document title: ${input.title}\n\nDiff from v${input.baseVersion}:\n${diff}`;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new VersionNameSuggestionUnavailableError('timeout')), this.timeoutMs);
    });
    let raw: string;
    try {
      raw = await Promise.race([this.model.complete(SYSTEM_PROMPT, prompt), timeout]);
    } catch (err) {
      if (err instanceof VersionNameSuggestionUnavailableError) throw err;
      throw new VersionNameSuggestionUnavailableError(err instanceof Error ? err.message : String(err));
    } finally {
      clearTimeout(timer);
    }
    const name = normalizeVersionName(cleanSuggestion(raw));
    if (!name) throw new VersionNameSuggestionUnavailableError('empty answer');
    return name;
  }
}

/** First non-empty line, without wrapping quotes or a final period. */
export function cleanSuggestion(raw: string): string {
  const line = raw.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return line.replace(/^["'«“`\s]+|["'»”`\s]+$/g, '').replace(/\.$/, '').trim();
}
