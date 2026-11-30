/**
 * RouterSync — bidirectional sync between URL and Zustand stores.
 *
 * URL → Store: on location change, parse URL and update stores.
 * Store → URL: on store change, compute expected URL and navigate() if different.
 *   Pushes a new history entry when the view changes — panel, selection, or a
 *   detail tab / section — so Back/Forward retain every intermediate state, and
 *   replaces only on pure URL normalisation. See historyActionForNav / navIdentity.
 *
 * Navigation components should call navigate() for user-initiated actions.
 * RouterSync handles programmatic store changes (e.g. the Work view landing on a task).
 */
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { isLeaveGuarded, pauseLeaveGuard, requestLeave, useUIStore, type SettingsTab, type AnalyticsTab, type ActionsRoute, type ActionsScope } from '../stores/uiStore';
import { useWorkStore, type WorkMode } from '../stores/workStore';
import { ticketExcludedBy } from '../components/work/useWorkQueue';
import { useTicketStore } from '../stores/ticketStore';
import { ticketLink, type WorkUrlPanel } from '../notifications/links';
import { useTicketGroupStore, VALID_EPIC_DETAIL_TABS, type EpicDetailTab } from '../stores/ticketGroupStore';
import { useScratchpadStore } from '../stores/scratchpadStore';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { useSkillStore } from '../stores/skillStore';
import { usePanelStore } from '../stores/panelStore';
import { useWorkflowTemplateStore } from '../stores/workflowTemplateStore';
import { useFactoryStore } from '../factory/factoryStore';

type ActivePanel = 'repositories' | 'tickets' | 'claude-config' | 'agents' | 'cluster' | 'settings' | 'scratchpads' | 'analytics' | 'execution-log' | 'documents' | 'assistant' | 'routines' | 'agenda' | 'work' | 'focus' | 'factory';

const VALID_ANALYTICS_TABS: AnalyticsTab[] = ['audit-trail', 'statistics'];

const VALID_SETTINGS_TABS = [
  'general',
  'appearance',
  'actions',
  'agent-tokens',
  'deliverable-types',
  'memory',
  'connectors',
] as const satisfies readonly SettingsTab[];

/**
 * Compile-time guard that this list covers every settings tab.
 *
 * It is a *runtime* allowlist for a union type, so leaving a tab out type-checks
 * perfectly and fails only in the product: the nav navigates to `/settings/<tab>`,
 * an unlisted tab is rejected as unknown, and the panel silently stays where it
 * was — a menu entry that does nothing when clicked, with no error anywhere. That
 * happened to `memory`. Adding a tab to `SettingsTab` without adding it here now
 * breaks the build instead.
 */
type UnroutableSettingsTab = Exclude<SettingsTab, (typeof VALID_SETTINGS_TABS)[number]>;
const _allSettingsTabsAreRoutable: UnroutableSettingsTab extends never ? true : never = true;
void _allSettingsTabsAreRoutable;

// ─── URL → Store state ───────────────────────────────────────────────────────

type PersonaTab = 'config' | 'soul' | 'identity' | 'memory' | 'events';
const VALID_PERSONA_TABS: PersonaTab[] = ['config', 'soul', 'identity', 'memory', 'events'];

/** Center modes that get a URL segment; chat is the bare /work/:ticketId. */
const WORK_URL_MODES = ['code', 'shell', 'workflow'] as const satisfies readonly WorkMode[];

/**
 * One-shot `?panel=` on /work/:ticketId — what to open next to the task (a
 * notification's deliverables, the old ticket-detail tabs). Applied once, then
 * dropped from the URL: panels are layout, kept in workStore.
 */
const WORK_URL_PANELS = ['deliv', 'todo', 'mentions', 'timeline'] as const satisfies readonly WorkUrlPanel[];

/**
 * The Work view's URL state. `ticketId` undefined = bare /work (no preference:
 * the store keeps its remembered selection); `view: 'new'` = /work/new.
 */
interface WorkUrl {
  view: 'task' | 'new';
  ticketId?: string;
  mode: WorkMode;
  /** One-shot panel to open (see WORK_URL_PANELS). */
  panel?: WorkUrlPanel;
}

