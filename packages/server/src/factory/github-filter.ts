/**
 * The filter of a GitHub Intake (RG-2): the syntax of a Projects view's filter bar, as far as Fleex can apply it itself.
 * It is always read and applied here, whatever GitHub can do on its side (S2): a filter Fleex cannot apply whole is
 * refused, with the part it cannot apply, so the station never imports a wrong set of issues.
 *
 * Supported: `field:value`, `field:"value with spaces"`, `field:a,b` (any of them), `-field:value` (none of them),
 * `label:`, `assignee:`, `is:open`, `is:closed` (and `is:issue`, every item an intake reads being one), `no:field`,
 * `has:field`. Terms separated by spaces all have to hold. Names and values compare without case.
 */

/** A field of the Project as the filter sees it: its name, and what kind of value it holds (GitHub's `dataType`). */
export interface ProjectField { name: string; dataType: string }

/** An issue of the Project as the filter reads it. `fields` holds the Project's field values by field name, as text. */
export interface FilterSubject {
  state: 'OPEN' | 'CLOSED';
  labels: string[];
  assignees: string[];
  milestone: string | null;
  repository: string;
  issueType: string | null;
  fields: Record<string, string>;
}

export type FilterTerm = { negate: boolean; key: string; values: string[]; start: number; end: number };
export type FilterCheck = { ok: true; terms: FilterTerm[] } | { ok: false; message: string; part: string; start: number; end: number };

/** GitHub's own qualifiers that are not fields: Fleex knows them, and cannot apply them. */
const GITHUB_QUALIFIERS = new Set(['updated', 'created', 'closed', 'reason', 'parent-issue', 'sub-issue', 'sub-issues-progress', 'reviewers', 'review', 'linked', 'last-updated', 'involves', 'author', 'mentions', 'draft', 'repo', 'org', 'user', 'in', 'sort', 'state', 'archived']);
/** The fields every Project has whatever it calls them, and how the filter reads them. */
const BUILT_IN: Record<string, (s: FilterSubject) => string[]> = {
  label: (s) => s.labels,
  labels: (s) => s.labels,
  assignee: (s) => s.assignees,
  assignees: (s) => s.assignees,
  milestone: (s) => (s.milestone ? [s.milestone] : []),
  repository: (s) => [s.repository],
};
/** The data types of fields Fleex can compare: the others (title, linked pull requests, reviewers…) are refused. */
const COMPARABLE = new Set(['SINGLE_SELECT', 'TEXT', 'NUMBER', 'DATE', 'ITERATION', 'MILESTONE', 'REPOSITORY', 'LABELS', 'ASSIGNEES', 'ISSUE_TYPE']);

/** A field's name as a filter writes it: lower case, spaces as dashes. */
export const filterName = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, '-');

const unsupported = (part: string, start: number) => ({
  ok: false as const, part, start, end: start + part.length,
  message: `Fleex can't apply ${part}. It reads field filters (field:value, -field:value), label:, assignee:, is:open / is:closed. Remove the highlighted part to save.`,
});

/** Split on spaces outside quotes, with where each piece starts. */
function pieces(filter: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let i = 0;
  while (i < filter.length) {
    while (i < filter.length && /\s/.test(filter[i]!)) i++;
    if (i >= filter.length) break;
    const start = i;
    let quoted = false;
    while (i < filter.length && (quoted || !/\s/.test(filter[i]!))) { if (filter[i] === '"') quoted = !quoted; i++; }
    out.push({ text: filter.slice(start, i), start });
  }
  return out;
}

