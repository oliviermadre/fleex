import type { Command } from 'commander';
import { c, die } from '../../../core/colors.ts';
import { apiPost } from '../../../core/api.ts';
import { fx, parseDir, parseInteger, parseObject, type MachineDetail } from '../_shared.ts';

/** Every kind the floor holds (`MachineSpec` in the web's `factory/types.ts`): a kind missing here cannot be added or listed. */
export const MACHINE_KINDS = ['belt', 'arm', 'station', 'zone', 'exit', 'label', 'bridge', 'teleporter', 'area', 'desk', 'intake', 'scheduler', 'webhook', 'github'] as const;
export const STATION_EXECS = ['agent', 'skill', 'panel', 'script', 'human_gate', 'native', 'dispatch', 'split'] as const;

/** The settings most machines are built with, as flags; anything else a machine has goes through `--spec`. */
export interface SpecOptions {
  x?: string; y?: string; w?: string; h?: string; name?: string; dir?: string;
  exec?: string; ref?: string; prompt?: string; outcomes?: string; cap?: string; model?: string; mode?: string;
  spec?: string;
}

/** The flags `machine add` and `machine edit` share. */
export function specFlags(cmd: Command): void {
  cmd.option('--name <text>', 'Its name on the floor (how it is found afterwards)');
  cmd.option('--dir <direction>', 'A belt or an arm: the way it faces — east, south, west, north');
  cmd.option('--w <n>', 'Width in tiles (a zone, an exit, an area; a station takes 5, or 7)');
  cmd.option('--h <n>', 'Height in tiles (a station takes 5, or 3)');
  cmd.option('--exec <kind>', `A station: what runs in it — ${STATION_EXECS.join(', ')}`);
  cmd.option('--ref <name>', 'An agent, skill or panel station: the persona, the skill command or the panel it runs');
  cmd.option('--prompt <text>', 'A station or a scheduler: its instructions (for each ticket, or for each run)');
  cmd.option('--outcomes <list>', 'A station: its ways out, comma-separated, the way forward first (ok,rework)');
  cmd.option('--cap <n>', 'A station: how many tickets it works on at once (1 to 50)');
  cmd.option('--model <id>', 'An agent or skill station, or a scheduler: the model to run on instead of the persona\'s own');
  cmd.option('--mode <mode>', 'An agent station: talk, plan or edit');
  cmd.option('--spec <json>', 'Any other setting, as a JSON object merged over the flags; on edit a null takes a setting off (see Notes)');
}

/** The part of a spec the flags name. `--spec` comes last, so it has the final word. */
export function specFromFlags(opts: SpecOptions): Record<string, unknown> {
  if (opts.exec !== undefined && !STATION_EXECS.includes(opts.exec as typeof STATION_EXECS[number])) die(`Invalid --exec: ${opts.exec} (valid: ${STATION_EXECS.join(', ')})`);
  if (opts.mode !== undefined && !['talk', 'plan', 'edit'].includes(opts.mode)) die(`Invalid --mode: ${opts.mode} (valid: talk, plan, edit)`);
  return {
    ...(opts.x !== undefined ? { x: parseInteger(opts.x, '--x') } : {}),
    ...(opts.y !== undefined ? { y: parseInteger(opts.y, '--y') } : {}),
    ...(opts.w !== undefined ? { w: parseInteger(opts.w, '--w') } : {}),
    ...(opts.h !== undefined ? { h: parseInteger(opts.h, '--h') } : {}),
    ...(opts.name !== undefined ? { name: opts.name } : {}),
    ...(opts.dir !== undefined ? { dir: parseDir(opts.dir) } : {}),
    ...(opts.exec !== undefined ? { exec: opts.exec } : {}),
    ...(opts.ref !== undefined ? { ref: opts.ref } : {}),
    ...(opts.prompt !== undefined ? { prompt: opts.prompt } : {}),
    ...(opts.outcomes !== undefined ? { outcomes: opts.outcomes.split(',').map((o) => o.trim()).filter(Boolean) } : {}),
    ...(opts.cap !== undefined ? { cap: parseInteger(opts.cap, '--cap') } : {}),
    ...(opts.model !== undefined ? { model: opts.model } : {}),
    ...(opts.mode !== undefined ? { mode: opts.mode } : {}),
    ...(opts.spec !== undefined ? parseObject(opts.spec, '--spec') : {}),
  };
}

