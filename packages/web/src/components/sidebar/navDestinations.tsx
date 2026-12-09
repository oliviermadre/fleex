import { useEffect } from 'react';
import { useUIStore } from '../../stores/uiStore';
import { useAgentEventStore } from '../../stores/agentEventStore';
import { useRoutineStore } from '../../stores/routineStore';
import { useFactoryStore } from '../../factory/factoryStore';
import { FactoryIcon } from '../../factory/FactoryIcon';
import { RoutineIcon } from '../../lib/primitives';
import { TasksIcon, RepositoriesIcon, FocusIcon } from './icons';
import { useFocusCount } from '../../stores/focusStore';

/** A place of the app the navigation leads to: the nav bar draws it, and so does the Factory's main menu. */
export interface NavDestination {
  id: string;
  label: string;
  /** What the collapsed bar writes under the icon. */
  shortLabel: string;
  path: string;
  icon: React.ReactNode;
  active: boolean;
  badge?: string;
}

/** The destinations, by group: `main` runs down the bar (its groups split by a rule), `meta` sits at its foot. */
export interface NavDestinations {
  main: NavDestination[][];
  meta: NavDestination[];
}

const svg = (children: React.ReactNode, viewBox = '0 0 24 24', strokeWidth = 1.5) => (
  <svg width="20" height="20" viewBox={viewBox} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

/** Every destination of the navigation, with where the user is and the badges that call them. */
export function useNavDestinations(): NavDestinations {
  const activePanel = useUIStore((s) => s.activePanel);
  const liveExecutionCount = useAgentEventStore((s) => Object.keys(s.streamingExecutionIds).length);
  const routinesAwaiting = useRoutineStore((s) => s.routines.filter((r) => r.awaitingAttention).length);
  const focusCount = useFocusCount();
  // The experimental Factory shows only while it is switched on.
  const factoryEnabled = useFactoryStore((st) => st.enabled);
  const loadFactoryStatus = useFactoryStore((st) => st.loadStatus);
  useEffect(() => { void loadFactoryStatus(); }, [loadFactoryStatus]);

  const d = (id: string, panel: string, label: string, shortLabel: string, path: string, icon: React.ReactNode, badge?: string): NavDestination =>
    ({ id, label, shortLabel, path, icon, active: activePanel === panel, ...(badge ? { badge } : {}) });

  return {
    main: [
      [
        // Agenda — every dated thing (tickets, runs, routines, PRs) on a calendar.
        d('agenda', 'agenda', 'Agenda', 'Agenda', '/agenda', svg(<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>)),
        // Assistant (companion-backed LLM chat)
        d('assistant', 'assistant', 'Assistant', 'Assistant', '/assistant', svg(<><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" /></>)),
      ],
      [
        // Focus — Doing/Reviewing tickets waiting on a human. The badge is the job: keep it at zero.
        d('focus', 'focus', 'Focus', 'Focus', '/focus', <FocusIcon size={20} />, focusCount > 0 ? (focusCount > 99 ? '99+' : String(focusCount)) : undefined),
        d('work', 'work', 'Tasks', 'Tasks', '/work', <TasksIcon size={20} />),
        d('tickets', 'tickets', 'Kanban', 'Kanban', '/tickets', (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
            <rect x="1" y="2" width="22" height="20" rx="1.5" stroke="currentColor" fill="none" />
            <line x1="8.5" y1="2" x2="8.5" y2="22" />
            <line x1="15.5" y1="2" x2="15.5" y2="22" />
            <line x1="3" y1="4" x2="7" y2="4" stroke="currentColor" strokeWidth="0.5" />
            <rect x="3" y="6" width="4" height="3" rx="0.5" fill="currentColor" stroke="none" />
            <rect x="3" y="10" width="4" height="3" rx="0.5" fill="currentColor" stroke="none" />
            <line x1="10" y1="4" x2="14" y2="4" stroke="currentColor" strokeWidth="0.5" />
            <rect x="10" y="6" width="4" height="3" rx="0.5" fill="currentColor" stroke="none" />
            <line x1="17" y1="4" x2="21" y2="4" stroke="currentColor" strokeWidth="0.5" />
            <rect x="17" y="6" width="4" height="3" rx="0.5" fill="currentColor" stroke="none" />
            <rect x="17" y="10" width="4" height="3" rx="0.5" fill="currentColor" stroke="none" />
            <rect x="17" y="14" width="4" height="3" rx="0.5" fill="currentColor" stroke="none" />
          </svg>
        )),
        d('execution-log', 'execution-log', 'Execution Log', 'Logs', '/execution-log',
          svg(<polygon points="5,3 19,12 5,21" fill={activePanel === 'execution-log' ? 'currentColor' : 'none'} />),
          liveExecutionCount > 0 ? (liveExecutionCount > 9 ? '9+' : String(liveExecutionCount)) : undefined),
        // Routines — the badge counts routines whose active run is blocked on a gate or waiting for an answer:
        // those runs have no ticket, so nothing else in the nav surfaces them.
        d('routines', 'routines', 'Routines', 'Routines', '/routines', <RoutineIcon size={20} strokeWidth={1.5} tinted={false} />, routinesAwaiting > 0 ? String(routinesAwaiting) : undefined),
        ...(factoryEnabled ? [d('factory', 'factory', 'Factory', 'Factory', '/factory', <FactoryIcon size={20} />)] : []),
      ],
      [
        d('scratchpads', 'scratchpads', 'Notes', 'Notes', '/scratchpads', svg(<>
          <path d="M3 2.5A1.5 1.5 0 014.5 1h7A1.5 1.5 0 0113 2.5v11a1.5 1.5 0 01-1.5 1.5h-7A1.5 1.5 0 013 13.5v-11z" />
          <path d="M5.5 5h5M5.5 7.5h5M5.5 10h3" strokeWidth="1" />
        </>, '0 0 16 16')),
        d('documents', 'documents', 'Documents', 'Docs', '/documents', svg(<><rect x="3" y="5" width="14" height="12" rx="1.5" /><path d="M6 2h8" /><path d="M7 9h6M7 12h4" /></>, '0 0 20 20')),
      ],
    ],
    meta: [
      // Agentic catalog (Personas / Skills / Panels / Workflows) — one shape per primitive family.
      d('agents', 'agents', 'Agentic', 'Agentic', '/agents', svg(<>
        <rect x="3" y="3" width="7" height="7" rx="1" /><circle cx="17.5" cy="6.5" r="3.5" />
        <path d="M6.5 14 10 21 3 21 Z" /><path d="M17.5 14 21 17.5 17.5 21 14 17.5 Z" />
      </>)),
      d('analytics', 'analytics', 'Analytics', 'Stats', '/analytics', svg(<><path d="M3 3v18h18" /><path d="M7 16l4-8 4 4 4-6" /></>)),
      d('repositories', 'repositories', 'Repositories', 'Repos', '/repositories', <RepositoriesIcon size={20} />),
      d('settings', 'settings', 'Settings', 'Config', '/settings', svg(<>
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </>)),
    ],
  };
}