interface ParsedUrl {
  panel: ActivePanel;
  /** Set only for panel 'work'. */
  work: WorkUrl | null;
  repoKey: string | null;
  /** undefined = "no board preference in URL", null = "all boards", string = specific board */
  boardId: string | null | undefined;
  /** 'board' | 'roadmap' — which sub-view of the tickets panel */
  ticketsView: 'board' | 'roadmap' | null;
  epicId: string | null;
  epicDetailTab: EpicDetailTab | null;
  scratchpadKey: string | null;
  personaId: string | null;
  personaTab: PersonaTab | null;
  skillId: string | null;
  panelId: string | null;
  workflowId: string | null;
  settingsTab: SettingsTab | null;
  /** Settings › Actions sub-route; set only when settingsTab is 'actions'. */
  actionsRoute?: ActionsRoute;
  analyticsTab: AnalyticsTab | null;
  /** One-shot `?ticket=` on /factory: the ticket to bring into view, then dropped from the URL. */
  factoryTicket?: string;
  redirect?: string;
}

export function parseUrl(pathname: string, search: string): ParsedUrl {
  const params = new URLSearchParams(search);

  const base = { work: null as WorkUrl | null, repoKey: null, boardId: undefined as string | null | undefined, ticketsView: null as 'board' | 'roadmap' | null, epicId: null as string | null, epicDetailTab: null as EpicDetailTab | null, scratchpadKey: null, personaId: null, personaTab: null as PersonaTab | null, skillId: null as string | null, panelId: null as string | null, workflowId: null as string | null, settingsTab: null as SettingsTab | null, analyticsTab: null as AnalyticsTab | null };

  // Root: redirect to /tickets (Kanban is the default view)
  if (pathname === '/') {
    return { ...base, panel: 'tickets' as ActivePanel, redirect: '/tickets' };
  }

  // Assistant (companion-backed LLM chat)
  if (pathname === '/assistant') {
    return { ...base, panel: 'assistant' };
  }

  // Focus — the human-attention queue (Doing/Reviewing tickets waiting on you)
  if (pathname === '/focus') {
    return { ...base, panel: 'focus' };
  }

  // Work (single-screen ergonomics — queue · conversation · context):
  //   /work                        — whatever task the view remembers
  //   /work/new                    — the new-task composer
  //   /work/:ticketId              — that task, chat center
  //   /work/:ticketId/:mode        — that task, code / shell / workflow center
  // Layout (panel widths, shell splits, filters) stays in workStore, not the URL.
  if (pathname === '/work') {
    return { ...base, panel: 'work', work: { view: 'task', mode: 'chat' } };
  }
  if (pathname === '/work/new') {
    return { ...base, panel: 'work', work: { view: 'new', mode: 'chat' } };
  }
  const workMatch = pathname.match(/^\/work\/([^/]+)(?:\/([^/]+))?$/);
  if (workMatch) {
    const ticketId = workMatch[1]!;
    const rawMode = workMatch[2];
    const panel = WORK_URL_PANELS.find((p) => p === params.get('panel'));
    const withPanel = panel ? { panel } : {};
    if (rawMode === undefined) {
      return { ...base, panel: 'work', work: { view: 'task', ticketId, mode: 'chat', ...withPanel } };
    }
    const mode = WORK_URL_MODES.find((m) => m === rawMode);
    if (mode) return { ...base, panel: 'work', work: { view: 'task', ticketId, mode, ...withPanel } };
    // Unknown mode segment → the task itself.
    return { ...base, panel: 'work', work: { view: 'task', ticketId, mode: 'chat' }, redirect: `/work/${ticketId}` };
  }

  // Repositories
  const reposMatch = pathname.match(/^\/repositories(?:\/([^/]+)\/([^/]+))?$/);
  if (reposMatch) {
    const repoKey = reposMatch[1] && reposMatch[2] ? `${reposMatch[1]}/${reposMatch[2]}` : null;
    return { ...base, panel: 'repositories', repoKey };
  }

  // Tickets — order matters: more specific patterns first

  // Epic detail: /tickets/board/{boardId}/epic/{epicId}/{tab?}
  const epicDetailMatch = pathname.match(/^\/tickets\/board\/([^/]+)\/epic\/([^/]+)(?:\/([^/]+))?$/);
  if (epicDetailMatch) {
    const rawBoard = epicDetailMatch[1]!;
    const rawTab = epicDetailMatch[3] as EpicDetailTab | undefined;
    const epicDetailTab = rawTab && VALID_EPIC_DETAIL_TABS.includes(rawTab) ? rawTab : null;
    return { ...base, panel: 'tickets', boardId: rawBoard === 'all' ? null : rawBoard, epicId: epicDetailMatch[2]!, epicDetailTab, ticketsView: null };
  }

  // Roadmap: /tickets/board/{boardId}/roadmap
  const roadmapMatch = pathname.match(/^\/tickets\/board\/([^/]+)\/roadmap$/);
  if (roadmapMatch) {
    const rawBoard = roadmapMatch[1]!;
    return { ...base, panel: 'tickets', boardId: rawBoard === 'all' ? null : rawBoard, ticketsView: 'roadmap' };
  }

  // Retired ticket-detail screen: its links open the ticket in the Work view,
  // on the mode / panel its tab now lives in (see ticketLink). Parsed straight
  // into the Work route rather than redirected — on a cold load a redirect
  // returns before the store syncs, and the store's panel would win. The URL→
  // store sync then rewrites the address to the canonical /work/:ticketId.
  const ticketBoardTicketMatch = pathname.match(/^\/tickets\/board\/([^/]+)\/ticket\/([^/]+)(?:\/([^/]+))?$/);
  if (ticketBoardTicketMatch) {
    const target = new URL(ticketLink(ticketBoardTicketMatch[2]!, ticketBoardTicketMatch[3]), 'http://x');
    return parseUrl(target.pathname, target.search);
  }
  const ticketBoardMatch = pathname.match(/^\/tickets\/board\/([^/]+)$/);
  if (ticketBoardMatch) {
    const raw = ticketBoardMatch[1]!;
    return { ...base, panel: 'tickets', boardId: raw === 'all' ? null : raw };
  }
  if (pathname === '/tickets') {
    return { ...base, panel: 'tickets' };
  }

  // Documents
  if (pathname === '/documents') {
    return { ...base, panel: 'documents' };
  }

  // Execution Log
  if (pathname === '/execution-log') {
    return { ...base, panel: 'execution-log' };
  }

  // Routines. Only the panel is routed: which routine is open lives in the
  // routine store, since a deep link would have to resolve a slug to an id
  // before the list has loaded.
  if (pathname === '/routines') {
    return { ...base, panel: 'routines' };
  }

  // Experimental Factory (src/factory). The page itself shows a notice when the feature is off.
  // `?ticket=<id>` asks the floor to go to a ticket and open its peek, once (see factoryStore `focus`).
  if (pathname === '/factory') {
    const ticket = params.get('ticket');
    return { ...base, panel: 'factory', ...(ticket ? { factoryTicket: ticket } : {}) };
  }

  // Agenda. Which period is shown is not in the URL: it reopens on today.
  if (pathname === '/agenda') {
    return { ...base, panel: 'agenda' };
  }

  // Claude Config
  if (pathname === '/claude-config') {
    return { ...base, panel: 'claude-config' };
  }

  // Agents — panel routes
  const panelMatch = pathname.match(/^\/agents\/panel\/([^/]+)$/);
  if (panelMatch) {
    return { ...base, panel: 'agents', panelId: panelMatch[1]! };
  }

  // Agents — skill routes
  const skillMatch = pathname.match(/^\/agents\/skill\/([^/]+)$/);
  if (skillMatch) {
    return { ...base, panel: 'agents', skillId: skillMatch[1]! };
  }

  // Agents — workflow routes
  const workflowMatch = pathname.match(/^\/agents\/workflow\/([^/]+)$/);
  if (workflowMatch) {
    return { ...base, panel: 'agents', workflowId: workflowMatch[1]! };
  }

  // Agents — more specific patterns first
  const agentTabMatch = pathname.match(/^\/agents\/([^/]+)\/([^/]+)$/);
  if (agentTabMatch) {
    const personaId = agentTabMatch[1]!;
    const rawTab = agentTabMatch[2] as PersonaTab;
    const personaTab = VALID_PERSONA_TABS.includes(rawTab) ? rawTab : 'config';
    return { ...base, panel: 'agents', personaId, personaTab };
  }
  const agentMatch = pathname.match(/^\/agents\/([^/]+)$/);
  if (agentMatch) {
    return { ...base, panel: 'agents', personaId: agentMatch[1]!, personaTab: 'config' };
  }
  if (pathname === '/agents') {
    return { ...base, panel: 'agents' };
  }

  // Cluster
  if (pathname === '/cluster') {
    return { ...base, panel: 'cluster' };
  }

  // Scratchpads
  if (pathname === '/scratchpads') {
    return { ...base, panel: 'scratchpads' };
  }
  if (pathname === '/scratchpads/global') {
    return { ...base, panel: 'scratchpads', scratchpadKey: '__global__' };
  }
  const scratchpadsMatch = pathname.match(/^\/scratchpads\/([^/]+)\/([^/]+)$/);
  if (scratchpadsMatch) {
    return { ...base, panel: 'scratchpads', scratchpadKey: `${scratchpadsMatch[1]}/${scratchpadsMatch[2]}` };
  }

  // Analytics
  if (pathname === '/analytics') {
    return { ...base, panel: 'analytics', analyticsTab: 'audit-trail' };
  }
  const analyticsMatch = pathname.match(/^\/analytics\/([^/]+)$/);
  if (analyticsMatch) {
    const rawTab = analyticsMatch[1] as AnalyticsTab;
    if (VALID_ANALYTICS_TABS.includes(rawTab)) {
      return { ...base, panel: 'analytics', analyticsTab: rawTab };
    }
    return { ...base, panel: 'analytics', analyticsTab: 'audit-trail', redirect: '/analytics' };
  }

  // Settings
  if (pathname === '/settings') {
    return { ...base, panel: 'settings' };
  }
  // Settings › Actions: /settings/actions[/:scope[/:id]]
  const actionsMatch = pathname.match(/^\/settings\/actions(?:\/(pinned|ticket)(?:\/([^/]+))?)?\/?$/);
  if (actionsMatch) {
    // No redirect here: on a cold load a redirect returns before the store syncs and
    // the store's default panel wins. Parsing straight into the route lets the
    // store→URL normalisation rewrite the URL instead (same view → replace).
    if (!actionsMatch[1]) return { ...base, panel: 'settings', settingsTab: 'actions', actionsRoute: { scope: 'pinned', id: null } };
    const scope = actionsMatch[1] as ActionsScope;
    const id = actionsMatch[2] ? decodeURIComponent(actionsMatch[2]) : null;
    return { ...base, panel: 'settings', settingsTab: 'actions', actionsRoute: { scope, id } };
  }
  // The two tabs Actions replaced — kept so old deep links and bookmarks still land.
  if (pathname === '/settings/pinned-icons') {
    return { ...base, panel: 'settings', settingsTab: 'actions', actionsRoute: { scope: 'pinned', id: null } };
  }
  if (pathname === '/settings/workspace-actions') {
    return { ...base, panel: 'settings', settingsTab: 'actions', actionsRoute: { scope: 'ticket', id: null } };
  }
  const settingsMatch = pathname.match(/^\/settings\/([^/]+)$/);
  if (settingsMatch) {
    if ((settingsMatch[1] as string) === 'repositories') {
      // Legacy Settings → Repositories screen: config now lives in the Repos view.
      return { ...base, panel: 'repositories' };
    }
    const rawTab = settingsMatch[1] as SettingsTab;
    if (VALID_SETTINGS_TABS.includes(rawTab)) {
      return { ...base, panel: 'settings', settingsTab: rawTab };
    }
    return { ...base, panel: 'settings', redirect: '/settings' };
  }

  // Unknown route → redirect to /tickets (Kanban is the default view). This is
  // also where the retired /sessions*, /list-focus and /dashboard views land.
  return { ...base, panel: 'tickets', redirect: '/tickets' };
}