/** `a,"b c",d` as its values, quotes removed; null when a quote is left open. */
function values(raw: string): string[] | null {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (const ch of raw) {
    if (ch === '"') { quoted = !quoted; continue; }
    if (ch === ',' && !quoted) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (quoted) return null;
  out.push(cur);
  return out.map((v) => v.trim()).filter(Boolean);
}

/**
 * Read a filter against the fields of a Project: the terms it holds, or the first part Fleex cannot apply (with where it
 * is, to highlight it). An empty filter holds no term: every issue of the Project.
 */
export function parseFilter(filter: string, fields: readonly ProjectField[]): FilterCheck {
  const byName = new Map(fields.map((f) => [filterName(f.name), f]));
  const terms: FilterTerm[] = [];
  for (const { text, start } of pieces(filter)) {
    const negate = text.startsWith('-');
    const body = negate ? text.slice(1) : text;
    /* the name may be quoted: "My field":value */
    const m = /^("[^"]+"|[^:"]+):(.*)$/.exec(body);
    if (!m) return unsupported(text, start);
    const key = filterName(m[1]!.replace(/"/g, '')), raw = m[2]!;
    const vals = values(raw);
    if (!vals || !vals.length) return unsupported(text, start);
    if (vals.some((v) => /^[<>]=?/.test(v) || v.includes('..') || v.startsWith('@'))) return unsupported(text, start);
    if (key === 'is') {
      if (negate || !vals.every((v) => ['open', 'closed', 'issue'].includes(v.toLowerCase()))) return unsupported(text, start);
      terms.push({ negate, key, values: vals.map((v) => v.toLowerCase()), start, end: start + text.length });
      continue;
    }
    if (key === 'no' || key === 'has') {
      if (negate) return unsupported(text, start);
      for (const v of vals) {
        const name = filterName(v);
        if (!BUILT_IN[name] && name !== 'type' && !byName.has(name)) return { ok: false, part: text, start, end: start + text.length, message: `No field "${v}" in this project.` };
      }
      terms.push({ negate, key, values: vals.map(filterName), start, end: start + text.length });
      continue;
    }
    const field = byName.get(key);
    if (field && !COMPARABLE.has(field.dataType)) return unsupported(text, start);
    if (!field && !BUILT_IN[key] && key !== 'type') {
      if (GITHUB_QUALIFIERS.has(key)) return unsupported(text, start);
      return { ok: false, part: text, start, end: start + text.length, message: `No field "${m[1]!.replace(/"/g, '')}" in this project.` };
    }
    terms.push({ negate, key, values: vals, start, end: start + text.length });
  }
  return { ok: true, terms };
}

/** What an issue holds for a name the filter uses: a field of the Project first, then what every issue has. */
function valuesOf(s: FilterSubject, key: string, fields: readonly ProjectField[]): string[] {
  const field = fields.find((f) => filterName(f.name) === key);
  if (field && !['LABELS', 'ASSIGNEES', 'MILESTONE', 'REPOSITORY'].includes(field.dataType)) {
    const v = Object.entries(s.fields).find(([k]) => filterName(k) === key)?.[1];
    return v !== undefined && v !== '' ? [v] : [];
  }
  if (BUILT_IN[key]) return BUILT_IN[key]!(s);
  if (field?.dataType === 'LABELS') return s.labels;
  if (field?.dataType === 'ASSIGNEES') return s.assignees;
  if (field?.dataType === 'MILESTONE') return s.milestone ? [s.milestone] : [];
  if (field?.dataType === 'REPOSITORY') return [s.repository];
  /* `type` without a field of that name: the issue's own type */
  if (key === 'type') return s.issueType ? [s.issueType] : [];
  return [];
}

const same = (a: string, b: string): boolean => {
  const x = a.trim().toLowerCase(), y = b.trim().toLowerCase();
  if (x === y) return true;
  /* a repository is written `name` or `owner/name`; a number 5 or 5.0 */
  if (x.endsWith(`/${y}`)) return true;
  const nx = Number(x), ny = Number(y);
  return x !== '' && y !== '' && Number.isFinite(nx) && Number.isFinite(ny) && nx === ny;
};

/** Whether an issue satisfies every term. */
export function matches(s: FilterSubject, terms: readonly FilterTerm[], fields: readonly ProjectField[]): boolean {
  for (const t of terms) {
    if (t.key === 'is') {
      const states = t.values.filter((v) => v !== 'issue');
      if (states.length && !states.includes(s.state.toLowerCase())) return false;
      continue;
    }
    if (t.key === 'no' || t.key === 'has') {
      for (const name of t.values) {
        const filled = valuesOf(s, name, fields).length > 0;
        if (filled !== (t.key === 'has')) return false;
      }
      continue;
    }
    const have = valuesOf(s, t.key, fields);
    const any = t.values.some((v) => have.some((h) => same(h, v)));
    if (t.negate ? any : !any) return false;
  }
  return true;
}
