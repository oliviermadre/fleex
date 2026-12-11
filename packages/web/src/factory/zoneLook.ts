/**
 * What a zone (not the Inbound) shows on the floor, and where, by its size and its rules (the canvas "Piste A, par
 * taille", 40 px to the tile). Always its name, its count and how it lets tickets out; then, as room allows: its
 * agent and needs you, a second line (the status it sets, the rule of its lot), its week, its next departure. The
 * stock fills what is left. Plain maths, painted by the skin.
 */
import type { Weekday, ZoneBatch, ZoneHoursView, ZoneLotView, ZoneSlot, ZoneSpec } from './types';

export interface ZoneLook {
  /** Its agent and needs you marks, beside how it lets tickets out (pale when not set). */
  marks: { agent: boolean; needs: boolean };
  /** The second line: the status it sets in a chip and the rule of its lot (`full`), or a dot and the status (`compact`). */
  line2: 'full' | 'compact' | null;
  /** Too low for a second line: the status it sets is a dot before its name. */
  statusDot: boolean;
  /** The rule of its lot, at the right of the second line: whole, or short (`≥10 +2 SLOTS`). */
  rule: 'full' | 'short' | null;
  /** Its opening hours: seven bars (whole, or compact to leave room for the next departure), or a dot by its count. */
  week: 'grid' | 'gridCompact' | 'dot' | null;
  /** Where its week is whole: whether it is open, and when that changes, written over it. */
  weekCaption: boolean;
  /** Where its week is compact: whether it is open, in a word over it, unless it is a lot on slots (its departure comes first). */
  weekWord: boolean;
  /** A lot on slots: when it next leaves, between the count and the week. */
  departure: boolean;
  /** The middle of the first row of its stock, in tiles from the zone's top. */
  stockTop: number;
}

type Rules = Pick<ZoneSpec, 'release' | 'status' | 'needsYou' | 'onRelease' | 'batch' | 'hours'>;

export function zoneLook(w: number, h: number, z: Rules): ZoneLook {
  const marks = w >= 4, line2 = h >= 3 ? (w >= 5 ? 'full' : 'compact') : null;
  const batch = z.release === 'batch' ? z.batch : undefined, slots = batch?.slots?.length ?? 0, sized = !!batch?.size;
  /* a batch zone always says how its lots form: a threshold, slots, or by hand when it has neither */
  const rule = line2 && z.release === 'batch' ? (w >= 5 ? 'full' : 'short') : null;
  const departure = slots > 0 && h >= 3 && w >= 5;
  const grid = !!z.hours?.length && z.release !== 'manual';
  const week = !grid ? null : w >= 4 && h >= 3 ? (w >= 6 || (w >= 5 && !departure) ? 'grid' : 'gridCompact') : 'dot';
  return {
    marks: { agent: marks, needs: marks }, line2, statusDot: !line2 && !!z.status, rule, week, weekCaption: week === 'grid', weekWord: week === 'gridCompact' && !slots, departure,
    stockTop: !line2 ? 0.95 : rule === 'full' && slots > 0 ? 1.6 : 1.45,
  };
}

const DAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
/** Days in a few characters: three or more in a row as a run (`MON–THU`), else listed. */
function daysText(days: readonly Weekday[]): string {
  const idx = DAYS.filter((d) => days.includes(d)).map((d) => DAYS.indexOf(d));
  const run = idx.length > 2 && idx.every((v, i) => i === 0 || v === idx[i - 1]! + 1);
  return run ? `${DAYS[idx[0]!]!.toUpperCase()}–${DAYS[idx[idx.length - 1]!]!.toUpperCase()}` : idx.map((i) => DAYS[i]!.toUpperCase()).join(', ');
}