/** What `--spec` takes, kind by kind: the layout's own fields, so the help is the reference. */
export const SPEC_NOTES = `  --spec takes the machine's settings as the layout holds them. Beyond the flags:
    belt        "fast": true · "set": [{"field":"priority","op":"set","value":"high"}] (a Set gantry)
                · "toll": {"when":[<condition>],"out":1} (rejects what any condition holds for;
                  "mode":"pass" lets through what all of them hold for, and rejects the rest)
    arm         "when": [<condition>] (takes a ticket when all hold) · "fast": true · "color": "#rrggbb"
                condition: {"field":"outcome|type|priority|complexity|board|favorite|tag|tagkey",
                            "op":"is|is_not|gte|lte|gt|lt|between","values":["ok"]}
                links:     {"field":"repo","op":"any_of|all_of|exactly|none_of","values":["org/name"|"*"]}
                           · repo "count_is|count_gte|count_lte" ["2"] · prcount "is|gte|lte|between" ["1","3"]
                           · {"field":"pr","op":"some|every|no","values":["open","ci_failing"]} (all on one PR;
                             open draft ready merged closed ci_passing ci_failing ci_running ci_none
                             merge_clean merge_conflicting merge_behind merge_blocked)
                           · issue|slack "is|is_not" (linked or not). Not in dispatch rules.
                time:      {"field":"waited","op":"gte","values":["45m"]} (how long it has stood there: 30s, 45m, 2h, 1d;
                             not on a toll nor in dispatch rules)
                           · {"field":"clock","op":"is|is_not","values":["mon,tue,wed,thu,fri","09:00","18:00","Europe/Paris"]}
                             (days or "*", from, to, time zone; a window that crosses midnight belongs to the day it opens)
    station     "off": true · "sets": "doing" (exec native) · "script": {"lines":[{"target":"workspace","value":"make test"}]}
                · exec dispatch: "rules": [{"when":[<condition>],"to":"direct"}] (first that holds names the lane;
                  its outcomes are the lanes) · "fallback": "triage" (where what no rule takes goes)
                · exec split (with --ref <persona>): "split": {"max": 8, "epic": "auto|always|never", "resplit": true}
                  (the persona proposes, the Factory creates: the ticket is cancelled, an epic and its tickets take its
                  place, each tagged from:<n>; outcomes are promoted, split, pass)
    zone        "status": "todo" (set on entry, "" for none) · "release": "manual|auto|batch" · "needsYou": true
                · "timezone": "Europe/Paris" (IANA; reads the hours and the slots) · "hours": 7 strings, Monday to Sunday, of
                  24 "1"/"0" (open/red; absent = always open; in red nothing leaves by itself and a slot in red is skipped;
                  a human gesture overrides it)
                · release batch: "batch": {"size": 5, "slots": [{"kind":"at","time":"18:00","days":["mon","fri"]} |
                  {"kind":"every","hours":2} | {"kind":"cron","cron":"0 * * * *"}]} (a lot forms from "size" tickets,
                  taking everything waiting, or at a slot; its tickets are fixed then and only they are let out)
                · "onRelease": {"persona":"…","prompt":"…","model":"…"} (an agent run before tickets leave: once per lot in
                  batch, once per ticket in manual and auto; failed after 3 tries, a ticket is set aside with Retry / Let it out,
                  a lot stays shut until a human retries it or lets it out)
    exit        "status": "cancelled" (done unless said)
    intake      "source": "slack|gmail|github|manual" · "quietSec": 120 · "query": "from:@acme.com" · "everySec": 300
                · "rules": [{"field":"channel","op":"contains|is|is_not","value":"#ops","keep":true}]
    scheduler   "persona": "visionary" · "prompt"/"model" (or the flags) · "repos": ["org/name"]
                · "schedule": {"mode":"daily","time":"04:00"} | {"mode":"cron","cron":"0 6 * * 1"} · "timezone": "Europe/Paris"
                · "defaults": {"boardId":"…","type":"build","priority":"low"} · "on": true (placed off; runs once persona,
                  prompt, board, schedule and time zone are set; on edit "on": null or false turns it off — not \`machine power\`)
                · "slug" (from its first name; kept through a rename)
    desk        "defaults": {"boardId":"…","type":"fix","priority":"high"}
    webhook     "identifier": "ticket-projet-a" (its address, /hooks/factory/<identifier>; from its name when left out)
                · "defaults": {"boardId":"…","type":"fix","priority":"high"} · "off": true (paused). Its key is made in the page.
    github      "project": {"ownerType":"org","owner":"ODYS-TRAVEL","number":3,"title":"SaaS"} · "filter": "track:\"Support / TMA\" -priority:P4"
                · "defaults": {"boardId":"…"} · "everySec": 60|300|900|1800|3600 · "off": true. Started from the page (Save and start).
    teleporter  "role": "departure|arrival" · "to": "<arrival id>" · "color": "#rrggbb"
                · "toFloor": "<floor id>" when the arrival stands on another floor (\`fleex factory floor list\`)
    label       "text": "Rework line" · area  "color": "#rrggbb", "label": "tl|tr|bl|br|above|below"
`;

