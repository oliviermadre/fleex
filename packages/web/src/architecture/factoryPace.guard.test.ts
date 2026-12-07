import { describe, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Where a ticket is on a belt and how long an arm swings are the engine's: the server moves them, and every skin only
 * carries a motion on between two snapshots by the paces the server sends (`FloorPace`, read through `factory/pace.ts`).
 * A skin that held a pace of its own would show tickets where the engine has none, or an arm still swinging when the
 * ticket has already changed hands, and two skins would disagree. This test stops that from creeping back in.
 */

const FACTORY = path.resolve(__dirname, '../factory');
/* pace.ts is where paces are read; the store only copies a patch's fields onto the snapshot it patches, as they came */
const ALLOWED = new Set(['pace.ts', 'factoryStore.ts']);

/* what reading or writing a pace outside pace.ts looks like */
const RULES: { re: RegExp; why: string }[] = [
  { re: /\b(armSwing|beltSpeed|fastBelt)\s*(\|\||\?\?)\s*\d/, why: 'a pace with a fallback of its own: read it from `paceOf(snapshot)` / `ViewState.pace`' },
  { re: /(?<!\bpace)(?<!\bPACE)\.(armSwing|beltSpeed|fastBelt)\b(?!\s*:)/, why: 'a pace read on its own from a snapshot or a state: read `ViewState.pace` (or `paceOf(snapshot)`)' },
  { re: /\bfast\s*\?\s*\d/, why: 'a fast arm or belt sped up by a number of its own: use `armSwingOf` / `beltSpeedOf` from `pace.ts`' },
  { re: /\b(BELT_SPEED|ARM_SWING|FAST_ARM|FAST_BELT|TOLL_SWING|STATION_REST_MS|TELEPORT_REST_MS)\b/, why: 'an engine pace copied into the page: it comes from the server, in `FloorPace`' },
];

function sources(dir: string): { rel: string; text: string }[] {
  const out: { rel: string; text: string }[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(full));
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push({ rel: path.relative(FACTORY, full).split(path.sep).join('/'), text: fs.readFileSync(full, 'utf8') });
  }
  return out;
}

describe('the engine owns the paces of the floor', () => {
  it('no file of the factory page but pace.ts names a pace of the engine', () => {
    const bad: string[] = [];
    for (const f of sources(FACTORY)) {
      if (ALLOWED.has(f.rel)) continue;
      f.text.split('\n').forEach((line, i) => {
        if (/^\s*(\*|\/\/|\/\*)/.test(line)) return;
        for (const r of RULES) if (r.re.test(line)) bad.push(`factory/${f.rel}:${i + 1}: ${r.why}\n    ${line.trim().slice(0, 160)}`);
      });
    }
    if (bad.length) throw new Error('\n' + bad.join('\n\n'));
  });
});