// ─── Store state → URL ───────────────────────────────────────────────────────

/** Everything storeToUrl reads; only the fields of the active panel matter. */
export interface UrlState {
  activePanel: ActivePanel;
  selectedRepoKey?: string | null;
  selectedBoardId?: string | null;
  selectedScratchpadKey?: string | null;
  selectedPersonaId?: string | null;
  selectedSkillId?: string | null;
  personaTab?: PersonaTab;
  settingsTab?: SettingsTab;
  actionsRoute?: ActionsRoute;
  analyticsTab?: AnalyticsTab;
  selectedPanelId?: string | null;
  activeView?: 'board' | 'roadmap';
  epicDetailId?: string | null;
  epicDetailTab?: EpicDetailTab;
  selectedWorkflowId?: string | null;
  /** Work view: which screen, which task, and that task's center mode. */
  workView?: 'task' | 'new';
  workTicketId?: string | null;
  workMode?: WorkMode;
}

export function storeToUrl({
  activePanel,
  selectedRepoKey = null,
  selectedBoardId = null,
  selectedScratchpadKey = null,
  selectedPersonaId = null,
  selectedSkillId = null,
  personaTab = 'config',
  settingsTab = 'general',
  actionsRoute,
  analyticsTab,
  selectedPanelId,
  activeView,
  epicDetailId,
  epicDetailTab,
  selectedWorkflowId,
  workView = 'task',
  workTicketId = null,
  workMode = 'chat',
}: UrlState): { pathname: string; search: string } {
  switch (activePanel) {
    case 'repositories': {
      if (selectedRepoKey) {
        return { pathname: `/repositories/${selectedRepoKey}`, search: '' };
      }
      return { pathname: '/repositories', search: '' };
    }
    case 'tickets': {
      const boardSlug = selectedBoardId === null ? 'all' : selectedBoardId;

      // Epic detail takes priority
      if (epicDetailId && boardSlug) {
        const epicTabSuffix = epicDetailTab && epicDetailTab !== 'description' ? `/${epicDetailTab}` : '';
        return { pathname: `/tickets/board/${boardSlug}/epic/${epicDetailId}${epicTabSuffix}`, search: '' };
      }

      // Roadmap view
      if (activeView === 'roadmap' && boardSlug) {
        return { pathname: `/tickets/board/${boardSlug}/roadmap`, search: '' };
      }

      // Board view (a ticket opens in the Work view, never here)
      if (boardSlug) {
        return { pathname: `/tickets/board/${boardSlug}`, search: '' };
      }
      return { pathname: '/tickets', search: '' };
    }
    case 'claude-config':
      return { pathname: '/claude-config', search: '' };
    case 'agents': {
      if (selectedPanelId) {
        return { pathname: `/agents/panel/${selectedPanelId}`, search: '' };
      }
      if (selectedSkillId) {
        return { pathname: `/agents/skill/${selectedSkillId}`, search: '' };
      }
      if (selectedWorkflowId) {
        return { pathname: `/agents/workflow/${selectedWorkflowId}`, search: '' };
      }
      if (selectedPersonaId) {
        if (personaTab !== 'config') {
          return { pathname: `/agents/${selectedPersonaId}/${personaTab}`, search: '' };
        }
        return { pathname: `/agents/${selectedPersonaId}`, search: '' };
      }
      return { pathname: '/agents', search: '' };
    }
    case 'documents':
      return { pathname: '/documents', search: '' };
    case 'assistant':
      return { pathname: '/assistant', search: '' };
    case 'focus':
      return { pathname: '/focus', search: '' };
    case 'work': {
      if (workView === 'new') return { pathname: '/work/new', search: '' };
      if (!workTicketId) return { pathname: '/work', search: '' };
      const modeSuffix = workMode === 'chat' ? '' : `/${workMode}`;
      return { pathname: `/work/${workTicketId}${modeSuffix}`, search: '' };
    }
    case 'execution-log':
      return { pathname: '/execution-log', search: '' };
    case 'routines':
      return { pathname: '/routines', search: '' };
    case 'factory':
      return { pathname: '/factory', search: '' };
    case 'agenda':
      return { pathname: '/agenda', search: '' };
    case 'cluster':
      return { pathname: '/cluster', search: '' };
    case 'scratchpads': {
      if (selectedScratchpadKey) {
        if (selectedScratchpadKey === '__global__') {
          return { pathname: '/scratchpads/global', search: '' };
        }
        return { pathname: `/scratchpads/${selectedScratchpadKey}`, search: '' };
      }
      return { pathname: '/scratchpads', search: '' };
    }
    case 'analytics': {
      return { pathname: `/analytics/${analyticsTab ?? 'audit-trail'}`, search: '' };
    }
    case 'settings': {
      if (settingsTab === 'actions') {
        const scope = actionsRoute?.scope ?? 'pinned';
        const id = actionsRoute?.id;
        return { pathname: id ? `/settings/actions/${scope}/${encodeURIComponent(id)}` : `/settings/actions/${scope}`, search: '' };
      }
      return { pathname: `/settings/${settingsTab}`, search: '' };
    }
  }
}