/** A slot in words: `18:00 MON–THU`, one day before its time (`WED 15:00`), `EVERY 2 H`, `CRON …`. */
export function slotText(s: ZoneSlot): string {
  if (s.kind === 'every') return `EVERY ${s.hours} H`;
  if (s.kind === 'cron') return `CRON ${s.cron}`;
  const days = s.days?.length && s.days.length < 7 ? s.days : null;
  if (!days) return s.time;
  return days.length === 1 ? `${days[0]!.toUpperCase()} ${s.time}` : `${s.time} ${daysText(days)}`;
}

/** The rule of a lot: its head, in amber, and its slots on a line under it (none when short). */
export function ruleText(batch: ZoneBatch, short: boolean): { head: string; slots: string | null } {
  const n = batch.slots?.length ?? 0, size = batch.size, plural = (k: number) => `${k} SLOT${k === 1 ? '' : 'S'}`;
  if (!size && !n) return { head: short ? 'BY HAND' : 'LOT BY HAND', slots: null };
  if (short) return { head: size ? `≥${size}${n ? ` +${plural(n)}` : ''}` : plural(n), slots: null };
  const slots = n ? batch.slots!.map(slotText).join(' · ') : null;
  return { head: size ? `LOT ≥ ${size}` : 'LOT ON SLOTS', slots: slots && size ? `OR ${slots}` : slots };
}

const formats = new Map<string, Intl.DateTimeFormat>();
function formatIn(tz: string): Intl.DateTimeFormat {
  let f = formats.get(tz);
  if (!f) {
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch { f = formatIn('UTC'); }
    formats.set(tz, f);
  }
  return f;
}

/**
 * A moment on a zone's clock (its `timezone`, UTC when unset or unreadable): its day, Monday 0, the hour with its
 * minutes as a fraction (where the cursor of its week stands), and as written (`THU 17:30`, `17:30`).
 */
export function zoneClock(ms: number, tz: string | undefined): { day: number; hour: number; text: string; hm: string } {
  const parts = formatIn(tz || 'UTC').formatToParts(new Date(ms)), get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = Math.max(0, DAYS.indexOf(get('weekday').toLowerCase().slice(0, 3) as Weekday)), hh = Number(get('hour')) % 24, mm = Number(get('minute'));
  const hm = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return { day, hour: hh + mm / 60, text: `${DAYS[day]!.toUpperCase()} ${hm}`, hm };
}

/** Whether its week has it open at a cell (an hour of a day). */
export const openAt = (hours: readonly string[] | undefined, day: number, hour: number): boolean => hours?.[day]?.[Math.floor(hour)] === '1';

/** The canvas's pixels, in tiles. */
export const PX = 1 / 40;
/** The week as seven bars: whole, or compact to leave room for the next departure (the canvas's pixels). */
const GRID = { grid: { w: 84, row: 2.6, gap: 1.2 }, gridCompact: { w: 56, row: 2, gap: 1 } } as const;

export interface ZoneBand {
  /** The count: its size, and the line it stands on, in tiles from the zone's top. */
  count: number; base: number;
  /** The week's grid, its left and top in tiles from the zone's left and top, a bar's height and the room between two. */
  grid: { x: number; y: number; w: number; row: number; gap: number } | null;
  /** Where the bottom band starts, in tiles from the zone's top: the stock stops above it. */
  top: number;
}

/**
 * The bottom of a zone: its count on the left (larger as the zone is taller), its week on the right, and, over the
 * week, its state written (whole, or a word where the next departure does not take its place).
 */
export function zoneBand(w: number, h: number, look: ZoneLook): ZoneBand {
  const count = (h >= 4 ? 36 : h === 3 ? 28 : 22) * PX, base = h - 9 * PX;
  let top = base - count * 0.78, grid: ZoneBand['grid'] = null;
  if (look.week === 'grid' || look.week === 'gridCompact') {
    const g = GRID[look.week], gh = 7 * (g.row + g.gap);
    grid = { x: w - (10 + g.w) * PX, y: h - (6 + gh) * PX, w: g.w * PX, row: g.row * PX, gap: g.gap * PX };
    top = Math.min(top, grid.y - (look.weekCaption || look.weekWord ? 12 : 2) * PX);
  }
  return { count, base, grid, top };
}