const SCHEDULE_HINT = 'Invalid schedule: use {"mode":"daily","time":"HH:MM"} or {"mode":"cron","cron":"<5 fields>"}';

/**
 * Refuses a scheduler's `schedule` the floor would drop without a word (it keeps only a known shape). Null or absent
 * passes: null takes the schedule off on edit, and a scheduler may be placed without one.
 */
export function checkScheduleShape(schedule: unknown): void {
  if (schedule === undefined || schedule === null) return;
  const s = schedule as { mode?: unknown; time?: unknown; cron?: unknown };
  if (typeof s !== 'object' || Array.isArray(s)) die(SCHEDULE_HINT);
  if (s.mode === 'daily' && typeof s.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time.trim())) return;
  if (s.mode === 'cron' && typeof s.cron === 'string' && s.cron.trim()) return;
  die(SCHEDULE_HINT);
}

/**
 * Asks the floor whether a scheduler's schedule can run in its time zone (a cron it can read, a zone it knows), once
 * both are set; a schedule without a time zone is not an error, the scheduler is only not set up yet.
 */
export async function checkScheduleRuns(spec: Record<string, unknown>): Promise<void> {
  const { schedule, timezone } = spec;
  if (schedule === undefined || schedule === null || timezone === undefined || timezone === null) return;
  const { error } = await apiPost<{ error: string | null }>(fx('/schedulers/preview'), { schedule, timezone });
  if (error) die(`Invalid schedule: ${error}`);
}

/** A machine and what stands on it, as `show`, `add` and `edit` end with. */
export function printMachine(m: MachineDetail): void {
  const w = (label: string, value: string) => process.stdout.write(`  ${c.dim(label.padEnd(9))} ${value}\n`);
  process.stdout.write(`${c.bold(m.name)} ${c.dim(m.exec ? `${m.kind} · ${m.exec}` : m.kind)}\n`);
  w('id', m.id);
  w('at', `${m.x},${m.y}  ${m.w}×${m.h}${m.dir ? `  facing ${m.dir}` : ''}`);
  if (m.gap) w('setup', c.yellow(`not set up (${m.gap}): it starts nothing until it is`));
  else if (m.off) w('power', c.red('off: it takes tickets in and starts nothing'));
  if (m.pullError) w('pull', c.red(m.pullError));
  const { id: _id, kind: _kind, x: _x, y: _y, w: _w, h: _h, name: _name, prompt, ...rest } = m.spec;
  if (Object.keys(rest).length) w('settings', JSON.stringify(rest));
  if (typeof prompt === 'string' && prompt) process.stdout.write(`  ${c.dim('prompt')}\n${prompt.split('\n').map((l) => `    ${l}`).join('\n')}\n`);
  w('holds', m.tokens.length ? '' : 'nothing');
  for (const t of m.tokens) process.stdout.write(`    ${(t.kind === 'ticket' && t.displayId != null ? `#${t.displayId}` : t.id.slice(0, 8)).padEnd(9)} ${t.title}  ${c.dim(t.state)}\n`);
}