// ─── History push/replace decision ───────────────────────────────────────────

/**
 * A stable key identifying the view a URL points at, INCLUDING the per-entity
 * detail tab / section (ticket / epic / persona tab, settings / analytics
 * section). Switching such a tab is a real navigation, so it is part of the
 * identity: Back must return to the previous tab, not skip past it. Two URLs
 * with the same identity differ only by pure URL normalisation and collapse
 * into a single history entry (replace); any change of identity is a genuine
 * navigation that deserves its own entry (push).
 *
 * Defaults are normalised so that a store-driven URL and its shorthand equal
 * each other and don't create a spurious extra entry when the store rewrites
 * the URL:
 *   - board id: undefined ⇒ null (`/tickets` == `/tickets/board/all`)
 *   - epic detail tab: null ⇒ 'description' (the default tab, which
 *     storeToUrl omits from the path)
 *   - settings section: null ⇒ 'general' (bare `/settings` == `/settings/general`)
 */
export function navIdentity(parsed: ParsedUrl): string {
  const boardId = parsed.boardId === undefined ? null : parsed.boardId;
  return [
    parsed.panel,
    parsed.work?.view ?? '',
    parsed.work?.ticketId ?? '',
    parsed.work?.mode ?? '',
    parsed.repoKey ?? '',
    boardId ?? '',
    parsed.ticketsView ?? '',
    parsed.epicId ?? '',
    parsed.epicDetailTab ?? 'description',
    parsed.scratchpadKey ?? '',
    parsed.personaId ?? '',
    parsed.personaTab ?? '',
    parsed.skillId ?? '',
    parsed.panelId ?? '',
    parsed.workflowId ?? '',
    parsed.settingsTab ?? 'general',
    parsed.actionsRoute ? `${parsed.actionsRoute.scope}/${parsed.actionsRoute.id ?? ''}` : '',
    parsed.analyticsTab ?? '',
  ].join('|');
}