/**
 * Whether a zone's words (its second line, the rule of its lot, its departure, the state over its week) are written
 * at a zoom (`z`, pixels a tile): all of them or none, from where the smallest of them, 8 of the canvas's pixels,
 * stands 5 pixels high on the screen. Under it, what still reads stays: its marks, its status dot, its count, its week.
 */
export const zoneWords = (z: number): boolean => 8 * PX * z >= 5;

/**
 * Whether a zone with opening hours is open now, and its state in words (`OPEN · CLOSES 19:00`, `CLOSED · OPENS MON
 * 09:00`, a word alone when it never changes): the time alone when it changes today on its clock. The snapshot says
 * it while its next change is ahead; once that has passed and no snapshot has come since, its week says it, from the
 * hour now, so that its state agrees with the cursor.
 */
export function zoneHours(m: Pick<ZoneSpec, 'hours' | 'timezone'>, view: ZoneHoursView | undefined, now: number): { open: boolean; caption: string } {
  const clock = zoneClock(now, m.timezone), change = view?.nextChange ? Date.parse(view.nextChange) : NaN;
  const said = (open: boolean, rest: string | null) => ({ open, caption: rest ? `${open ? 'OPEN · CLOSES' : 'CLOSED · OPENS'} ${rest}` : open ? 'OPEN' : 'CLOSED' });
  if (view && (view.nextChange === null || change > now)) {
    if (Number.isNaN(change)) return said(view.open, null);
    const then = zoneClock(change, m.timezone);
    return said(view.open, change - now < 86_400_000 && then.day === clock.day ? then.hm : then.text);
  }
  /* its week, from the hour now: the next hour that is not as this one */
  const open = openAt(m.hours, clock.day, clock.hour), from = Math.floor(clock.hour);
  for (let k = 1; k <= 7 * 24; k++) {
    const day = (clock.day + Math.floor((from + k) / 24)) % 7, hour = (from + k) % 24;
    if (openAt(m.hours, day, hour) !== open) {
      const hm = `${String(hour).padStart(2, '0')}:00`;
      return said(open, from + k < 24 ? hm : `${DAYS[day]!.toUpperCase()} ${hm}`);
    }
  }
  return said(open, null);
}

/** How long a lot that has just left, and a slot skipped while closed, are said in place of the next departure (ms). */
export const LEFT_MS = 8000, SKIPPED_MS = 60_000;
/** What a lot on slots says of its departure: the next one; for a moment, the lot that has just left, or a slot skipped while closed. */
export function departureText(lv: ZoneLotView | undefined, tz: string | undefined, now: number): { cap: string; value: string; tone: 'next' | 'left' | 'skipped' } {
  const when = (ms: number) => zoneClock(ms, tz).text;
  const left = lv?.last ? Date.parse(lv.last.at) : NaN, skipped = lv?.skippedAt ? Date.parse(lv.skippedAt) : NaN;
  /* a slot skipped is said only when newer than the last lot: after a catch-up at opening, it is the red slot before it */
  if (now - skipped >= 0 && now - skipped < SKIPPED_MS && !(skipped <= left)) return { cap: 'SKIPPED · CLOSED', value: when(skipped), tone: 'skipped' };
  if (lv?.last && now - left >= 0 && now - left < LEFT_MS) return { cap: `LEFT · ${lv.last.tickets} TICKET${lv.last.tickets === 1 ? '' : 'S'}`, value: when(left), tone: 'left' };
  const next = lv?.nextAt ? Date.parse(lv.nextAt) : NaN;
  return { cap: 'NEXT DEPARTURE', value: Number.isNaN(next) ? '—' : when(next), tone: 'next' };
}
