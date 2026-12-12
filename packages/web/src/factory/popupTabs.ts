import { familyOf, isConsole, TABS, type TabId } from './stationConsole';
import type { MachineSpec } from './types';

/** A tab of a machine's popup, as the popup shows it and as the console's card offers it. */
export interface PopupTab { id: string; label: string; icon: string }

export const CONSOLE_TAB: Record<TabId, { label: string; icon: string }> = {
  inside: { label: 'Inside', icon: 'stack' }, setup: { label: 'Setup', icon: 'build' }, routing: { label: 'Routing', icon: 'arm' }, activity: { label: 'Activity', icon: 'gauge' },
};
export type SchedTab = 'setup' | 'schedule' | 'ticket' | 'history';
export const SCHED_TABS: SchedTab[] = ['setup', 'schedule', 'ticket', 'history'];
export const SCHED_TAB: Record<SchedTab, { label: string; icon: string }> = {
  setup: { label: 'Setup', icon: 'build' }, schedule: { label: 'Schedule', icon: 'clock' }, ticket: { label: 'Ticket', icon: 'newticket' }, history: { label: 'History', icon: 'gauge' },
};

/**
 * The tabs of the popup a machine opens, in the order the popup shows them; none for a machine whose popup has no tab
 * (its settings only). The console's card offers one key a tab, so one lands where one means to.
 */
export function popupTabs(m: MachineSpec): PopupTab[] {
  if (isConsole(m)) return TABS[familyOf(m)].map((id) => ({ id, ...CONSOLE_TAB[id] }));
  if (m.kind === 'scheduler') return SCHED_TABS.map((id) => ({ id, ...SCHED_TAB[id] }));
  if (m.kind === 'github') return [{ id: 'setup', label: 'Setup', icon: 'build' }, { id: 'activity', label: 'Pulls', icon: 'gauge' }];
  if (m.kind === 'webhook') return [{ id: 'setup', label: 'Setup', icon: 'build' }, { id: 'activity', label: 'Calls', icon: 'gauge' }];
  return [];
}
