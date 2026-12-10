import type { Weekday, ZoneSlot } from './types.js';

const CRON_DAY: Record<Weekday, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** A slot as a cron expression (weekdays as cron reads them, Sunday being 0). */
export function slotCron(slot: ZoneSlot): string {
  if (slot.kind === 'cron') return slot.cron;
  if (slot.kind === 'every') return `0 */${slot.hours} * * *`;
  const [h, m] = slot.time.split(':').map(Number);
  const dows = slot.days?.length ? slot.days.map((d) => CRON_DAY[d]).sort((a, b) => a - b).join(',') : '*';
  return `${m} ${h} * * ${dows}`;
}