/**
 * Decide whether a store-driven URL change should push a new history entry or
 * replace the current one. Push when the view changes — including a detail-tab
 * or section switch — so Back/Forward retain every intermediate state; replace
 * only when the change is pure URL normalisation.
 */
export function historyActionForNav(
  currentPath: string,
  currentSearch: string,
  expectedPath: string,
  expectedSearch: string,
): 'push' | 'replace' {
  const currentParsed = parseUrl(currentPath, currentSearch);
  const expectedParsed = parseUrl(expectedPath, expectedSearch);
  // Bare /work states no task, so the store filling in the one it remembers is
  // normalisation, not a navigation — like /tickets → /tickets/board/all.
  if (
    currentParsed.work?.view === 'task' &&
    currentParsed.work.ticketId === undefined &&
    expectedParsed.work?.view === 'task'
  ) {
    return 'replace';
  }
  return navIdentity(currentParsed) === navIdentity(expectedParsed) ? 'replace' : 'push';
}

// ─── RouterSync component ─────────────────────────────────────────────────────

export function RouterSync() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();

  // Store accessors
  const activePanel = useUIStore((s) => s.activePanel);
  const setActivePanel = useUIStore((s) => s.setActivePanel);
  const settingsTab = useUIStore((s) => s.settingsTab);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const actionsRoute = useUIStore((s) => s.actionsRoute);
  const setActionsRoute = useUIStore((s) => s.setActionsRoute);
  const selectedRepoKey = useUIStore((s) => s.selectedRepoKey);
  const selectRepo = useUIStore((s) => s.selectRepo);
  const analyticsTab = useUIStore((s) => s.analyticsTab);
  const setAnalyticsTab = useUIStore((s) => s.setAnalyticsTab);

  const workView = useWorkStore((s) => s.view);
  const setWorkView = useWorkStore((s) => s.setView);
  const workTicketId = useWorkStore((s) => s.selectedTicketId);
  // The URL carries the selected task's remembered mode — not the live flags,
  // which briefly still belong to the previous task while the view switches.
  const workMode = useWorkStore((s) => (s.selectedTicketId ? s.modeByTicket[s.selectedTicketId] ?? 'chat' : 'chat'));
  const openWorkTicket = useWorkStore((s) => s.openTicket);
  const setWorkRightPanel = useWorkStore((s) => s.setRightPanel);
  const setWorkTimelineOpen = useWorkStore((s) => s.setTimelineOpen);

  const selectedBoardId = useTicketStore((s) => s.selectedBoardId);
  const selectBoard = useTicketStore((s) => s.selectBoard);

  const activeView = useTicketGroupStore((s) => s.activeView);
  const setActiveView = useTicketGroupStore((s) => s.setActiveView);
  const epicDetailId = useTicketGroupStore((s) => s.selectedEpicDetailId);
  const setSelectedEpicDetail = useTicketGroupStore((s) => s.setSelectedEpicDetail);
  const epicDetailTab = useTicketGroupStore((s) => s.epicDetailTab);
  const setEpicDetailTab = useTicketGroupStore((s) => s.setEpicDetailTab);

  const selectedScratchpadKey = useScratchpadStore((s) => s.selectedScratchpadKey);
  const setSelectedScratchpadKey = useScratchpadStore((s) => s.setSelectedScratchpadKey);
  const loadScratchpad = useScratchpadStore((s) => s.load);

  const selectedPersonaId = useAgentPersonaStore((s) => s.selectedPersonaId);
  const selectPersona = useAgentPersonaStore((s) => s.selectPersona);
  const personaTab = useAgentPersonaStore((s) => s.activeTab);
  const setPersonaTab = useAgentPersonaStore((s) => s.setActiveTab);

  const selectedSkillId = useSkillStore((s) => s.selectedSkillId);
  const selectSkill = useSkillStore((s) => s.selectSkill);
  const selectedPanelId = usePanelStore((s) => s.selectedPanelId);
  const selectPanel = usePanelStore((s) => s.selectPanel);
  const selectedWorkflowId = useWorkflowTemplateStore((s) => s.selectedWorkflowId);
  const selectWorkflow = useWorkflowTemplateStore((s) => s.selectWorkflow);

  // Track whether we're currently syncing from URL to prevent circular updates
  const syncingFromUrl = useRef(false);
  /** Set when the user approved leaving an unsaved screen: the next URL → store sync must not ask again. */
  const leaveApproved = useRef(false);

  const currentStoreUrl = () =>
    storeToUrl({
      activePanel,
      selectedRepoKey,
      selectedBoardId,
      selectedScratchpadKey,
      selectedPersonaId,
      selectedSkillId,
      personaTab,
      settingsTab,
      actionsRoute,
      analyticsTab,
      selectedPanelId,
      activeView,
      epicDetailId,
      epicDetailTab,
      selectedWorkflowId,
      workView,
      workTicketId,
      workMode,
    });

  // ── URL → Store ───────────────────────────────────────────────────────────
  useEffect(() => {
    const parsed = parseUrl(location.pathname, location.search);

    if (parsed.redirect) {
      navigate(parsed.redirect, { replace: true });
      return;
    }

    // Back / Forward away from a screen with unsaved changes: put the address
    // back on what is shown, and only follow it once the user chose Save or Discard.
    if (leaveApproved.current) {
      leaveApproved.current = false;
    } else if (isLeaveGuarded()) {
      const here = currentStoreUrl();
      if (here.pathname !== location.pathname || here.search !== location.search) {
        const target = { pathname: location.pathname, search: location.search };
        // After Back the browser already sits on the previous entry: replacing it
        // would erase that entry, so a second Back could never reach it. Push instead.
        navigate(here, { replace: navigationType !== 'POP' });
        requestLeave(() => {
          leaveApproved.current = true;
          navigate(target);
        });
        return;
      }
    }
    // The URL is the source of truth from here on: these updates are not the user leaving.
    const resumeLeaveGuard = pauseLeaveGuard();

    syncingFromUrl.current = true;

    // Update panel
    if (parsed.panel !== activePanel) {
      setActivePanel(parsed.panel);
    }

    // Update Work view screen / task / center mode
    if (parsed.work) {
      const w = parsed.work;
      if (w.view === 'new') {
        if (workView !== 'new') setWorkView('new');
      } else if (w.ticketId !== undefined) {
        if (w.ticketId !== workTicketId || w.mode !== workMode || workView !== 'task') {
          // A /work/:ticketId URL always shows its ticket: pinned unless it is
          // already in the queue — then Back / Forward through queue picks
          // leave the pin alone. Unknown yet (cold load) → pinned.
          const ticket = useTicketStore.getState().tickets.find((t) => t.id === w.ticketId);
          const { queueConfig, search } = useWorkStore.getState();
          const inQueue = !!ticket && ticketExcludedBy(queueConfig, search, ticket).length === 0;
          openWorkTicket(w.ticketId, w.mode, { pin: !inQueue });
        }
        if (w.panel === 'timeline') setWorkTimelineOpen(true);
        else if (w.panel) setWorkRightPanel(w.panel);
        // A legacy ticket-detail link or a one-shot ?panel=: name the task plainly.
        const canonical = storeToUrl({ activePanel: 'work', workTicketId: w.ticketId, workMode: w.mode });
        if (canonical.pathname !== location.pathname || location.search) {
          navigate(canonical, { replace: true });
        }
      } else {
        if (workView !== 'task') setWorkView('task');
        // Bare /work: spell out the task the view remembers, so the address bar
        // always names what is on screen (and can be copied / bookmarked).
        if (workTicketId) {
          navigate(storeToUrl({ activePanel: 'work', workTicketId, workMode }), { replace: true });
        }
      }
    }

    // A one-shot /factory?ticket=<id>: hand the ticket to the floor, and name the page plainly.
    if (parsed.panel === 'factory' && parsed.factoryTicket) {
      useFactoryStore.getState().requestFocus(parsed.factoryTicket);
      navigate({ pathname: '/factory', search: '' }, { replace: true });
    }

    // Update repo selection
    if (parsed.panel === 'repositories') {
      if (parsed.repoKey !== selectedRepoKey) {
        selectRepo(parsed.repoKey);
      }
    }

    // Update ticket board/ticket/epic selection
    if (parsed.panel === 'tickets') {
      if (parsed.boardId !== undefined && parsed.boardId !== selectedBoardId) {
        selectBoard(parsed.boardId);
      }
      // Roadmap / board view
      const newView = parsed.ticketsView ?? (parsed.epicId ? activeView : 'board');
      if (newView !== activeView) {
        setActiveView(newView);
      }
      // Epic detail
      const newEpicId = parsed.epicId ?? null;
      if (newEpicId !== epicDetailId) {
        setSelectedEpicDetail(newEpicId);
      }
      // The default epic detail tab is omitted from the URL, so
      // reset it to 'description' when Back lands on the tab-less epic URL.
      if (parsed.epicId) {
        const nextEpicTab = parsed.epicDetailTab ?? 'description';
        if (nextEpicTab !== epicDetailTab) {
          setEpicDetailTab(nextEpicTab);
        }
      }
    }

    // Update scratchpad selection
    if (parsed.panel === 'scratchpads') {
      if (parsed.scratchpadKey !== selectedScratchpadKey) {
        setSelectedScratchpadKey(parsed.scratchpadKey);
        if (parsed.scratchpadKey) {
          const entries = useScratchpadStore.getState().entries;
          if (!entries[parsed.scratchpadKey]?.loaded) {
            loadScratchpad(parsed.scratchpadKey);
          }
        }
      }
    }

    // Update agent persona / skill / panel / workflow selection
    if (parsed.panel === 'agents') {
      if (parsed.panelId) {
        // Panel selected — clear persona, skill, and workflow selection
        if (parsed.panelId !== selectedPanelId) {
          selectPanel(parsed.panelId);
        }
        if (selectedPersonaId) selectPersona(null);
        if (selectedSkillId) selectSkill(null);
        if (selectedWorkflowId) selectWorkflow(null);
      } else if (parsed.skillId) {
        // Skill selected — clear persona, panel, and workflow selection
        if (parsed.skillId !== selectedSkillId) {
          selectSkill(parsed.skillId);
        }
        if (selectedPersonaId) selectPersona(null);
        if (selectedPanelId) selectPanel(null);
        if (selectedWorkflowId) selectWorkflow(null);
      } else if (parsed.workflowId) {
        // Workflow selected — clear persona, skill, and panel selection
        if (parsed.workflowId !== selectedWorkflowId) {
          selectWorkflow(parsed.workflowId);
        }
        if (selectedPersonaId) selectPersona(null);
        if (selectedSkillId) selectSkill(null);
        if (selectedPanelId) selectPanel(null);
      } else {
        // Persona selected — clear skill, panel, and workflow selection
        if (parsed.personaId !== selectedPersonaId) {
          selectPersona(parsed.personaId);
        }
        if (selectedSkillId) selectSkill(null);
        if (selectedPanelId) selectPanel(null);
        if (selectedWorkflowId) selectWorkflow(null);
        if (parsed.personaTab && parsed.personaTab !== personaTab) {
          setPersonaTab(parsed.personaTab);
        }
      }
    }

    // Update analytics tab
    if (parsed.panel === 'analytics' && parsed.analyticsTab && parsed.analyticsTab !== analyticsTab) {
      setAnalyticsTab(parsed.analyticsTab);
    }

    // Update settings tab
    if (parsed.panel === 'settings' && parsed.settingsTab && parsed.settingsTab !== settingsTab) {
      setSettingsTab(parsed.settingsTab);
    }
    if (
      parsed.actionsRoute &&
      (parsed.actionsRoute.scope !== actionsRoute.scope || parsed.actionsRoute.id !== actionsRoute.id)
    ) {
      setActionsRoute(parsed.actionsRoute);
    }

    resumeLeaveGuard();

    // Schedule flag reset after this tick
    setTimeout(() => {
      syncingFromUrl.current = false;
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  // ── Store → URL ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (syncingFromUrl.current) return;

    const expected = currentStoreUrl();

    const currentPath = location.pathname;
    const currentSearch = location.search;

    if (expected.pathname !== currentPath || expected.search !== currentSearch) {
      const action = historyActionForNav(
        currentPath,
        currentSearch,
        expected.pathname,
        expected.search,
      );
      navigate(
        { pathname: expected.pathname, search: expected.search },
        { replace: action === 'replace' },
      );
    }
  }, [
    activePanel,
    selectedRepoKey,
    selectedBoardId,
    selectedScratchpadKey,
    selectedPersonaId,
    selectedSkillId,
    personaTab,
    settingsTab,
    actionsRoute,
    analyticsTab,
    selectedPanelId,
    selectedWorkflowId,
    activeView,
    epicDetailId,
    epicDetailTab,
    workView,
    workTicketId,
    workMode,
    // Don't include location to avoid re-triggering on our own navigate calls
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ]);

  return null;
}
