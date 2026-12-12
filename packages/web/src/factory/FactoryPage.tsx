import { LaneTally } from './laneTally';
import { dropAt, type Drop } from './dropTarget';
import { paceOf } from './pace';
import { useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { useTicketStore } from '../stores/ticketStore';
import { useAgentPersonaStore } from '../stores/agentPersonaStore';
import { useSkillStore } from '../stores/skillStore';
import { usePanelStore } from '../stores/panelStore';
import { openTicketInWork } from '../components/work/openInWork';
import { toast, useToastOffset, useToastSkin } from '../lib/toast';
import { factoryApi } from './factoryApi';
import { cn } from '../lib/cn';
import { tint } from '../lib/tints';
import { useFactoryStore } from './factoryStore';
import { watchFactory } from './factoryLive';
import { stationModel } from './stationModel';
import { FactoryMachinePopup, machineKind } from './FactoryMachinePopup';
import { FactorySkinContext } from './FactoryConsolePopup';
import { FactoryBuildFrame } from './FactoryBuildFrame';
import { FactoryFloorFrame } from './FactoryFloorFrame';
import { HUD } from './hudShape';
import { peekDock } from './peekDock';
import { PeekShell } from './FactoryPeekShell';
import { FactoryHudShadow } from './FactoryHudShadow';
import { popupTabs } from './popupTabs';
import { FactoryCostCounter } from './FactoryCostCounter';
import { useFactorySkin } from './useFactorySkin';
import { FactoryFloorPopup } from './FactoryFloorPopup';
import { FactoryLimitsPopup } from './FactoryLimits';
import { HUD_OUT_MS, FactoryConsole } from './FactoryConsole';
import { factoryMenu } from './factoryMenu';
import { byKey, menuAt, type Command } from './menu';
import { FLOOR_CODES, slotOfCode } from './keys';
import { pressSlot } from './cardPress';
import { useFactoryDeck } from '../streamdeck/useFactoryDeck';
import { lessMotion, type CamAt } from './flight';
import { Voyager } from './voyage';
import { ride, stillOf } from './elevator';
import { hasDesktop } from '../components/work/panel/browser/webview';
import { ROOM } from './decor';
import { FactoryView, FRAME_HALL, type DragState, type Ghost, type Hit, type ViewState } from './renderer';
import { MAX_STEP_S, frameGap } from './frameRate';
import { MinimapPings } from './minimapPing';
import { BuildFx } from './buildFx';
import { armFacing, canPaste, canPlace, clipAt, copyOf, erase, eraseMany, machineAt, moveMany, newId, paintBelts, pasteAt, place, reshape, resizable, resizedMachine, rotate, setBelt, setSpeed, specFor, update, type Clip, type Tool, gantryAt } from './layoutOps';
import { lockAt, lockHint, toggledRelease } from './zoneLock';
import { areasOf, fits, handleAt, handleOfAny, laidArea, moved as movedArea, nameAt, resize, shapedArea, spanOf, type Handle } from './areas';
import { filterMarks, find, finderSummary, NO_FINDER, type Finder } from './finder';
import { FactoryFilterBanner, FactoryFilterEdge, outsideFilterBanner } from './FactoryFilterBanner';
import { FactoryFinder, FiltersTab } from './FactoryFinder';
import { ConsoleStrip, FactoryCounters } from './FactoryHudOverlay';
import { FactoryMainMenu } from './FactoryMainMenu';
import { FactoryTalk, talkLog, useTalkReplies, useTicketVoices, type TalkTicket } from './FactoryTalk';
import { FloatingPortal, usePopover } from '../hooks/usePopover';
import { FactoryTicketTip, type TicketTipHandle } from './FactoryTicketTip';
import { FactoryZoneInventory, type ZoneInventoryHandle } from './FactoryZoneInventory';
import { FactoryEdgeArrows, type EdgeArrowsHandle, type ShownArrow } from './FactoryEdgeArrows';
import { arrowLabel, edgeArrows, type EdgeTarget } from './edgeArrows';
import { FactoryLampTip, type LampTipHandle } from './FactoryLampTip';
import { FactoryNeeds, type Unset } from './FactoryNeeds';
import { FactoryFloorRail } from './FactoryFloorRail';
import { FactoryFloorPlate, FLOOR_NOTCH } from './FactoryFloorPlate';
import { FactoryFloorEdit } from './FactoryFloorEdit';
import { FactoryStack } from './FactoryStack';
import { factoryContents, factoryCounts, farPorts, floorHolding, floorViews, needsEverywhere, sameFar, selectionFloor, stepFloor, tagOf, ticketAnywhere, type FloorTag } from './floors';
import { leadsAway, type FarPorts } from './teleport';
import { FactoryPeek } from './FactoryPeek';
import { FloatingExecutionPanel } from '../components/tickets/ExecutionModal';
import { needsOf, stepNeed } from './needs';
import { edgeCursorCss, useEdgeScroll } from './edgeScroll';
import { isArrow, useKeyPan } from './keyPan';
import { addTo, areaGrip, groupOf, machineIds, machinesSel, marqueeTally, openOf, outOfBuild, sameSelection, ticketIds, ticketsSel } from './pick';
import { zoneExits } from './armLetters';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { FactoryWorkbench } from './FactoryWorkbench';
import { FactoryDeskForm } from './FactoryDeskForm';
import { FactoryItemPeek } from './FactoryItemPeek';
import { FactoryItemPopup, FactoryNewItem } from './FactoryItemPopup';
import { FactoryPlanModal } from './FactoryPlanModal';
import { FloorImportChoice, FloorImportReport } from './FactoryFloorImport';
import { exportFloor as floorToFile, floorFileName, readFloor, setupGap, type Dropped, type Known, type ReadFloor } from './floorFile';
import { loadModels } from '../hooks/useModels';
import { FactoryTicketsModal } from './FactoryTicketsModal';
import { FactoryExitLog } from './FactoryExitLog';
import { FactoryArchivedItemPopup, FactoryArchivedItems } from './FactoryArchivedItems';
import { loadConsoleHidden, loadNeedsMinimized, loadShow, saveConsoleHidden, saveNeedsMinimized, saveShow, type Show } from './viewToggles';
import { LENS_LABEL, lensLayer, type LensLayer } from './lens';
import { canSetAside, hasPopup, humanCall, needsHuman, RUNS, type AreaSpec, type DeskSpec, type Dir, type FactoryLayout, type FactoryTicket, type Lens, type MachineSpec, type Selection, type StationSpec, type Target, type ZoneLotView } from './types';

const MINIMAP_EVERY_MS = 150, MINIMAP_KEPT_MS = 1000;
/** No machine selected: the same list at every frame, for the view to see that nothing changed. */
const NONE: string[] = [];
/** Without the WS, the floor is polled: this often while the window is in front, */
const POLL_MS = 600;
/** and this often while it is behind others. */
const POLL_BACKGROUND_MS = 3000;
/** What says someone is at the page: the floor is drawn at its full rate for a moment after each. */
const WAKE_EVENTS = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'resize'] as const;
const STATS_EVERY_MS = 60_000;
/** A wait up to this long is left to the next animation frame; a longer one is spent in a timer that ends this early before it is due (see the draw loop). */
const SOON_MS = 12, EARLY_MS = 4;
/** Saved selections: keys 1 to 9, then 0. */
const GROUPS = 10;
/** Room left under Needs you over the console's minimap block: the Filters tab standing on it, and a gap. */
const NEEDS_ROOM = 44;
/** How close the camera comes down onto what it flies to (pixels per tile): past the 3D skin's close level. */
const CLOSE_UP_Z = 56;
/** In the desktop app, F1 to F12 go to floors 1 to 12 from the ground (a browser keeps those keys for itself); not F11, the system's. */
const FLOOR_FKEY = /^F([1-9]|10|12)$/;
/** The pointer over an edge of the page, where the view glides: an arrowhead towards that edge. */
const EDGE_CSS = edgeCursorCss('.factory-page');
/** Above this many, the tickets a filter keeps are ringed but not all named: the floor would be covered in text. */
const NAMED_MAX = 30;
/** Seen through a camera: how far a pixel dragged turns the view (radians), and a step of Shift with an arrow. */
const ORBIT_RAD_PX = 0.006, ORBIT_STEP = Math.PI / 12;
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
/** What was copied or cut in build mode. Kept for the session, so it survives leaving the page and coming back. */
let clipboard: Clip | null = null;
const NO_TICKETS: never[] = [];
/** The build menu: tool, hotkey, label, what it is. */
const TOOLS: [Tool, string, string, string][] = [
  ['belt', 'C', 'Belt', 'Drag to lay belts: each tile points the way you drag'],
  ['fastbelt', 'V', 'Fast belt', 'Drag to lay fast belts, twice as fast as plain ones: over belts already there, it speeds them up'],
  ['toll', 'L', 'Toll', 'A gantry that sets things on a ticket, then takes it off the belt when a condition holds'],
  ['set', 'E', 'Set', 'A gantry over a belt: sets fields and tags on every ticket that goes under it'],
  ['teleporter', 'T', 'Teleporter', 'A jump across the floor: a departure sends its ticket to the arrival it is set to'],
  ['bridge', 'H', 'Bridge', 'Where two belts cross: each ticket goes straight across, the lines do not mix'],
  ['arm', 'B', 'Arm', 'Takes from the tile behind it, drops on the tile in front. Against a station, a zone or a belt that ends there, it faces away from it by itself; a right click (or Face) turns it'],
  ['fastarm', '', 'Fast arm', 'An arm that swings twice as fast. It finds its way as an arm does; a right click (or Face) turns it'],
  ['agent', 'A', 'Agent', 'A station that runs a persona on the ticket'],
  ['skill', 'S', 'Skill', 'A station that runs a skill'],
  ['panel', 'N', 'Panel', 'A station that runs a panel of personas'],
  ['script', 'C', 'Script', 'A station that runs shell commands in the ticket\'s worktrees or its workspace'],
  ['gate', 'G', 'Gate', 'Waits for your decision; each outcome leaves by its own arm'],
  ['qualify', '', 'Qualify', 'An agent station with instructions to qualify the ticket: repositories, complexity on history, needs'],
  ['dispatch', '', 'Dispatch', 'Sends each ticket to a lane by rules on what it is; the first rule that holds wins'],
  ['jev', '', 'Jev', 'Asks Jev closed questions about the ticket and sends it to a lane from the answers'],
  ['split', '', 'Splitter', 'Makes several tickets of one: its agent proposes, the Factory creates them (in an epic or not) and cancels the ticket they replace'],
  ['native', 'T', 'Status', 'Sets a status on the ticket and lets it through'],
  ['zone', 'D', 'Zone', 'Tickets wait here until released'],
  ['exit', 'O', 'Exit', 'Hands the ticket back to Fleex, set to done or cancelled'],
  ['label', 'L', 'Label', 'A name on the floor'],
  ['area', '', 'Area', 'Drag a rectangle on the floor: an area, a part of it with a name and a colour. Areas nest or keep apart, never cross'],
  ['intake', 'I', 'Intake', 'Where items of one source come in: they wait while the conversation moves, what its rules recognise is dropped'],
  ['desk', 'K', 'Desk', 'Where tickets are born: New ticket opens the creation form on it'],
  ['scheduler', '', 'Scheduler', 'A dock with a clock and an agent: at the times you set, its persona proposes one ticket, born here'],
  ['webhook', '', 'Webhook', 'Where tickets come in from another tool: each call to its address, with its key, creates a ticket here'],
  ['github', '', 'GitHub Intake', 'Where tickets come in from a GitHub Project: each issue entering its filter becomes a ticket here'],
  ['erase', 'X', 'Erase', 'Click or drag to remove machines'],
];

type Press =
  | { kind: 'paint'; last: { x: number; y: number }; did: boolean; draft: FactoryLayout; fast: boolean }
  | { kind: 'erase'; draft: FactoryLayout }
  | { kind: 'machine'; id: string; sx: number; sy: number; dragging: boolean; group: string[] }
  | { kind: 'marquee'; x0: number; y0: number }
  | { kind: 'pan' }
  /* a skin seen through a camera: the right button, or Alt with the left, turns round the floor and tilts over it */
  | { kind: 'orbit' }
  | { kind: 'place' }
  | { kind: 'ticket'; id: string; dragging: boolean; group: string[]; /** At the map, the pin of several pressed: a click selects them all. */ pin?: string }
  /* out of build mode: a frame dragged over the floor, which takes tickets */
  | { kind: 'pick'; x0: number; y0: number }
  /* build mode: an area drawn, resized by a side or a corner, or moved by its name */
  | { kind: 'area-draw'; ax: number; ay: number }
  | { kind: 'area-resize'; id: string; h: Handle }
  | { kind: 'area-move'; id: string; ax: number; ay: number; from: AreaSpec }
  /* build mode: the machine selected, resized by one of its handles (a zone, an exit, a station among its sizes) */
  | { kind: 'machine-resize'; id: string; h: Handle }
  /* build mode: the padlock of a zone, which a click turns (held ↔ let out by itself) */
  | { kind: 'lock'; id: string }
  | null;

/** The cursor over each handle of an area. */
const HANDLE_CURSOR: Record<Handle, string> = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };
/** What a toast says when an area would cross another. */
const CROSSING = 'Areas nest or keep apart: this one would cross another';

/** The zone under the pointer: the zone itself, or a token lying in it. */
function zoneUnder(v: FactoryView, st: ViewState, hit: Hit): MachineSpec | null {
  const id = hit && 'machineId' in hit ? hit.machineId : hit && 'ticketId' in hit ? st.tickets.find((t) => t.ticketId === hit.ticketId)?.machineId ?? null : null;
  const m = v.machine(id);
  return m?.kind === 'zone' ? m : null;
}

/** Where a zone is on the page: the box round its four corners as the view shows them (seen through a camera too). */
function zoneRect(v: FactoryView, m: MachineSpec): { x: number; y: number; width: number; height: number } {
  const c = v.cv.getBoundingClientRect(), pts = [v.toScreen(m.x, m.y), v.toScreen(m.x + m.w, m.y), v.toScreen(m.x, m.y + m.h), v.toScreen(m.x + m.w, m.y + m.h)];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
  return { x: c.left + x, y: c.top + y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function Disabled() {
  return (
    <div className="flex min-w-0 flex-1 items-center justify-center bg-[var(--theme-bg-base)] p-8">
      <div className="max-w-md text-center">
        <div className="text-base font-semibold text-[var(--theme-text-primary)]">The Factory is switched off</div>
        <p className="mt-2 text-sm text-[var(--theme-text-muted)]">It is an experimental feature. Switch it on in Settings › General to open the floor.</p>
      </div>
    </div>
  );
}

function TransferModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (ticketId: string) => void }) {
  const tickets = useTicketStore((s) => s.tickets), fetchTickets = useTicketStore((s) => s.fetchTickets);
  const managed = useFactoryStore((s) => s.managed);
  const [q, setQ] = useState('');
  useEffect(() => { if (open && tickets.length === 0) void fetchTickets(); }, [open, tickets.length, fetchTickets]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tickets.filter((t) => !t.archivedAt && t.status !== 'done' && t.status !== 'cancelled' && !managed.has(t.id) && (!needle || t.title.toLowerCase().includes(needle) || String(t.displayId).includes(needle))).slice(0, 60);
  }, [tickets, managed, q]);
  return (
    <Modal open={open} onClose={onClose} maxWidth="max-w-xl" variant="glass">
      <div className="flex max-h-[70vh] flex-col gap-3 p-4">
        <div>
          <div className="text-sm font-semibold text-[var(--theme-text-primary)]">Hand tickets over to the Factory</div>
          <p className="mt-1 text-xs text-[var(--theme-text-muted)]">A ticket you hand over lands in the Inbound zone and waits there. Drag it onto a belt or a machine to start it: from then on the floor drives it, and stations start real agent runs on it.</p>
        </div>
        <Input id="factory-transfer-search" placeholder="Search by title or number" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex min-h-0 flex-col gap-1 overflow-y-auto">
          {rows.length === 0 && <div className="py-6 text-center text-xs text-[var(--theme-text-muted)]">No open ticket to hand over.</div>}
          {rows.map((t) => (
            <div key={t.id} className="flex items-center gap-2 rounded-md border border-[var(--theme-border)] px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate text-xs text-[var(--theme-text-primary)]"><span className="mr-1.5 font-mono text-[var(--theme-text-muted)]">#{t.displayId}</span>{t.title}</span>
              <span className="flex-shrink-0 text-[11px] text-[var(--theme-text-muted)]">{t.status}</span>
              <Button size="sm" onClick={() => onPick(t.id)}>Hand over</Button>
            </div>
          ))}
        </div>
        <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={onClose}>Close</Button></div>
      </div>
    </Modal>
  );
}

/**
 * Delete what was selected on the floor: a ticket for good in Fleex (the floor lets go of it as Fleex says it is
 * gone), an item archived (it is not Fleex's to delete). One after the other: a deletion also clears the ticket's
 * workspace. Says in one toast what was done, and what could not be.
 */
async function deleteFromFloor(chosen: readonly FactoryTicket[]): Promise<void> {
  const store = useFactoryStore.getState(), del = useTicketStore.getState().deleteTicket;
  let deleted = 0, archived = 0, failed = 0;
  for (const t of chosen) {
    try {
      if (t.item) { await store.archiveItem(t.ticketId); archived++; }
      else { await del(t.ticketId); deleted++; }
    } catch { failed++; }
  }
  await store.refresh();
  const done = [deleted && `${deleted} ticket${deleted === 1 ? '' : 's'} deleted`, archived && `${archived} item${archived === 1 ? '' : 's'} archived`].filter(Boolean).join(', ');
  if (failed) toast.error(`${failed} could not be deleted`, done ? { detail: done } : undefined);
  else if (done) toast.success(done.charAt(0).toUpperCase() + done.slice(1));
}

/** Where a batch zone's lot stands, for Form lot: a gap matters only when an agent is to run on the lot. */
function lotState(view: ZoneLotView | undefined, agent: boolean): 'none' | 'open' | 'failed' | 'unset' {
  if (view?.lot) return view.lot.status === 'failed' ? 'failed' : 'open';
  return agent && view?.gap ? 'unset' : 'none';
}

export function FactoryPage() {
  const enabled = useFactoryStore((s) => s.enabled);
  const loadStatus = useFactoryStore((s) => s.loadStatus);
  useEffect(() => { void loadStatus(); }, [loadStatus]);
  return enabled ? <Floor /> : <Disabled />;
}

function Floor() {
  const store = useFactoryStore();
  const { snapshot, layout } = store;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /* the skin chosen in Settings paints the floor, and the page around it when it has colours of its own */
  const { skin, chrome, decor, make: makeSkin, key: skinKey } = useFactorySkin(), skinRef = useRef(makeSkin);
  skinRef.current = makeSkin;
  /* how much room the view keeps round what is built when it frames the floor: the hall and its walls, when there are any */
  const frameRoom = useRef(1.5); frameRoom.current = decor ? FRAME_HALL : 1.5;
  const chromeStyle = useMemo<CSSProperties | undefined>(() => (chrome ? { ...chrome.vars, fontFamily: chrome.font ?? undefined, colorScheme: chrome.light ? 'light' : 'dark' } as CSSProperties : undefined), [chrome]);
  const viewRef = useRef<FactoryView | null>(null);
  const [view, setView] = useState<FactoryView | null>(null);
  const [building, setBuilding] = useState(false);
  const [tool, setTool] = useState<Tool>('select');
  const [dir, setDir] = useState<Dir>(0);
  const [selection, setSelection] = useState<Selection>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  /** The creation form, open on a desk (null: no desk on the floor, the ticket lands in Inbound); undefined when closed. */
  const [deskForm, setDeskForm] = useState<{ desk: DeskSpec | null } | undefined>(undefined);
  const [groups, setGroups] = useState<Selection[]>(() => Array.from({ length: GROUPS }, () => null));
  const [finder, setFinder] = useState<Finder>(NO_FINDER);
  const [hasClip, setHasClip] = useState(clipboard !== null);
  const tipRef = useRef<TicketTipHandle>(null);
  /* what a zone holds, when the pointer rests on it */
  const zoneInvRef = useRef<ZoneInventoryHandle>(null);
  /* the arrows at the edge of the view, and how the frame just drawn sets them (given further down, with what it needs) */
  const edgeRef = useRef<EdgeArrowsHandle>(null);
  const edgeNow = useRef<() => void>(() => {});
  const lampTipRef = useRef<LampTipHandle>(null);
  /* the thread of the selected ticket, beside its machine: opened by a click on the ticket, closed by Escape */
  const [peekOpen, setPeekOpen] = useState(false);
  const peekFor = useRef<string | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const jumpAt = useRef(0);
  const groupsRef = useRef(groups); groupsRef.current = groups;
  /*
   * the saved selections are the factory's, the same on every floor: taken from the first snapshot, then kept here
   * across the floors (another floor's snapshot may be older than the last Shift+digit), written back on each one
   */
  const groupsRead = useRef(false);
  useEffect(() => {
    if (!snapshot || groupsRead.current) return;
    groupsRead.current = true;
    const saved = snapshot.floor.settings.groups;
    setGroups(Array.from({ length: GROUPS }, (_, k) => saved?.[k] ?? null));
  }, [snapshot]);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const [openTicket, setOpenTicketRaw] = useState<string | null>(null);
  /** An item opened: its popup (an item has no workbench); and the intake an item is being made at by hand. */
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [newItemAt, setNewItemAt] = useState<string | null>(null);
  /* opening an item opens its popup, wherever it is opened from (Enter, a double-click, a list, the card) */
  const setOpenTicket = useCallback((id: string | null) => {
    const item = id ? useFactoryStore.getState().snapshot?.tickets.find((t) => t.ticketId === id)?.item : undefined;
    if (item) { setOpenItem(id); return; }
    setOpenTicketRaw(id);
  }, []);
  /* a run's log popped out of the peek card: it outlives the card */
  const [runLog, setRunLog] = useState<{ executionId: string; title: string } | null>(null);
  const [openMachine, setOpenMachine] = useState<string | null>(null);
  /* the tab a machine's popup opens on, when the card's key named one; otherwise the popup chooses */
  const [openTab, setOpenTab] = useState<string | null>(null);
  /* what left by an exit (`FactoryExitLog`): one exit (its double-click out of build mode, View), or every one (Exits, `machineId: null`) */
  const [exitLog, setExitLog] = useState<{ machineId: string | null } | null>(null);
  /* the archived items (`FactoryArchivedItems`): every intake's, or one intake's; and an archived item opened from it */
  const [archived, setArchived] = useState<{ intakeId: string | null } | null>(null);
  const [archivedItem, setArchivedItem] = useState<string | null>(null);
  const [floorOpen, setFloorOpen] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  /* the floors of the factory: every one at once over the floor shown (`FactoryStack`), and the settings of one (`FactoryFloorEdit`) */
  const [stackOpen, setStackOpen] = useState(false);
  const [floorEdit, setFloorEdit] = useState<string | null>(null);
  const floorId = store.floorId, floorList = store.floors, floorStates = store.floorStates;
  /* each floor with what it carries now, from the ground up; one floor is not listed anywhere: there is nothing to tell apart */
  const floorsNow = useMemo(() => floorViews(floorList, floorStates, snapshot, layout), [floorList, floorStates, snapshot, layout]);
  const several = floorsNow.length > 1, floorHere = floorsNow.find((f) => f.shown) ?? null;
  /* the floor's tab hangs from the top edge: a banner (the stop, a notice, GitHub) stands under it, never over it */
  const bannerTop = several && floorHere && !stackOpen ? { top: FLOOR_NOTCH.height + 8 } : undefined;
  /* what the other floors have to do with this one's teleporters: the same object as long as it says the same, so the view keeps its picture */
  const farKept = useRef<FarPorts | null>(null);
  const far = useMemo(() => {
    if (!several) return (farKept.current = null);
    const next = farPorts(floorsNow);
    return farKept.current && sameFar(farKept.current, next) ? farKept.current : (farKept.current = next);
  }, [several, floorsNow]);
  /* the console put away, to give the floor the whole page: kept in the browser like the toggles */
  const [hudHidden, setHudHidden] = useState(loadConsoleHidden);
  /* the filters, in a popup out of the Filters tab on the minimap; the floor stays live behind it */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filters = usePopover({ placement: 'top-start', gap: 6, role: 'dialog', open: filtersOpen, onOpenChange: setFiltersOpen, enableClick: false, outsidePress: outsideFilterBanner });
  /* the main menu: the way to the rest of Fleex, the nav bar being hidden on the Factory */
  const [menuOpen, setMenuOpen] = useState(false);
  /*
   * Put away, the console goes down into the foot of the page in three parts a beat apart, each side carrying what
   * stands on it (`fx-hud-…` in index.css). It is hidden for good once they are gone (`HUD_OUT_MS`); brought back,
   * the three come in the same way. One move at a time; none of it for who asked for less motion.
   */
  const [hudLeaving, setHudLeaving] = useState(false);
  const hudNow = useRef(hudHidden), hudTimer = useRef<number | null>(null);
  hudNow.current = hudHidden;
  useEffect(() => () => { if (hudTimer.current !== null) window.clearTimeout(hudTimer.current); }, []);
  const flipHud = useCallback(() => {
    if (hudTimer.current !== null) return;
    const hide = !hudNow.current;
    saveConsoleHidden(hide);
    if (!hide || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { setHudHidden(hide); return; }
    setHudLeaving(true);
    hudTimer.current = window.setTimeout(() => { hudTimer.current = null; setHudLeaving(false); setHudHidden(true); }, HUD_OUT_MS);
  }, []);
  /* Needs you put down to a column of chips, to see the machines under it: kept in the browser, and across its comings and goings */
  const [needsMin, setNeedsMin] = useState(loadNeedsMinimized);
  /*
   * While the Factory is the page, the document says so (and in which skin): what it opens over itself is drawn in a
   * portal, out of `.factory-page`, and takes the console's look from this (`[data-factory]` in index.css).
   */
  useEffect(() => {
    document.documentElement.dataset.factory = skin.id;
    return () => { delete document.documentElement.dataset.factory; };
  }, [skin.id]);
  const flipNeeds = useCallback(() => setNeedsMin((m) => { saveNeedsMinimized(!m); return !m; }), []);
  const [planOpen, setPlanOpen] = useState(false);
  /* a floor read from a file, while it is asked where it goes; then what was taken off its machines */
  const [importing, setImporting] = useState<{ name: string; read: Extract<ReadFloor, { ok: true }> } | null>(null);
  const [importReport, setImportReport] = useState<{ total: number; dropped: Dropped[]; unset: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** An import taken in hand: its report waits until it is put down (the machines get their ids then). */
  const pendingReport = useRef<{ order: string[]; total: number; dropped: Dropped[]; unset: number } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  /* what the floor shows on top of the machines: kept in the browser from one visit to the next */
  const [show, setShow] = useState<Show>(loadShow);
  const flipShow = useCallback((key: keyof Show) => setShow((s) => { const next = { ...s, [key]: !s[key] }; saveShow(next); return next; }), []);
  const [lens, setLens] = useState<Lens>('none');
  const stats = useFactoryStore((s) => s.stats);
  /* the lens is worked out when its inputs change, not at every frame */
  const layer = useMemo<LensLayer | null>(() => (snapshot && layout ? lensLayer(lens, layout, snapshot.tickets, stats, snapshot.serverTime) : null), [lens, layout, snapshot, stats]);
  /* what the filter keeps; the rest is faded on the floor, never hidden */
  const found = useMemo(() => (snapshot ? find(snapshot.tickets, finder, (t) => humanCall(t) !== null) : null), [snapshot, finder]);
  const marks = useMemo(() => filterMarks(snapshot?.tickets ?? [], snapshot ? found : null, NAMED_MAX), [found, snapshot]);
  /* the filter said in a line, for its banner: boards and machines by their names */
  const boardList = useTicketStore((s) => s.boards);
  const filterSummary = useMemo(() => (found ? finderSummary(finder, {
    board: (id) => boardList.find((b) => b.id === id)?.name,
    machine: (id) => layout?.machines.find((m) => m.id === id)?.name,
  }) : ''), [found, finder, boardList, layout]);
  const live = useRef({ far: null as FarPorts | null, floorColor: null as string | null, storey: null as ViewState['storey'], turned: false, shownDir: 0 as Dir, building, tool, dir, selection, lens: layer, marks, hover: null as string | null, hoverPin: null as string | null, hoverLamp: null as string | null, hoverLock: null as string | null, ghost: null as Ghost | null, areaGhost: null as ViewState['areaGhost'], drag: null as DragState | null, marquee: null as ViewState['marquee'], pick: null as ReadonlySet<string> | null, pickMachines: null as ReadonlySet<string> | null, space: false, show, unset: null as ReadonlySet<string> | null });
  if (live.current.tool !== tool) live.current.turned = false;
  live.current.far = far; live.current.floorColor = several ? floorHere?.color ?? null : null;
  /* the building: where this floor stands in it, and the envelope of every floor's hall (what is built and the room round it) */
  live.current.storey = useMemo(() => {
    const at = floorsNow.findIndex((f) => f.shown);
    if (!several || at < 0) return null;
    let w = 0, d = 0;
    for (const f of floorsNow) {
      const ms = f.shown && layout ? layout.machines : f.state?.floor.layout.machines;
      if (!ms?.length) continue;
      const x0 = Math.min(...ms.map((m) => m.x)), y0 = Math.min(...ms.map((m) => m.y)), x1 = Math.max(...ms.map((m) => m.x + m.w)), y1 = Math.max(...ms.map((m) => m.y + m.h));
      w = Math.max(w, x1 - x0 + 2 * ROOM); d = Math.max(d, y1 - y0 + 2 * ROOM);
    }
    return { at, w, d };
  }, [floorsNow, several, layout]);
  live.current.building = building; live.current.tool = tool; live.current.dir = dir; live.current.selection = selection; live.current.lens = layer; live.current.marks = marks; live.current.show = show;
  const fitted = useRef(false);
  /** A floor gone to with its F key: framed once it shows. */
  const fitOn = useRef<string | null>(null);
  /* where the view was on each floor it left: going back to a floor finds it as it was */
  const cams = useRef(new Map<string, { x: number; y: number; z: number }>());
  /* the minimap's pings: told each snapshot as it comes, asked at each frame (minimapPing.ts) */
  const pings = useRef(new MinimapPings());
  /* what building shows: told what each action of this page did to the layout, never a snapshot (buildFx.ts); flat skins only */
  const fx = useRef(new BuildFx());
  const flatSkin = useRef(true);
  flatSkin.current = skin.id !== 'fleex-3d';
  /** Do an action of the page on the layout: the machines it put down warp in, those it took off leave dust. */
  const acted = useCallback((act: () => void) => {
    const before = useFactoryStore.getState().layout;
    act();
    const after = useFactoryStore.getState().layout;
    if (flatSkin.current && before && after && before !== after) fx.current.observe(before.machines, after.machines, performance.now(), lessMotion());
  }, []);
  useToastOffset(262);   // keep toasts clear of the console
  /* Enter: the line to talk to the assistant or a ticket; while it is open, the messages are in its log, not over the floor */
  const [talkOpen, setTalkOpen] = useState(false);

  // Personas, skills and panels feed the station pickers.
  useEffect(() => {
    if (useAgentPersonaStore.getState().personas.length === 0) void useAgentPersonaStore.getState().loadPersonas();
    if (useSkillStore.getState().skills.length === 0) void useSkillStore.getState().loadSkills();
    if (usePanelStore.getState().panels.length === 0) void usePanelStore.getState().loadPanels();
  }, []);

  // Is the window the one in front, and when was someone last at the page: the draw loop and the poll pace themselves on it.
  const focused = useRef(typeof document === 'undefined' || document.hasFocus());
  const wokeAt = useRef(performance.now());
  /* a frame is owed now, whatever the pace: something changed that the loop would otherwise see at its next turn only */
  const owed = useRef(true);
  /* the draw loop's own: come back now instead of at the end of its wait (set by the loop) */
  const hurry = useRef<() => void>(() => {});
  useEffect(() => {
    const wake = () => { wokeAt.current = performance.now(); hurry.current(); };
    const onFocus = () => { focused.current = true; wake(); }, onBlur = () => { focused.current = false; };
    for (const e of WAKE_EVENTS) window.addEventListener(e, wake, { passive: true, capture: true });
    window.addEventListener('focus', onFocus); window.addEventListener('blur', onBlur);
    /*
     * A stopped floor is drawn twice a second: what changes on it is drawn at once, and that frame says
     * whether something moves now. One frame, not a moment at full rate: when the floor is polled, a snapshot comes
     * every 600 ms whether or not anything changed.
     */
    /* what the floor holds as the page opens is the reference: what waits there already does not ping */
    const opened = useFactoryStore.getState().snapshot;
    if (opened) pings.current.observe(opened.floor.id, opened.tickets, performance.now());
    const unsub = useFactoryStore.subscribe((s, was) => {
      /* a ticket that starts to wait pings on the minimap; a snapshot gone (another floor, read again) makes the next one the reference */
      if (s.snapshot !== was.snapshot) {
        if (s.snapshot) pings.current.observe(s.snapshot.floor.id, s.snapshot.tickets, s.receivedAt);
        else pings.current.reset();
      }
      /* another floor is shown: the view of the one left is kept for when it is come back to; a floor seen for the first time is framed */
      if (s.floorId !== was.floorId) {
        fx.current.reset();
        const v = viewRef.current;
        if (v && was.floorId) cams.current.set(was.floorId, { ...v.cam });
        const kept = s.floorId ? cams.current.get(s.floorId) : undefined;
        /* gone to with its F key: framed whole, wherever the view was left on it */
        if (fitOn.current && fitOn.current === s.floorId) { fitOn.current = null; fitted.current = false; }
        else if (v && kept) { v.cam.x = kept.x; v.cam.y = kept.y; v.cam.z = kept.z; } else if (was.floorId) fitted.current = false;
      }
      if (s.snapshot !== was.snapshot || s.layout !== was.layout || s.stats !== was.stats || s.exitShelves !== was.exitShelves || s.floors !== was.floors || s.floorStates !== was.floorStates) { owed.current = true; hurry.current(); }
    });
    return () => {
      for (const e of WAKE_EVENTS) window.removeEventListener(e, wake, { capture: true });
      window.removeEventListener('focus', onFocus); window.removeEventListener('blur', onBlur); unsub();
    };
  }, []);

  // Keep the floor live while the page is open (factoryLive.ts): pushed over the WS, polled when it is down.
  useEffect(() => watchFactory(() => (focused.current ? POLL_MS : POLL_BACKGROUND_MS)), []);

  // What the floor did: loaded with the page, then kept fresh while it stays open.
  useEffect(() => {
    void useFactoryStore.getState().loadStats();
    const id = window.setInterval(() => { if (!document.hidden) void useFactoryStore.getState().loadStats(); }, STATS_EVERY_MS);
    return () => window.clearInterval(id);
  }, []);

  const boardName = useCallback((id: string) => useTicketStore.getState().boards.find((b) => b.id === id)?.name ?? 'a board', []);
  const modelOf = useCallback((m: StationSpec) => stationModel(m, { personas: useAgentPersonaStore.getState().personas, skills: useSkillStore.getState().skills, panels: usePanelStore.getState().panels }), []);
  /* the same set for the same selection, frame after frame: the view keeps its picture while its state is the same */
  const tally = useRef(new LaneTally());
  const picked = useRef<{ of: readonly string[]; set: ReadonlySet<string> } | null>(null);
  const pickedSet = useCallback((ids: readonly string[]): ReadonlySet<string> => {
    if (picked.current?.of !== ids) picked.current = { of: ids, set: new Set(ids) };
    return picked.current.set;
  }, []);
  const viewState = useCallback((): ViewState | null => {
    const s = useFactoryStore.getState(), l = live.current;
    if (!s.snapshot || !s.layout) return null;
    tally.current.note(s.snapshot.tickets, s.snapshot.serverTime);
    const ringing = pings.current.active(performance.now(), lessMotion()), building = fx.current.active(performance.now());
    return {
      layout: s.layout, tickets: s.snapshot.tickets, arms: new Map(s.snapshot.arms.map((a) => [a.id, { p: a.p, state: a.state ?? 'rest' }])),
      /* stopped, an arm stays where the server last had it */
      halted: s.snapshot.floor.settings.halted === true, armAge: s.snapshot.floor.settings.halted ? 0 : (performance.now() - s.receivedAt) / 1000, pace: paceOf(s.snapshot), boardName, modelOf,
      selMachine: l.selection && 'machine' in l.selection ? l.selection.machine : null, selMany: l.selection && 'machines' in l.selection ? l.selection.machines : NONE, marquee: l.marquee, selTicket: l.selection && 'ticket' in l.selection ? l.selection.ticket : null,
      selTickets: l.selection && 'tickets' in l.selection ? pickedSet(l.selection.tickets) : null, pickTickets: l.pick, pickMachines: l.pickMachines,
      hoverMachine: l.hover, hoverPin: l.hoverPin, hoverLamp: l.hoverLamp, edit: l.building, ghost: l.ghost, drag: l.drag, lens: l.building ? null : l.lens,
      /* an area selected shows its handles, in build mode only (out of it, it is decor) */
      areaSel: l.building && l.selection && 'machine' in l.selection && s.layout.machines.some((m) => m.id === (l.selection as { machine: string }).machine && m.kind === 'area') ? l.selection.machine : null,
      areaGhost: l.building ? l.areaGhost : null,
      hoverLock: l.building && l.tool === 'select' ? l.hoverLock : null,
      /* a machine selected alone that can be resized shows its handles, in build mode with the pointer in hand */
      resizeSel: l.building && l.tool === 'select' && l.selection && 'machine' in l.selection ? (() => { const id = (l.selection as { machine: string }).machine, m = s.layout.machines.find((q) => q.id === id); return m && resizable(m) ? id : null; })() : null,
      dim: l.marks.dim, found: l.marks.found, named: l.marks.named, pings: ringing.size ? ringing : null, fx: building.length ? building : null,
      allNames: l.show.names, armTags: l.show.arms, numbers: l.show.numbers, grid: l.show.grid,
      lanesOf: (id) => tally.current.counts(id, s.week),
      exits: s.stats?.exits ?? null, exitDays: s.stats?.days, exitsAt: s.stats?.until, shelves: s.exitShelves, now: s.snapshot.serverTime,
      intakes: s.snapshot.intakes ?? null, schedulers: s.snapshot.schedulers ?? null, lots: s.snapshot.lots ?? null, zones: s.snapshot.zones ?? null,
      webhooks: s.snapshot.webhooks ?? null,
      githubIntakes: s.snapshot.githubIntakes ?? null,
      unset: l.unset,
      far: l.far, floorColor: l.floorColor, storey: l.storey,
    };
  }, [boardName, modelOf, pickedSet]);

  // The draw loop.
  useEffect(() => {
    const cv = canvasRef.current; if (!cv) return;
    const v = new FactoryView(cv, skinRef.current()); viewRef.current = v; setView(v);
    /* for whoever measures, from the console: `__factoryView.tally` counts the frames painted each way */
    if (import.meta.env.DEV) (window as unknown as { __factoryView?: FactoryView }).__factoryView = v;
    let raf = 0, timer = 0, last = performance.now(), miniAt = 0, rang = false, camWas = '';
    owed.current = true;
    /*
     * The next look at the floor: at the next animation frame when it is due by then (at full rate); otherwise after
     * a wait that ends just before it is due, so that one animation frame is asked for each frame drawn. Asking for
     * one at every refresh of the screen to find that it is too early is not free: each has the page run a whole
     * frame of its own (styles, layout, commit), 120 times a second on a fast screen for 30 frames drawn, and
     * measured on a real floor that was most of what the page's process spent.
     */
    const again = (wait: number) => {
      if (wait <= SOON_MS) { raf = requestAnimationFrame(frame); return; }
      timer = window.setTimeout(() => { timer = 0; raf = requestAnimationFrame(frame); }, wait - EARLY_MS);
    };
    hurry.current = () => { if (!timer) return; window.clearTimeout(timer); timer = 0; raf = requestAnimationFrame(frame); };
    const frame = (ts: number) => {
      /* drawn only as often as what is going on calls for (frameRate.ts): never more than 60 a second */
      const gap = () => { const snap = useFactoryStore.getState().snapshot; return frameGap({ sinceWake: performance.now() - wokeAt.current, focused: focused.current, running: !!snap && snap.floor.settings.halted !== true, moving: v.moving || !!live.current.marquee, pinging: rang || pings.current.busy(performance.now(), lessMotion()) }); };
      const wait = gap() - (ts - last);
      /* a hair early is due: the next refresh of the screen would be later than asked */
      if (wait > EARLY_MS / 2 && !owed.current) { again(wait); return; }
      owed.current = false;
      const dt = Math.min(MAX_STEP_S, Math.max(0, (ts - last) / 1000)); last = ts;
      const st = viewState();
      if (st) {
        if (!fitted.current) { v.fit(st.layout, false, frameRoom.current); fitted.current = true; }
        v.draw(st, dt);
        /* the view moved (a drag, the wheel, the keys, the edge, a flight): a zone's inventory no longer sits under its zone */
        const cam = `${v.cam.x},${v.cam.y},${v.cam.z},${v.cam.yaw},${v.cam.tilt},${v.eye ? 1 : 0}`;
        if (cam !== camWas) { camWas = cam; zoneInvRef.current?.close(); }
        /* the arrows at the edge follow what was just drawn: no frame of their own */
        edgeNow.current();
        /* a picture kept shows nothing new: the minimap, painted whole each time, is then given a second; but at every
           frame while a ping runs on it, and once more as the last one ends, so that its rings go with it */
        const ringing = !!st.pings, every = ringing || rang ? 0 : v.painted === 'kept' ? MINIMAP_KEPT_MS : MINIMAP_EVERY_MS;
        if (ts - miniAt > every && miniRef.current) { miniAt = ts; v.minimap(miniRef.current, st); rang = ringing; }
      }
      /* what was just drawn says how soon the next one is due */
      again(gap());
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.clearTimeout(timer); hurry.current = () => {}; };
  }, [viewState]);

  const commit = useCallback((next: FactoryLayout | null) => { if (next) acted(() => void useFactoryStore.getState().setLayout(next)); else toast.warning('No room here'); }, [acted]);
  const removeMachine = useCallback((id: string) => {
    const l = useFactoryStore.getState().layout; if (!l) return;
    commit(erase(l, id)); setSelection((s) => (s && 'machine' in s && s.machine === id ? null : s));
  }, [commit]);
  const patchMachine = useCallback((id: string, patch: Partial<MachineSpec>) => {
    const l = useFactoryStore.getState().layout; if (!l) return;
    const m = l.machines.find((q) => q.id === id); if (!m) return;
    if (('w' in patch || 'h' in patch) && !canPlace(l, { x: m.x, y: m.y, w: patch.w ?? m.w, h: patch.h ?? m.h }, id)) { toast.warning('No room to resize here'); return; }
    // One Inbound zone per floor: ticking it on a zone takes it off the others.
    const base = 'inbound' in patch && patch.inbound ? { ...l, machines: l.machines.map((q) => (q.kind === 'zone' && q.id !== id && q.inbound ? { ...q, inbound: false } : q)) } : l;
    commit(update(base, id, patch));
  }, [commit]);

  /** Whether several tickets can be dropped together on a target: only where there is room for many. */
  const groupTarget = (v: FactoryView, target: Target): boolean => {
    const m = target.machineId ? v.machine(target.machineId) : null;
    return !!m && (m.kind === 'zone' || m.kind === 'station' || m.kind === 'exit');
  };
  /* put down on an exit, a ticket leaves at once: the exit counts it as it goes, not at the next stats */
  const handOver = (v: FactoryView, ticketId: string, target: Target): void => {
    const m = target.machineId ? v.machine(target.machineId) : null;
    if (m?.kind === 'exit') v.handOver(ticketId, m.id);
  };
  const dropTarget = (v: FactoryView, wx: number, wy: number): Drop => dropAt(v, useFactoryStore.getState().snapshot?.tickets ?? [], wx, wy, live.current.far);

  // ---------- pointer ----------
  const press = useRef<Press>(null);
  const moved = useRef(0);
  const lastPt = useRef({ x: 0, y: 0 });
  const local = (e: React.PointerEvent | React.WheelEvent | React.MouseEvent) => { const r = canvasRef.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  /*
   * The way what is in hand faces: an arm reads it from what is round it (`armFacing`: from the station, the zone or
   * the belt that gives, away from it), until it is turned by hand; the rest faces the way chosen.
   */
  const handDir = (l: FactoryLayout, t: Tool, x: number, y: number): Dir => ((t === 'arm' || t === 'fastarm') && !live.current.turned ? armFacing(l, x, y, live.current.dir) : live.current.dir);
  /* a quarter turn of what is in hand, from the way it is shown: then it stays as turned until it is put down */
  const turnInHand = () => { const next = ((live.current.shownDir + 1) % 4) as Dir; live.current.turned = true; live.current.dir = next; live.current.shownDir = next; setDir(next); };
  const ghostAt = (v: FactoryView, wx: number, wy: number): Ghost | null => {
    const l = useFactoryStore.getState().layout, t = live.current.tool;
    if (!live.current.building || t === 'select' || !l) return null;
    const x = Math.floor(wx), y = Math.floor(wy);
    if (t === 'erase') { const m = machineAt(l, x, y); return { cells: [m ?? { x, y, w: 1, h: 1 }], ok: true, erase: true }; }
    if (t === 'paste') {
      if (!clipboard) return null;
      const cells = clipAt(clipboard, x, y).map((m) => ({ x: m.x, y: m.y, w: m.w, h: m.h, dir: m.kind === 'belt' || m.kind === 'arm' ? m.dir : undefined }));
      return { cells, ok: canPaste(l, clipboard, x, y), text: cells.length > 1 ? `Paste ${cells.length} machines` : 'Paste' };
    }
    if (t === 'set' || t === 'toll') return { cells: [{ x, y, w: 1, h: 1 }], ok: !!gantryAt(l, x, y, live.current.dir, t === 'toll'), text: t === 'toll' ? 'Toll' : 'Set gantry' };
    const spec = specFor(t, x, y, handDir(l, t, x, y)); if (!spec) return null;
    if (spec.kind === 'arm' || spec.kind === 'belt') live.current.shownDir = spec.dir;
    return { cells: [{ x: spec.x, y: spec.y, w: spec.w, h: spec.h, dir: spec.kind === 'belt' || spec.kind === 'arm' ? spec.dir : undefined, arm: spec.kind === 'arm' }], ok: canPlace(l, spec) };
  };

  /**
   * In build mode, what a press on an area takes hold of: one of its handles, which every area shows (the selected
   * one's first), or its name, to move it. Nothing else of an area answers a click: the floor inside it is the floor,
   * where a click clears the selection.
   */
  const grabArea = (v: FactoryView, wx: number, wy: number): Press => {
    const l = useFactoryStore.getState().layout; if (!l) return null;
    /* the handles of the machine selected come first: they show on it only */
    const sel0 = live.current.selection, own = sel0 && 'machine' in sel0 ? l.machines.find((m) => m.id === sel0.machine) : null;
    if (own && resizable(own)) { const h = handleAt(own, wx, wy, Math.max(0.2, 8 / v.cam.z)); if (h) return { kind: 'machine-resize', id: own.id, h }; }
    const areas = areasOf(l.machines), sel = live.current.selection;
    const grip = handleOfAny(areas, sel && 'machine' in sel ? sel.machine : null, wx, wy, Math.max(0.2, 8 / v.cam.z));
    if (grip) return { kind: 'area-resize', id: grip.area.id, h: grip.h };
    const named = nameAt(areas, wx, wy);
    return named ? { kind: 'area-move', id: named.id, ax: wx, ay: wy, from: named } : null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const v = viewRef.current, st = viewState(); if (!v || !st) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e), w = v.toWorld(p.x, p.y), tx = Math.floor(w.x), ty = Math.floor(w.y);
    /* a right click turns what is in hand, a quarter turn, and puts nothing down (anywhere else it moves the view) */
    if (e.button === 2 && live.current.building && ['arm', 'fastarm', 'belt', 'fastbelt', 'set', 'toll'].includes(live.current.tool)) {
      press.current = null; turnInHand(); live.current.ghost = ghostAt(v, w.x, w.y);
      return;
    }
    moved.current = 0; lastPt.current = p; press.current = null; tipRef.current?.hide(); lampTipRef.current?.hide(); zoneInvRef.current?.close();
    /* seen through a camera, the right button (or Alt with the left) turns the view round the floor */
    if (v.eye && (e.button === 2 || (e.button === 0 && e.altKey && !live.current.building))) { press.current = { kind: 'orbit' }; e.currentTarget.style.cursor = 'grabbing'; return; }
    /* right or middle button, or Space held: move the view, whatever the tool */
    if (e.button !== 0 || live.current.space) { press.current = { kind: 'pan' }; e.currentTarget.style.cursor = 'grabbing'; return; }
    if (live.current.building) {
      const t = live.current.tool;
      if (t === 'belt' || t === 'fastbelt') { store.beginEdit(); press.current = { kind: 'paint', last: { x: tx, y: ty }, did: false, draft: st.layout, fast: t === 'fastbelt' }; }
      else if (t === 'erase') { store.beginEdit(); const m = machineAt(st.layout, tx, ty); const draft = m ? erase(st.layout, m.id) : st.layout; acted(() => store.previewLayout(draft)); press.current = { kind: 'erase', draft }; }
      else if (t === 'area') { const r = spanOf(w.x, w.y, w.x, w.y); live.current.areaGhost = { ...r, ok: fits(r, areasOf(st.layout.machines), 'nest') }; press.current = { kind: 'area-draw', ax: w.x, ay: w.y }; }
      else if (t === 'select') {
        const hit = v.pick(p.x, p.y, st, false), m = hit && 'machineId' in hit ? v.machine(hit.machineId) : null, area = grabArea(v, w.x, w.y);
        /* an area's handles first, then what stands on the floor, then an area's name, which moves it */
        /* a handle, or a name, selects its area at once: a click on it is enough. With Shift a name is clicked as a machine
           is (the area joins the selection or leaves it, on release); the name of an area selected among others lifts the group */
        const lock = area?.kind === 'machine-resize' ? null : lockAt(st.layout.machines, w.x, w.y, Math.max(0.04, 4 / v.cam.z));
        if (area?.kind === 'machine-resize') press.current = area;
        /* a zone's padlock answers before the zone does: a click on it turns it */
        else if (lock) press.current = { kind: 'lock', id: lock.id };
        else if (area?.kind === 'area-resize' || (area?.kind === 'area-move' && !m)) {
          const grip = area.kind === 'area-move' ? areaGrip(live.current.selection, area.id, e.shiftKey) : 'alone';
          if (grip === 'group') press.current = { kind: 'machine', id: area.id, sx: tx, sy: ty, dragging: false, group: machineIds(live.current.selection) };
          else { press.current = area; if (grip === 'alone') setSelection({ machine: area.id }); }
        }
        else if (m) { const sel = live.current.selection, group = sel && 'machines' in sel && sel.machines.includes(m.id) ? sel.machines : [m.id]; press.current = { kind: 'machine', id: m.id, sx: tx, sy: ty, dragging: false, group }; }
        else press.current = { kind: 'marquee', x0: w.x, y0: w.y };
      } else press.current = { kind: 'place' };
    } else {
      const hit = v.pick(p.x, p.y, st, true);
      if (hit && 'ticketId' in hit) {
        /* one of several tickets selected together: they are all in hand */
        const sel = live.current.selection, group = hit.group ?? (!hit.fanned && sel && 'tickets' in sel && sel.tickets.includes(hit.ticketId) ? sel.tickets : [hit.ticketId]);
        press.current = { kind: 'ticket', id: hit.ticketId, dragging: false, group, pin: hit.pin };
      } else if (!(hit && 'lamp' in hit)) press.current = { kind: 'pick', x0: w.x, y0: w.y };   // anywhere else, a drag is a frame that takes tickets
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const v = viewRef.current, st = viewState(); if (!v || !st) return;
    const p = local(e), w = v.toWorld(p.x, p.y), tx = Math.floor(w.x), ty = Math.floor(w.y), pr = press.current;
    if (e.buttons === 0) {
      const hit = v.pick(p.x, p.y, st, !live.current.building);
      live.current.hover = hit && 'machineId' in hit ? hit.machineId : null;
      live.current.hoverLamp = hit && 'lamp' in hit ? hit.lamp : null;
      live.current.hoverPin = hit && 'ticketId' in hit ? hit.pin ?? null : null;
      live.current.ghost = ghostAt(v, w.x, w.y);
      /* a ticket says what it is as soon as the pointer is over it, and so does a machine's light */
      /* a pin of several lists its tickets on the floor itself */
      if (hit && 'ticketId' in hit && !hit.pin) tipRef.current?.show(hit.ticketId, p.x, p.y); else tipRef.current?.hide();
      /* a zone rested on lists what it holds, out of build mode; a token lying in it is still the zone */
      const zone = live.current.building ? null : zoneUnder(v, st, hit);
      zoneInvRef.current?.hover(zone?.id ?? null, zone ? () => zoneRect(v, zone) : null);
      /* a token of an exit's shelf says what left by it, and when */
      if (hit && 'lamp' in hit) lampTipRef.current?.show(hit.lamp, p.x, p.y); else if (hit && 'shelf' in hit && hit.shelf) lampTipRef.current?.showShelf(hit.shelf, p.x, p.y); else lampTipRef.current?.hide();
      const grab = live.current.building && live.current.tool === 'select' ? grabArea(v, w.x, w.y) : null;
      const lock = live.current.building && live.current.tool === 'select' && grab?.kind !== 'machine-resize' ? lockAt(st.layout.machines, w.x, w.y, Math.max(0.04, 4 / v.cam.z)) : null;
      live.current.hoverLock = lock?.id ?? null;
      e.currentTarget.title = lock ? lockHint(lock) : '';
      e.currentTarget.style.cursor = live.current.space ? 'grab' : lock ? 'pointer' : grab?.kind === 'area-resize' || grab?.kind === 'machine-resize' ? HANDLE_CURSOR[grab.h] : grab?.kind === 'area-move' && !hit ? 'move' : hit && 'lamp' in hit ? 'pointer' : '';
      return;
    }
    const dx = p.x - lastPt.current.x, dy = p.y - lastPt.current.y; moved.current += Math.abs(dx) + Math.abs(dy); lastPt.current = p;
    if (pr?.kind === 'paint') {
      if (tx !== pr.last.x || ty !== pr.last.y) { const r = paintBelts(pr.draft, pr.last, { x: tx, y: ty }, pr.fast); pr.draft = r.layout; pr.last = { x: tx, y: ty }; pr.did = true; if (r.dir != null) setDir(r.dir); const d = pr.draft; acted(() => store.previewLayout(d)); }
    } else if (pr?.kind === 'erase') {
      const m = machineAt(pr.draft, tx, ty); if (m) { const d = erase(pr.draft, m.id); pr.draft = d; acted(() => store.previewLayout(d)); }
    } else if (pr?.kind === 'machine') {
      if (moved.current > 5) {
        pr.dragging = true;
        const ids = new Set(pr.group), ox = tx - pr.sx, oy = ty - pr.sy, cells = st.layout.machines.filter((m) => ids.has(m.id)).map((m) => ({ x: m.x + ox, y: m.y + oy, w: m.w, h: m.h }));
        live.current.ghost = { cells, ok: !!moveMany(st.layout, ids, ox, oy), text: pr.group.length > 1 ? `Move ${pr.group.length} machines` : 'Move' };
      }
    } else if (pr?.kind === 'area-draw' || pr?.kind === 'area-resize' || pr?.kind === 'area-move') {
      /* the area as it would be let go now, and whether it may be there */
      const areas = areasOf(st.layout.machines), was = pr.kind === 'area-draw' ? null : areas.find((a) => a.id === pr.id);
      if (pr.kind !== 'area-draw' && !was) return;
      if (pr.kind === 'area-move' && moved.current <= 5) return;
      const r = pr.kind === 'area-draw' ? spanOf(pr.ax, pr.ay, w.x, w.y) : pr.kind === 'area-resize' ? resize(was!, pr.h, w.x, w.y) : movedArea(pr.from, w.x - pr.ax, w.y - pr.ay);
      live.current.areaGhost = { ...r, ok: fits(r, areas.filter((a) => a.id !== was?.id), 'nest') };
    } else if (pr?.kind === 'machine-resize') {
      /* the machine as it would be let go now (a station at the size of its list nearest the drag), and whether it fits */
      const m = st.layout.machines.find((q) => q.id === pr.id), r = m ? resizedMachine(m, pr.h, w.x, w.y) : null;
      live.current.areaGhost = r ? { ...r, ok: canPlace(st.layout, r, pr.id) } : null;
    } else if (pr?.kind === 'marquee') {
      /* the machines it would take are ringed at once, and the pointer says how many */
      const frame = { x0: pr.x0, y0: pr.y0, x1: w.x, y1: w.y }, t = marqueeTally(frame, { layout: st.layout });
      live.current.marquee = { ...frame, tally: t.label }; live.current.pickMachines = new Set(t.machines);
    } else if (pr?.kind === 'pick') {
      /* the frame, and the tickets it would take if it were let go now: they show it at once */
      if (moved.current > 5) {
        const frame = { x0: pr.x0, y0: pr.y0, x1: w.x, y1: w.y };
        const t = marqueeTally(frame, { places: v.ticketPlaces() });
        live.current.marquee = { ...frame, tally: t.label }; live.current.pick = new Set(t.tickets);
      }
    } else if (pr?.kind === 'ticket') {
      if (moved.current > 5) {
        pr.dragging = true;
        const d = dropTarget(v, w.x, w.y), many = pr.group.length > 1, box = many && groupTarget(v, d.target);
        live.current.drag = { ticketId: pr.id, x: w.x, y: w.y, ok: many ? !!box : d.ok, text: many ? (box ? `${pr.group.length} tickets: ${d.text}` : `${pr.group.length} tickets go together into a zone, a station or an exit`) : d.text };
      }
    } else if (pr?.kind === 'pan') v.pan(dx, dy);
    else if (pr?.kind === 'orbit') v.orbit(-dx * ORBIT_RAD_PX, dy * ORBIT_RAD_PX);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const v = viewRef.current, st = viewState(), pr = press.current; press.current = null;
    if (!v || !st) return;
    const p = local(e), w = v.toWorld(p.x, p.y), tx = Math.floor(w.x), ty = Math.floor(w.y), click = moved.current <= 5;
    if (pr?.kind === 'pick') { live.current.marquee = null; live.current.pick = null; }
    if (pr?.kind === 'pan') { e.currentTarget.style.cursor = live.current.space ? 'grab' : ''; return; }
    if (pr?.kind === 'paint') {
      /* a click lays one tile, or re-aims the belt that is there; on a belt of the other speed, it only changes its speed */
      const there = machineAt(pr.draft, tx, ty);
      const final = pr.did || !click ? pr.draft
        : there?.kind === 'belt' && !!there.fast !== pr.fast ? setBelt(pr.draft, tx, ty, there.dir, pr.fast)
        : place(pr.draft, specFor(pr.fast ? 'fastbelt' : 'belt', tx, ty, live.current.dir)!) ?? pr.draft;
      acted(() => void store.setLayout(final).finally(() => store.endEdit()));
    } else if (pr?.kind === 'erase') { const d = pr.draft; acted(() => void store.setLayout(d).finally(() => store.endEdit())); }
    else if (pr?.kind === 'machine') {
      const g = live.current.ghost; live.current.ghost = null;
      if (pr.dragging && g) { if (g.ok) commit(moveMany(st.layout, new Set(pr.group), tx - pr.sx, ty - pr.sy)); else toast.warning('No room here'); }
      /* Shift adds the machine to what is selected, or takes it out; a drag moved it and leaves the selection alone */
      if (!pr.dragging && e.shiftKey) setSelection(machinesSel(addTo(machineIds(live.current.selection), [pr.id], true, true)));
      else if (!pr.dragging || pr.group.length === 1) setSelection({ machine: pr.id });
    } else if (pr?.kind === 'area-draw' || pr?.kind === 'area-resize' || pr?.kind === 'area-move') {
      const g = live.current.areaGhost; live.current.areaGhost = null;
      /* a click on a name: Shift adds the area to the selection or takes it out, as for a machine */
      if (pr.kind === 'area-move' && click) { setSelection(e.shiftKey ? machinesSel(addTo(machineIds(live.current.selection), [pr.id], true, true)) : { machine: pr.id }); return; }
      if (!g) return;
      const r = { x: g.x, y: g.y, w: g.w, h: g.h };
      if (!g.ok) { toast.warning(CROSSING); return; }
      if (pr.kind === 'area-draw') {
        const done = laidArea(st.layout, r, newId());
        if (done) { commit(done.layout); setTool('select'); setSelection({ machine: done.area.id }); } else toast.warning(CROSSING);
      } else { const done = shapedArea(st.layout, pr.id, r); if (done) commit(done); else toast.warning(CROSSING); }
    } else if (pr?.kind === 'lock') {
      const z = st.layout.machines.find((q) => q.id === pr.id);
      if (click && z?.kind === 'zone') patchMachine(z.id, { release: toggledRelease(z) });
    } else if (pr?.kind === 'machine-resize') {
      const g = live.current.areaGhost; live.current.areaGhost = null;
      const m = st.layout.machines.find((q) => q.id === pr.id), same = !g || !m || (g.x === m.x && g.y === m.y && g.w === m.w && g.h === m.h);
      if (same) return;
      const next = reshape(st.layout, pr.id, g);
      if (next) commit(next); else toast.warning('No room to resize here');
    } else if (pr?.kind === 'marquee') {
      const q = live.current.marquee; live.current.marquee = null; live.current.pickMachines = null;
      /* a click on the floor clears the selection, inside an area as outside (an area is taken by its name or a handle); a frame takes the areas whose name it touches */
      const ids = q && !click ? marqueeTally(q, { layout: st.layout }).machines : [];
      /* with Shift a frame adds to the selection, and a click on bare floor leaves it as it is */
      setSelection(machinesSel(e.shiftKey ? addTo(machineIds(live.current.selection), ids, true) : ids));
    } else if (pr?.kind === 'place') {
      if (click && live.current.tool === 'paste') {
        const done = clipboard ? pasteAt(st.layout, clipboard, tx, ty) : null;
        if (done) {
          commit(done.layout); setTool('select'); setSelection(done.ids.length > 1 ? { machines: done.ids } : { machine: done.ids[0]! }); live.current.ghost = null;
          /* what was cut is now put down: pasted again, it is a copy */
          if (clipboard?.cut) {
            clipboard = { ...clipboard, cut: false };
            /* its runs came with it: the lenses read them again once the floor is saved */
            const store = useFactoryStore.getState();
            void store.saved().then(() => store.loadStats());
          }
          const r = pendingReport.current; pendingReport.current = null;
          if (r) {
            const to = new Map(r.order.map((id, i) => [id, done.ids[i] ?? id]));
            afterImport(r.total, r.dropped.map((d) => ({ ...d, machineId: to.get(d.machineId) ?? d.machineId })), r.unset);
          }
        }
        else toast.warning('No room to paste here');
      } else if (click && (live.current.tool === 'set' || live.current.tool === 'toll')) {
        /* on the belt that is there, or with a belt of its own */
        const done = gantryAt(st.layout, tx, ty, live.current.dir, live.current.tool === 'toll');
        if (done) { commit(done.layout); setTool('select'); setSelection({ machine: done.id }); live.current.ghost = null; }
        else toast.warning('A gantry goes on a belt, or on bare floor');
      } else if (click) {
        const spec = specFor(live.current.tool, tx, ty, handDir(st.layout, live.current.tool, tx, ty)), next = spec ? place(st.layout, spec) : null;
        commit(next);
        /* the next arm in hand reads its way from where it goes again */
        if (next && spec?.kind === 'arm') live.current.turned = false;
        if (next && spec && spec.kind !== 'arm' && spec.kind !== 'bridge') { setTool('select'); setSelection({ machine: spec.id }); live.current.ghost = null; }
      }
    } else if (pr?.kind === 'ticket') {
      const dr = live.current.drag; live.current.drag = null;
      if (pr.dragging && dr && pr.group.length > 1) {
        /* several tickets in hand go together, one after the other, where there is room for many */
        const d = dropTarget(v, dr.x, dr.y), ids = pr.group;
        if (groupTarget(v, d.target)) { for (const id of ids) v.park(id, dr.x, dr.y); void (async () => { for (const id of ids) { handOver(v, id, d.target); await store.move(id, d.target); v.unpark(id); } })(); }
        else toast.warning('Several tickets go together into a zone, a station or an exit');
        return;
      }
      if (pr.dragging && dr) { const d = dropTarget(v, dr.x, dr.y); if (d.can) { v.park(pr.id, dr.x, dr.y); handOver(v, pr.id, d.target); void store.move(pr.id, d.target).then(() => v.unpark(pr.id)); } else toast.warning(d.text); }
      /* a pin of several clicked: its tickets are selected together, and spread round it to be taken one by one */
      if (!pr.dragging && pr.pin) { setSelection(ticketsSel(e.shiftKey ? addTo(ticketIds(live.current.selection), pr.group, true) : pr.group)); setPeekOpen(false); }
      else if (!pr.dragging && e.shiftKey) { setSelection(ticketsSel(addTo(ticketIds(live.current.selection), [pr.id], true, true))); setPeekOpen(false); }
      else { setSelection({ ticket: pr.id }); setPeekOpen(!pr.dragging); }
    } else if (pr?.kind === 'pick' && !click) {
      const ids = marqueeTally({ x0: pr.x0, y0: pr.y0, x1: w.x, y1: w.y }, { places: v.ticketPlaces() }).tickets;
      setSelection(ticketsSel(e.shiftKey ? addTo(ticketIds(live.current.selection), ids, true) : ids));
      setPeekOpen(false);
    } else if (click) {
      const hit = v.pick(p.x, p.y, st, !live.current.building);
      if (hit && 'lamp' in hit) {
        /* the light of a machine that runs something is its switch; a gate's only speaks */
        const m = v.machine(hit.lamp);
        if (m?.kind === 'station' && RUNS.includes(m.exec)) void store.power(m.id, !!m.off);
      } else if (hit || !e.shiftKey) { setSelection(hit ? ('ticketId' in hit ? { ticket: hit.ticketId } : { machine: hit.machineId }) : null); setPeekOpen(!!hit && 'ticketId' in hit); }
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => { const v = viewRef.current; if (!v) return; zoneInvRef.current?.close(); const p = local(e); v.wheel(p.x, p.y, e.deltaY, e.ctrlKey, e.deltaMode === 1); };
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const v = viewRef.current, st = viewState(); if (!v || !st) return;
    const p = local(e), hit = v.pick(p.x, p.y, st, true), open = openOf(hit);
    if (open && 'ticket' in open) { setOpenTicket(open.ticket); return; }
    /* two quick clicks on a padlock turn it twice: they do not open the zone */
    if (live.current.hoverLock) return;
    /* a machine opens in its popup: its settings, what it holds, what it did. In build mode too, with nothing in hand */
    const m = open && 'machine' in open && (!live.current.building || live.current.tool === 'select') ? v.machine(open.machine) : null;
    /* a desk opens its form out of build mode, which is what it is for; its settings are Edit */
    if (m?.kind === 'desk' && !live.current.building) { setDeskForm({ desk: m }); return; }
    /* an exit opens on what left by it; its settings are a button away there, and in build mode */
    if (m?.kind === 'exit' && !live.current.building) { setExitLog({ machineId: m.id }); return; }
    if (m && hasPopup(m)) { setOpenMachine(m.id); return; }
    /* in build mode, an area opens from its name or one of its handles, as it is selected */
    if (!hit && live.current.building && live.current.tool === 'select') {
      const w = v.toWorld(p.x, p.y), areas = areasOf(st.layout.machines);
      const a = nameAt(areas, w.x, w.y) ?? handleOfAny(areas, null, w.x, w.y, Math.max(0.2, 8 / v.cam.z))?.area ?? null;
      if (a) { setSelection({ machine: a.id }); setOpenMachine(a.id); }
    }
  };

  // ---------- commands and their keys ----------
  const selMachine = selection && 'machine' in selection && layout ? layout.machines.find((m) => m.id === selection.machine) ?? null : null;
  const selMany = useMemo(() => (selection && 'machines' in selection ? selection.machines : []), [selection]);
  /* the ticket selected: on the floor shown, or on another one (selected from Needs you, without going there) */
  const floorStatesNow = store.floorStates;
  /* what every floor holds: the saved selections are the factory's, and say what they hold on any floor */
  const everywhere = useMemo(() => factoryContents(snapshot, floorStatesNow), [snapshot, floorStatesNow]);
  const selFound = useMemo(() => (selection && 'ticket' in selection ? ticketAnywhere(snapshot, floorStatesNow, selection.ticket) : null), [selection, snapshot, floorStatesNow]);
  const selTicket = selFound?.ticket ?? null;
  /* selected on another floor: that floor, and its machines (where the ticket stands, the gate it waits at) */
  const selAway = useMemo(() => {
    if (!selFound || selFound.here) return null;
    const f = floorsNow.find((q) => q.id === selFound.state.floor.id);
    return { ticket: selFound.ticket, machines: selFound.state.floor.layout.machines, floor: f ? tagOf(f) : null };
  }, [selFound, floorsNow]);
  /* several tickets selected together (a frame dragged out of build mode): those of them still on the floor */
  const selTickets = useMemo(() => {
    if (!selection || !('tickets' in selection) || !snapshot) return [];
    const ids = new Set(selection.tickets);
    return snapshot.tickets.filter((t) => ids.has(t.ticketId));
  }, [selection, snapshot]);
  /* the ticket selected on another floor, pointed out on the rail: a click there flies to it (`focusNeed`, through its ref: declared further down) */
  const awayMark = useMemo(() => {
    if (!selFound || selFound.here) return null;
    const id = selFound.ticket.ticketId, info = selFound.ticket.info;
    return { floorId: selFound.state.floor.id, ticket: info && !selFound.ticket.item ? `#${info.displayId}` : info?.title ?? 'the ticket', onGo: () => focusNeedRef.current(id) };
  }, [selFound]);
  const group = useMemo(() => {
    if (!(selTickets.length > 0 && layout)) return null;
    /* all those to release in one same zone: Release asks by which of its arms */
    const zones = new Set(selTickets.filter((t) => t.phase === 'zone' && !t.released).map((t) => t.machineId));
    const [zone] = zones;
    return { ...groupOf(selTickets, layout.machines), ...(zones.size === 1 && zone ? { exits: zoneExits(layout.machines, zone) } : {}) };
  }, [selTickets, layout]);
  const [confirmGive, setConfirmGive] = useState(false);
  /* messages over the floor while one looks at the floor; a window opened over it (a ticket, a machine, a list) gets
     Fleex's usual cards, which sit over it, and the lines come back once it is closed */
  const windowOpen = !!(transferOpen || deskForm || openItem || newItemAt || openTicket || openMachine || exitLog || archived || archivedItem
    || floorOpen || limitsOpen || listOpen || planOpen || importing || importReport || confirmGive || stackOpen || floorEdit);
  useToastSkin(windowOpen ? null : talkOpen ? 'quiet' : 'floor', chromeStyle as Record<string, string | number> | undefined);
  const closeMachine = useCallback(() => { setOpenMachine(null); setOpenTab(null); }, []);
  /* a row of a zone's inventory is its ticket clicked on the floor; its last row (“+N more”) opens the zone */
  const pickFromZone = useCallback((ticketId: string) => { setSelection({ ticket: ticketId }); setPeekOpen(true); }, []);
  const openMachineFromZone = useCallback((id: string) => setOpenMachine(id), []);
  useEffect(() => { if (building) zoneInvRef.current?.close(); }, [building]);
  /* from one machine's popup to another's (a station's arm): the floor's selection follows */
  const openMachineOn = useCallback((id: string) => { setSelection({ machine: id }); setOpenMachine(id); }, []);
  /* select a machine and bring it to the middle of the view */
  const showMachine = useCallback((id: string) => {
    const m = useFactoryStore.getState().layout?.machines.find((q) => q.id === id), v = viewRef.current;
    if (!m) return;
    setSelection({ machine: id });
    if (v) { v.cam.x = m.x + m.w / 2; v.cam.y = m.y + m.h / 2; }
  }, []);
  const transferTo = useCallback((ticketId: string) => { void useFactoryStore.getState().transfer(ticketId, {}); }, []);

  const fit = useCallback(() => { const l = useFactoryStore.getState().layout; if (l && viewRef.current) viewRef.current.fit(l, live.current.building, frameRoom.current); }, []);
  /** Centre the view on a ticket and select it. */
  const goTo = useCallback((ticketId: string) => {
    const v = viewRef.current, p = v?.ticketPos(ticketId);
    if (v && p) { v.cam.x = p.x; v.cam.y = p.y; if (v.cam.z < 22) v.cam.z = 22; }
    setSelection({ ticket: ticketId });
  }, []);
  /* the camera is set moving: the draw loop comes back now, whatever it was waiting for */
  const steerNow = useCallback(() => { owed.current = true; wokeAt.current = performance.now(); hurry.current(); }, []);
  /* the floor drawn now, whatever the loop's pace: a still of it is about to be taken */
  const drawNow = useCallback(() => { const v = viewRef.current, st = viewState(); if (v && st) v.draw(st, 0); }, [viewState]);
  /*
   * The console put away or brought back changes the height of the floor's view at once. The floor is drawn again
   * before the page is painted: left to the loop's own pace, the old picture would be shown squeezed into the new
   * height for a frame or more, and the floor seen to jump and come back.
   */
  const drawRef = useRef(drawNow); drawRef.current = drawNow;
  useLayoutEffect(() => { drawRef.current(); }, [hudHidden]);
  /**
   * The camera taken anywhere in the factory (`voyage.ts`): back from where it is, up or down the floors, down onto
   * what it goes to. The page lends it the view, the floors and the ride between them.
   */
  const floorsRef = useRef(floorsNow); floorsRef.current = floorsNow;
  const voyager = useMemo(() => new Voyager({
    camera: () => viewRef.current,
    shownFloor: () => useFactoryStore.getState().floorId,
    floors: () => floorsRef.current,
    overview: () => { const v = viewRef.current, l = useFactoryStore.getState().layout; return v && l ? v.framing(l, false, frameRoom.current) : null; },
    showFloor: async (id) => {
      setStackOpen(false);
      await useFactoryStore.getState().goToFloor(id);
      const s = useFactoryStore.getState(), v = viewRef.current;
      if (s.floorId !== id || s.snapshot?.floor.id !== id || !s.layout || !v) return false;
      /* standing back over it, as the camera left the floor before: not where it was last left on it */
      const at = v.framing(s.layout, false, frameRoom.current);
      v.cam.x = at.x; v.cam.y = at.y; v.cam.z = at.z; fitted.current = true;
      drawNow();
      return true;
    },
    still: () => (canvasRef.current ? stillOf(canvasRef.current) : null),
    ride: (from, to, passed, dir) => (canvasRef.current ? ride(canvasRef.current, from, to, passed, dir) : Promise.resolve()),
    wake: steerNow,
    frame: () => new Promise((done) => { requestAnimationFrame(() => { drawNow(); done(); }); }),
  }), [steerNow, drawNow]);
  /** The voyage to a ticket on any floor (`focusNeed`, declared further down with what it needs). */
  const focusNeedRef = useRef<(ticketId: string) => void>(() => {});
  /** Where the camera comes down onto a ticket: close, over it, wherever it has gone meanwhile. */
  const closeOn = useCallback((ticketId: string) => () => {
    const v = viewRef.current, p = v?.ticketPos(ticketId);
    return v && p ? { x: p.x, y: p.y, z: Math.max(v.cam.z, CLOSE_UP_Z) } : null;
  }, []);
  /**
   * The portrait of what is selected, clicked: the camera flies to it and comes down onto it. One ticket close up; a
   * machine or several things framed, no closer than a ticket would be. Tickets that move are followed on the way.
   */
  /** Where the camera frames tickets and machines of the floor shown: all of them, no closer than a ticket would be. Tickets that move are followed. */
  const framingOf = useCallback((tickets: readonly string[], machineList: readonly string[]) => (): CamAt | null => {
    const v = viewRef.current, machines = useFactoryStore.getState().layout?.machines ?? [];
    if (!v) return null;
    const boxes = [
      ...tickets.map((id) => { const p = v.ticketPos(id); return p ? { x: p.x - 0.5, y: p.y - 0.5, w: 1, h: 1 } : null; }),
      ...machineList.map((id) => machines.find((q) => q.id === id) ?? null),
    ].filter((b): b is { x: number; y: number; w: number; h: number } => !!b);
    if (!boxes.length) return null;
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
    const z = Math.min(CLOSE_UP_Z, 0.5 * Math.min(v.w / (x1 - x0 + 2), v.h / (y1 - y0 + 2)));
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z };
  }, []);
  const focusSelection = useCallback(() => {
    const v = viewRef.current, sel = live.current.selection;
    if (!v || !sel) return;
    /* a ticket selected on another floor: the whole voyage, up or down the floors */
    if ('ticket' in sel && !useFactoryStore.getState().snapshot?.tickets.some((t) => t.ticketId === sel.ticket)) { focusNeedRef.current(sel.ticket); return; }
    void voyager.go({ at: framingOf(ticketIds(sel), machineIds(sel)) });
  }, [voyager, framingOf]);
  /* what waits for someone: listed top-left, and walked with the left and right arrows */
  /* one list for the whole factory: what waits on another floor is listed with the floor it is on, and going to it goes there */
  const needs = useMemo(() => (several ? needsEverywhere(floorsNow, layout?.machines) : snapshot && layout ? needsOf(snapshot.tickets, layout.machines, snapshot.serverTime) : []), [several, floorsNow, snapshot, layout]);
  const pickNeed = useCallback((ticketId: string) => {
    const s = useFactoryStore.getState();
    /* on another floor: the page goes there, then to the ticket once that floor shows it (the link's way in) */
    if (!s.snapshot?.tickets.some((t) => t.ticketId === ticketId)) { s.requestFocus(ticketId); return; }
    goTo(ticketId); setPeekOpen(true);
  }, [goTo]);
  /* a click on a card of Needs you selects its ticket where it is, on whatever floor: the page stays on the one it shows */
  const selectNeed = useCallback((ticketId: string) => { setSelection({ ticket: ticketId }); setPeekOpen(true); }, []);
  /* a double-click flies there, whatever floor it is on: back, up or down the floors, and down onto it */
  const focusNeed = useCallback((ticketId: string) => {
    const s = useFactoryStore.getState(), here = s.snapshot?.tickets.some((t) => t.ticketId === ticketId);
    const floor = here ? null : floorHolding(floorsRef.current, ticketId)?.id;
    if (!here && !floor) return;
    if (here) { setSelection({ ticket: ticketId }); setPeekOpen(true); }
    void voyager.go({
      floorId: floor, at: closeOn(ticketId),
      onFloor: here ? undefined : () => { setSelection({ ticket: ticketId }); setPeekOpen(true); },
    });
  }, [voyager, closeOn]);
  focusNeedRef.current = focusNeed;
  /*
   * The arrows at the edge of the view: one for each thing selected on the floor shown that is out of the free part
   * of the view (`edgeArrows.ts`), set at each frame drawn. None with the toggle off, every floor at once open, or on
   * the way from one floor to another. Clicked: one ticket, the camera comes down onto it; a machine or a group,
   * framed whole. The selection stays as it is.
   */
  edgeNow.current = () => {
    const v = viewRef.current, el = edgeRef.current, sel = live.current.selection;
    if (!v || !el) return;
    const s = useFactoryStore.getState();
    if (!sel || !live.current.show.arrows || stackOpen || voyager.between || !s.snapshot) { el.show([]); return; }
    const targets: (EdgeTarget & { name: string })[] = [];
    const at = (x: number, y: number) => { const p = v.toScreen(x, y); return { x: p.x, y: p.y, behind: p.d !== undefined && p.d <= 0 }; };
    for (const id of ticketIds(sel)) {
      const p = v.ticketPos(id), t = p ? s.snapshot.tickets.find((q) => q.ticketId === id) : null;
      if (!p || !t) continue;
      targets.push({ id: `t:${id}`, ...at(p.x, p.y), name: t.info ? (t.item ? t.info.title : `#${t.info.displayId} ${t.info.title}`) : 'a ticket' });
    }
    for (const id of machineIds(sel)) {
      const m = s.layout?.machines.find((q) => q.id === id);
      if (!m) continue;
      targets.push({ id: `m:${id}`, ...at(m.x + m.w / 2, m.y + m.h / 2), name: ('name' in m && m.name) || (m.kind === 'label' ? m.text : machineKind(m)) });
    }
    const names = new Map(targets.map((t) => [t.id, t.name]));
    el.show(edgeArrows(targets, v.w, v.h, hudHidden ? null : HUD).map((a): ShownArrow => ({ ...a, key: [...a.ids].sort().join('|'), label: arrowLabel(a.ids.map((id) => names.get(id) ?? '')) })));
  };
  const goArrow = useCallback((ids: string[]) => {
    const tickets = ids.filter((id) => id.startsWith('t:')).map((id) => id.slice(2)), machineList = ids.filter((id) => id.startsWith('m:')).map((id) => id.slice(2));
    void voyager.go({ at: tickets.length === 1 && !machineList.length ? closeOn(tickets[0]!) : framingOf(tickets, machineList) });
  }, [voyager, closeOn, framingOf]);
  /* the floors: go to one (what is being built there is put down first), up, down, a new one */
  /*
   * Going to a floor is a voyage like the one to a ticket: the camera backs away, rides up or down past the floors
   * between (their names and colours go by) and stands over the floor gone to. From the view of every floor at once
   * there is no floor to leave: that one is shown straight away.
   */
  const goToFloor = useCallback((id: string) => {
    const from = useFactoryStore.getState().floorId;
    setStackOpen(false);
    if (id === from) return;
    /* a floor the voyage does not know yet (one just made) is shown straight away too */
    if (stackOpen || !from || !floorsRef.current.some((f) => f.id === id)) { void useFactoryStore.getState().goToFloor(id); return; }
    void voyager.go({ floorId: id, at: () => { const v = viewRef.current, l = useFactoryStore.getState().layout; return v && l ? v.framing(l, false, frameRoom.current) : null; } });
  }, [voyager, stackOpen]);
  const stepFloors = useCallback((dir: 1 | -1) => { const to = stepFloor(floorsNow, dir); if (to) goToFloor(to.id); }, [floorsNow, goToFloor]);
  /* F1 to F12 (desktop app): floor n from the ground, framed whole; the floor shown is framed again */
  const floorByKey = useCallback((n: number) => {
    if (!several) { if (n === 1) fit(); return; }
    const f = floorsNow[n - 1];
    if (!f) return;
    if (f.shown) { setStackOpen(false); fit(); return; }
    fitOn.current = f.id; goToFloor(f.id);
  }, [several, floorsNow, fit, goToFloor]);
  const newFloor = useCallback(async () => {
    const made = await useFactoryStore.getState().createFloor();
    if (!made) return;
    toast.success(`${made.name} added`, { detail: 'It starts empty, with its own Inbound. Rename it and give it a colour in Floor › Edit' });
    goToFloor(made.id);
  }, [goToFloor]);
  /* another floor is shown: nothing of the one left stays selected, in hand or open beside the floor */
  const floorSeen = useRef(floorId);
  useEffect(() => {
    if (floorSeen.current === floorId) return;
    const first = floorSeen.current === null;
    floorSeen.current = floorId;
    if (first) return;
    setSelection(null); setPeekOpen(false); setTool('select'); setPath((p) => (p[0] === 'floors' ? p : [])); setFinder(NO_FINDER);
    setOpenMachine(null); setExitLog(null); setArchived(null); setArchivedItem(null); setFloorOpen(false); setFiltersOpen(false);
    live.current.hover = null; live.current.hoverPin = null; live.current.hoverLamp = null; live.current.hoverLock = null; live.current.ghost = null;
  }, [floorId]);
  /*
   * the ticket selected left for another floor (a teleporter took it, or someone sent it): the page stays where it
   * is, and offers to follow it. Not when the page itself changed floor: nothing is selected then.
   */
  const followFloor = useRef(floorId), followed = useRef(''), seenHere = useRef<string | null>(null);
  useEffect(() => {
    if (followFloor.current !== floorId) { followFloor.current = floorId; seenHere.current = null; return; }
    const id = selection && 'ticket' in selection ? selection.ticket : null;
    if (!id || !snapshot) return;
    if (snapshot.tickets.some((t) => t.ticketId === id)) { seenHere.current = id; return; }
    /* selected on another floor (from Needs you): it stays selected where it is */
    if (seenHere.current !== id) return;
    const there = floorHolding(floorsNow, id);
    if (!there || followed.current === `${id}@${there.id}`) return;
    followed.current = `${id}@${there.id}`;
    const t = there.state?.tickets.find((q) => q.ticketId === id);
    setSelection(null);
    toast.info(`${t?.info ? `#${t.info.displayId}` : 'It'} went to ${there.name}`, { action: { label: 'Follow', onClick: () => useFactoryStore.getState().requestFocus(id) } });
  }, [floorId, selection, snapshot, floorsNow]);
  /*
   * a link to a ticket on the floor (/factory?ticket=<id>, e.g. FleexBar through fleex://): once the floor is drawn,
   * go to it as a need is gone to. Its place is known after a frame or two; past half a second, select it anyway.
   */
  const focus = useFactoryStore((s) => s.focus);
  useEffect(() => {
    if (!focus || !snapshot || !view) return;
    if (!snapshot.tickets.some((t) => t.ticketId === focus)) {
      /* it may be on another floor: the page goes there, and comes back here once that floor is shown */
      if (floorList.length === 0) return;
      const there = floorHolding(floorsNow, focus);
      if (there) { setStackOpen(false); void useFactoryStore.getState().goToFloor(there.id); return; }
      useFactoryStore.getState().requestFocus(null);
      toast.info('That ticket is no longer on the floor');
      return;
    }
    let raf = 0, tries = 0;
    const attempt = () => {
      if (!view.ticketPos(focus) && ++tries < 30) { raf = requestAnimationFrame(attempt); return; }
      useFactoryStore.getState().requestFocus(null);
      pickNeed(focus);
    };
    raf = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(raf);
  }, [focus, snapshot, view, pickNeed, floorList.length, floorsNow]);
  /* who the line talks to besides the assistant: the ticket selected, else the first ticket that needs you */
  /* a ticket as the line names it: its number and title, where it stands, the station it is at */
  const describeTicket = useCallback((ticketId: string): TalkTicket | null => {
    const s = useFactoryStore.getState(), t = s.snapshot?.tickets.find((x) => x.ticketId === ticketId);
    if (!t || t.item) return null;
    const m = t.machineId ? s.layout?.machines.find((q) => q.id === t.machineId) : null;
    const title = t.info?.title ?? '';
    return { ticketId, label: `#${t.info?.displayId ?? '?'}${title ? ` ${title.length > 28 ? `${title.slice(0, 27)}…` : title}` : ''}`, phase: t.phase, note: t.note, station: m && 'name' in m ? m.name || undefined : undefined,
      released: t.released, favorite: t.info ? t.info.favorite : null, canAside: canSetAside(t, m ?? undefined),
      ...(m?.kind === 'zone' && s.layout ? { exits: zoneExits(s.layout.machines, m.id) } : {}), ...(t.released && t.releasedTo ? { releasedTo: t.releasedTo } : {}),
      ...(m?.kind === 'zone' && m.onRelease && m.release !== 'batch' ? { agent: true } : {}), ...(t.releaseRun ? { releaseRun: t.releaseRun.status } : {}) };
  }, []);
  /* who the line talks to besides the assistant: the ticket selected, else the last one that wrote to you, else the first that needs you */
  const talkTicket = useMemo((): TalkTicket | null => {
    const id = selTicket && !selTicket.item ? selTicket.ticketId
      : (talkLog.lastSpoke && snapshot?.tickets.some((t) => t.ticketId === talkLog.lastSpoke!.ticketId) ? talkLog.lastSpoke.ticketId : null)
        ?? needs.find((n) => !n.ticket.item)?.ticket.ticketId ?? null;
    return id ? describeTicket(id) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selTicket?.ticketId, talkOpen, describeTicket]);
  useTicketVoices(snapshot?.tickets ?? NO_TICKETS, describeTicket, setOpenTicket);
  /* the other tickets Tab reaches in the line: every ticket that needs you (items have no thread) */
  const needIds = needs.filter((n) => !n.ticket.item).map((n) => n.ticket.ticketId).join(',');
  const talkOthers = useMemo(() => (needIds ? needIds.split(',').map(describeTicket).filter((t): t is TalkTicket => !!t) : []), [needIds, describeTicket]);
  useTalkReplies(setOpenTicket);
  /* the stations that cannot run yet (no persona, skill or panel, or one this instance does not have; a script with nothing to run) */
  const personas = useAgentPersonaStore((s) => s.personas), skills = useSkillStore((s) => s.skills), panels = usePanelStore((s) => s.panels);
  /* in a factory of several floors: those of every floor, each with the floor it stands on, the floor shown first */
  const unset = useMemo(() => {
    const known = { personas: personas.map((p) => p.name), skills: skills.map((k) => k.commandName), panels: panels.map((p) => p.name) };
    const of = (machines: readonly MachineSpec[], floor?: FloorTag): Unset[] => machines.flatMap((m) => { const gap = setupGap(m, known); return gap ? [{ id: m.id, name: ('name' in m && m.name) || 'Station', gap, floor }] : []; });
    if (!several) return of(layout?.machines ?? []);
    return [...floorsNow].sort((a, b) => Number(b.shown) - Number(a.shown)).flatMap((f) => of(f.shown && layout ? layout.machines : f.state?.floor.layout.machines ?? [], tagOf(f)));
  }, [layout, personas, skills, panels, several, floorsNow]);
  const unsetHere = useMemo(() => { const here = unset.filter((u) => !u.floor || u.floor.id === floorId); return here.length ? new Set(here.map((u) => u.id)) : null; }, [unset, floorId]);
  live.current.unset = unsetHere;
  /* a station of another floor picked in the list: the page goes there, and selects it once that floor is the one shown */
  const wantMachine = useRef<{ id: string; floor: string } | null>(null), shownId = snapshot?.floor.id ?? null;
  const pickUnset = useCallback((id: string) => {
    const u = unset.find((q) => q.id === id), s = useFactoryStore.getState();
    if (u?.floor && u.floor.id !== s.floorId) { wantMachine.current = { id, floor: u.floor.id }; goToFloor(u.floor.id); return; }
    if (live.current.selection && 'machine' in live.current.selection && live.current.selection.machine === id) setOpenMachine(id); else showMachine(id);
  }, [unset, goToFloor, showMachine]);
  useEffect(() => {
    const w = wantMachine.current;
    if (!w || w.floor !== floorId || !layout || shownId !== floorId) return;
    wantMachine.current = null;
    if (layout.machines.some((m) => m.id === w.id)) showMachine(w.id);
  }, [floorId, shownId, layout, showMachine]);
  /* to the next ticket that waits for someone, or the one before, round and round */
  const stepWaiting = useCallback((dir: 1 | -1) => {
    const sel = live.current.selection, next = stepNeed(needs, sel && 'ticket' in sel ? sel.ticket : null, dir);
    if (next) pickNeed(next);
  }, [needs, pickNeed]);

  // The edges of the page move the view: the left one against the app's navigation, the top one under the bar, the right and the bottom ones at the window's.
  const edgeRect = useCallback(() => {
    const root = rootRef.current, cv = canvasRef.current;
    if (!root || !cv) return null;
    const r = root.getBoundingClientRect();
    return { left: r.left, top: cv.getBoundingClientRect().top, right: r.right, bottom: r.bottom };
  }, []);
  const edgeMove = useCallback((dx: number, dy: number) => { wokeAt.current = performance.now(); const v = viewRef.current; if (v) v.pan(-dx, -dy); }, []);
  /* not while the view is being dragged: one hand moves it at a time */
  const edgePaused = useCallback(() => press.current?.kind === 'pan', []);
  useEdgeScroll(rootRef, edgeRect, edgeMove, edgePaused);
  /* the arrows glide the view as the edges do, faster the longer they are held (keyPan.ts) */
  const keyPan = useKeyPan(edgeMove, edgePaused);
  peekFor.current = peekOpen && selTicket && !building ? selTicket.ticketId : null;
  /* where the ticket the card is about stands, counted from the card's top left corner: the card grows out of there */
  const peekOrigin = (): { x: number; y: number } | null => {
    const v = viewRef.current, id = peekFor.current, p = v && id ? v.ticketPos(id) : null;
    if (!v || !p) return null;
    const at = v.toScreen(p.x, p.y), dock = peekDock(hudHidden), right = Number(dock.right), width = Math.min(HUD.right - right, v.w - 16);
    return { x: at.x - (v.w - right - width), y: at.y - Number(dock.top) };
  };
  /* the workbench: a ticket opened over the floor. Moving to another one in it selects that one on the floor too, so the floor is on it when the workbench goes down */
  const openOn = useCallback((ticketId: string) => { setSelection({ ticket: ticketId }); setOpenTicket(ticketId); }, []);
  const closeTicket = useCallback(() => setOpenTicket(null), []);
  /** Enter in the search box: the next ticket found, round and round. */
  const jump = useCallback(() => {
    if (!found?.length) return;
    const t = found[jumpAt.current % found.length]!; jumpAt.current = (jumpAt.current + 1) % found.length;
    goTo(t.ticketId);
  }, [found, goTo]);
  useEffect(() => { jumpAt.current = 0; }, [finder]);

  // ---------- copy, cut, paste (build mode) ----------
  const copy = useCallback((cut: boolean) => {
    const sel = live.current.selection, l = useFactoryStore.getState().layout;
    const ids = sel && 'machines' in sel ? sel.machines : sel && 'machine' in sel ? [sel.machine] : [];
    const clip = l && ids.length ? copyOf(l, new Set(ids)) : null;
    if (!l || !clip) { toast.info('Select one or several machines first'); return; }
    clipboard = cut ? { ...clip, cut: true } : clip; setHasClip(true); pendingReport.current = null;
    if (cut) { commit(eraseMany(l, new Set(ids))); setSelection(null); }
    toast.info(`${clip.machines.length} machine${clip.machines.length === 1 ? '' : 's'} ${cut ? 'cut' : 'copied'}: ${MOD}V, then click where to put ${clip.machines.length === 1 ? 'it' : 'them'}`);
  }, [commit]);
  const paste = useCallback(() => {
    if (!clipboard) { toast.info('Nothing to paste: copy or cut machines first'); return; }
    setSelection(null); setTool('paste');
  }, []);

  /** A plan is put down like anything copied: it follows the pointer until a click says where. */
  const placePlan = useCallback((clip: Clip, name: string, say?: string) => {
    clipboard = clip; setHasClip(true); pendingReport.current = null; setPlanOpen(false); setSelection(null); setTool('paste');
    /* a plan is often wider than what is on screen: step back until it can be seen whole while it is carried */
    const v = viewRef.current;
    if (v) v.cam.z = Math.max(5, Math.min(v.cam.z, 0.7 * Math.min(v.w / clip.w, v.h / clip.h)));
    toast.info(say ?? `Plan “${name}”: click on the floor where it should go. Escape puts it down; ${MOD}V picks it up again.`);
  }, []);

  // ---------- export and import (build mode) ----------
  const downloadFloor = useCallback(() => {
    const l = useFactoryStore.getState().layout; if (!l) return;
    const sel = live.current.selection, ids = sel && 'machines' in sel ? sel.machines : sel && 'machine' in sel ? [sel.machine] : [];
    const file = floorToFile(l, useTicketStore.getState().boards, ids.length ? new Set(ids) : null);
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = floorFileName(); a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    const n = file.layout.machines.length;
    toast.success(`${n} machine${n === 1 ? '' : 's'} exported`);
  }, []);
  /** What this instance has, by name: loaded first when it is not yet, since what is missing is taken off the machines. */
  const knownHere = useCallback(async (): Promise<Known | null> => {
    const P = useAgentPersonaStore.getState(), S = useSkillStore.getState(), Q = usePanelStore.getState();
    await Promise.all([P.loaded || P.loadPersonas(), S.loaded || S.loadSkills(), Q.loaded || Q.loadPanels()]);
    if (!useAgentPersonaStore.getState().loaded || !useSkillStore.getState().loaded || !usePanelStore.getState().loaded) return null;
    const models = await loadModels();
    return {
      personas: useAgentPersonaStore.getState().personas.map((p) => p.name), skills: useSkillStore.getState().skills.map((k) => k.commandName),
      panels: usePanelStore.getState().panels.map((p) => p.name), models: models.fallback ? null : models.models.map((m) => m.id),
      boards: useTicketStore.getState().boards.map((b) => ({ id: b.id, name: b.name })),
    };
  }, []);
  const afterImport = useCallback((total: number, dropped: Dropped[], unsetCount: number) => {
    if (dropped.length || unsetCount) setImportReport({ total, dropped, unset: unsetCount });
    else toast.success(`Floor imported: ${total} machine${total === 1 ? '' : 's'}`);
  }, []);
  const importReplace = useCallback((read: Extract<ReadFloor, { ok: true }>) => {
    const l = useFactoryStore.getState().layout; if (!l) return;
    setImporting(null); setSelection(null); setTool('select');
    /* an import replaces the floor as a load would: nothing warps in, nothing leaves dust (not `commit`) */
    void useFactoryStore.getState().setLayout({ ...l, machines: read.machines });
    window.setTimeout(fit, 0);
    afterImport(read.machines.length, read.dropped, read.machines.filter((m) => setupGap(m)).length);
  }, [fit, afterImport]);
  const importInHand = useCallback((read: Extract<ReadFloor, { ok: true }>) => {
    setImporting(null);
    const ms = read.machines, x0 = Math.min(...ms.map((m) => m.x)), y0 = Math.min(...ms.map((m) => m.y));
    const clip: Clip = { w: Math.max(...ms.map((m) => m.x + m.w)) - x0, h: Math.max(...ms.map((m) => m.y + m.h)) - y0, machines: ms.map((m) => ({ ...m, x: m.x - x0, y: m.y - y0 }) as MachineSpec) };
    placePlan(clip, 'imported', `${ms.length} machine${ms.length === 1 ? '' : 's'} imported: click on the floor where they should go. Escape puts them down; ${MOD}V picks them up again.`);
    pendingReport.current = { order: ms.map((m) => m.id), total: ms.length, dropped: read.dropped, unset: ms.filter((m) => setupGap(m)).length };
  }, [placePlan]);
  const onImportFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = '';
    const l = useFactoryStore.getState().layout;
    if (!f || !l) return;
    const known = await knownHere().catch(() => null);
    if (!known) { toast.error('Could not read the personas, skills and panels of this instance: nothing was imported'); return; }
    const read = readFloor(await f.text(), l.version ?? 1, known);
    if (!read.ok) { toast.error(read.error); return; }
    if (!read.machines.length) { toast.info('This floor has no machines'); return; }
    /* an empty floor (its Inbound zone at most) is replaced without asking */
    if (l.machines.every((m) => m.kind === 'zone' && m.inbound)) importReplace(read);
    else setImporting({ name: f.name, read });
  }, [knownHere, importReplace]);

  // The command card: the menu that fits what is selected and the mode, and the sub-menus opened in it.
  const [path, setPath] = useState<string[]>([]);
  const zoneNext = selMachine?.kind === 'zone' ? snapshot?.tickets.filter((t) => t.machineId === selMachine.id && !t.released).sort((a, b) => a.since.localeCompare(b.since))[0] ?? null : null;
  const gate = selTicket ? (selAway ? selAway.machines : layout?.machines)?.find((q) => q.id === selTicket.machineId) : null;
  /* what the belts and arms of the selection can be made: fast when one of them is not yet, plain when all are */
  const beltSpeed = useMemo<'up' | 'down' | null>(() => {
    const ids = selMany.length > 1 ? new Set(selMany) : selMachine ? new Set([selMachine.id]) : null;
    const movers = ids && layout ? layout.machines.filter((m) => (m.kind === 'belt' || m.kind === 'arm') && ids.has(m.id)) : [];
    return movers.length === 0 ? null : movers.some((m) => (m.kind === 'belt' || m.kind === 'arm') && !m.fast) ? 'up' : 'down';
  }, [selMany, selMachine, layout]);
  /* a Scheduler selected: why Run now cannot start a run, as its popup's button says (null when it can) */
  const schedState = selMachine?.kind === 'scheduler' ? snapshot?.schedulers?.[selMachine.id] ?? null : null;
  const schedRefusal = selMachine?.kind !== 'scheduler' ? null
    : snapshot?.floor.settings.halted ? 'the Factory is halted'
    : schedState?.paused ? 'paused after 3 failures, Resume it first (Edit)'
    : schedState?.gap ? `set it up first (${schedState.gap})` : null;
  const root = useMemo(() => factoryMenu({
    building, tool, dir, mod: MOD, many: selMany.length, undoable: store.undoable > 0, redoable: store.redoable > 0, hasClip,
    ticket: selTicket ? { phase: selTicket.phase, released: selTicket.released, favorite: selTicket.info ? selTicket.info.favorite : null, outcomes: gate?.kind === 'station' ? gate.outcomes : [], canAside: canSetAside(selTicket, gate), ...(selTicket.releaseRun ? { releaseRun: selTicket.releaseRun.status } : {}), ...(selTicket.item ? { item: { url: selTicket.item.url } } : {}), ...(gate?.kind === 'zone' && !selAway && layout ? (() => { const exits = zoneExits(layout.machines, gate.id), picked = selTicket.released && selTicket.releasedTo ? exits.find((e) => e.id === selTicket.releasedTo)?.letter : undefined; return { exits, ...(picked ? { picked } : {}) }; })() : {}) } : null,
    waiting: needs.length, speed: beltSpeed, group,
    floors: { count: Math.max(1, floorsNow.length), up: !!stepFloor(floorsNow, 1), down: !!stepFloor(floorsNow, -1), others: floorsNow.filter((f) => !f.shown).map((f) => ({ id: f.id, label: f.name.length <= 18 ? f.name : `${f.name.slice(0, 17).trimEnd()}…`, name: f.name })) },
    machine: selMachine ? { kind: selMachine.kind, waiting: !!zoneNext, popup: hasPopup(selMachine), tabs: popupTabs(selMachine), ...(selMachine.kind === 'zone' && layout ? { exits: zoneExits(layout.machines, selMachine.id) } : {}), power: selMachine.kind === 'station' && RUNS.includes(selMachine.exec) ? (selMachine.off ? 'off' : 'on') : null, ...(selMachine.kind === 'scheduler' ? { runNow: schedRefusal } : {}), ...(selMachine.kind === 'zone' && selMachine.release === 'batch' ? { lot: lotState(snapshot?.lots?.[selMachine.id], !!selMachine.onRelease) } : {}) } : null,
    act: {
      build: () => { setBuilding(true); setSelection(null); },
      done: () => setBuilding(false),
      intake: () => setTransferOpen(true),
      /* at the desk selected, else at the floor's first desk, else in Inbound */
      newTicket: () => setDeskForm({ desk: selMachine?.kind === 'desk' ? selMachine : layout?.machines.find((m): m is DeskSpec => m.kind === 'desk') ?? null }),
      tickets: () => setListOpen(true),
      plan: () => setPlanOpen(true), paste,
      exportFloor: downloadFloor, importFloor: () => fileRef.current?.click(),
      tool: (t) => setTool((cur) => (cur === t ? 'select' : t)),
      select: () => setTool('select'),
      back: () => { setPath((p) => p.slice(0, -1)); setTool('select'); },
      face: turnInHand,
      undo: () => acted(() => void store.undo()), redo: () => acted(() => void store.redo()),
      copy: () => copy(false), cut: () => copy(true),
      turn: () => { const l = useFactoryStore.getState().layout; if (l && selMachine) commit(rotate(l, selMachine.id)); },
      remove: () => {
        const l = useFactoryStore.getState().layout;
        if (selMany.length > 1) { if (l) commit(eraseMany(l, new Set(selMany))); setSelection(null); }
        else if (selMachine) removeMachine(selMachine.id);
      },
      deselect: () => setSelection(null),
      openTicket: () => { if (selTicket) setOpenTicket(selTicket.ticketId); },
      star: () => {
        /* an item is not a ticket: it has no star */
        if (group) { for (const t of selTickets) if (t.info && !t.item && t.info.favorite === group.starred) void store.star(t.ticketId, !group.starred); }
        else if (selTicket?.info && !selTicket.item) void store.star(selTicket.ticketId, !selTicket.info.favorite);
      },
      /* one ticket leaves at once; several are asked about first */
      openSource: () => { if (selTicket?.item?.url) window.open(selTicket.item.url, '_blank', 'noopener'); },
      archive: () => { if (selTicket?.item) { void store.archiveItem(selTicket.ticketId); setSelection(null); } },
      newItem: () => { if (selMachine?.kind === 'intake') setNewItemAt(selMachine.id); },
      giveBack: () => { if (group) setConfirmGive(true); else if (selTicket) { void store.giveBack(selTicket.ticketId); setSelection(null); } },
      /* asked on the menu's second level (Yes): the tickets deleted for good, one after the other, the items archived */
      deleteTickets: () => {
        const chosen = group ? selTickets : selTicket ? [selTicket] : [];
        if (!chosen.length) return;
        setSelection(null);
        void deleteFromFloor(chosen);
      },
      resolve: (o) => { if (selTicket) void store.resolve(selTicket.ticketId, o); },
      release: (arm) => {
        if (group) { for (const t of selTickets) if (t.phase === 'zone' && !t.released) void store.release(t.ticketId, arm); return; }
        if (!selTicket) return;
        /* its zone's agent is queued or running on it: a Release would change nothing, so say why it does not leave yet */
        if (selTicket.releaseRun && selTicket.releaseRun.status !== 'failed') { toast.info('Its agent is already running', { detail: 'It leaves the zone once the agent is done' }); return; }
        void store.release(selTicket.ticketId, arm);
      },
      releaseRun: (what) => { if (selTicket) void store.releaseRun(selTicket.ticketId, what); },
      retry: () => { if (group) { for (const t of selTickets) if (t.phase === 'failed' || t.phase === 'aside') void store.putBack(t.ticketId); } else if (selTicket) void store.putBack(selTicket.ticketId); },
      setAside: () => {
        if (group) { const byId = new Map((layout?.machines ?? []).map((m) => [m.id, m])); for (const t of selTickets) if (canSetAside(t, t.machineId ? byId.get(t.machineId) : null)) void store.setAside(t.ticketId); }
        else if (selTicket) void store.setAside(selTicket.ticketId);
      },
      putBack: (o) => { if (selTicket) void store.putBack(selTicket.ticketId, o); },
      openMachine: (tab?: string) => { if (selMachine && hasPopup(selMachine)) { setOpenTab(tab ?? null); setOpenMachine(selMachine.id); } },
      power: () => { if (selMachine?.kind === 'station') void store.power(selMachine.id, !!selMachine.off); },
      /* as the popup's Run now: a run beside those running; a refusal (floor limit…) says why, nothing is queued */
      runNow: () => {
        if (selMachine?.kind !== 'scheduler') return;
        const name = selMachine.name || 'Scheduler';
        void factoryApi.runScheduler(selMachine.id).then(
          () => { void store.refresh(); toast.success(`${name}: run started`, { detail: 'Its agent proposes one ticket, born on the dock' }); },
          (err: unknown) => toast.error(err instanceof Error ? err.message : String(err)),
        );
      },
      floor: () => setFloorOpen(true),
      limits: () => setLimitsOpen(true),
      floorsView: () => setStackOpen(true),
      floorUp: () => stepFloors(1), floorDown: () => stepFloors(-1),
      newFloor: () => void newFloor(),
      editFloor: () => { if (floorId) setFloorEdit(floorId); },
      sendTo: (to) => {
        const name = floorsNow.find((f) => f.id === to)?.name ?? 'the other floor';
        if (group) {
          const ids = selTickets.map((t) => t.ticketId);
          setSelection(null);
          void store.sendManyToFloor(ids, to).then((sent) => {
            if (sent === ids.length) toast.info(`${sent} ticket${sent === 1 ? '' : 's'} sent to ${name}`, { detail: sent === 1 ? 'It waits in that floor\'s Inbound' : 'They wait in that floor\'s Inbound' });
            else if (sent > 0) toast.warning(`${sent} of ${ids.length} tickets sent to ${name}`, { detail: 'The floor refused the others' });
          });
          return;
        }
        if (!selTicket) return;
        const ref = selTicket.info ? `#${selTicket.info.displayId}` : 'It', id = selTicket.ticketId;
        setSelection(null);
        void store.sendToFloor(id, to).then((ok) => { if (ok) toast.info(`${ref} sent to ${name}`, { detail: 'It waits in that floor\'s Inbound', action: { label: 'Follow', onClick: () => useFactoryStore.getState().requestFocus(id) } }); });
      },
      viewExit: () => { if (selMachine?.kind === 'exit') setExitLog({ machineId: selMachine.id }); },
      exits: () => setExitLog({ machineId: null }),
      archived: () => setArchived({ intakeId: null }),
      archivedHere: () => { if (selMachine?.kind === 'intake') setArchived({ intakeId: selMachine.id }); },
      next: () => stepWaiting(1),
      speed: () => { const l = useFactoryStore.getState().layout; if (l && beltSpeed) commit(setSpeed(l, new Set(selMany.length > 1 ? selMany : selMachine ? [selMachine.id] : []), beltSpeed === 'up')); },
      releaseNext: () => { if (zoneNext) void store.release(zoneNext.ticketId); },
      formLot: () => { if (selMachine?.kind === 'zone') void store.lot(selMachine.id, 'form'); },
      releaseAll: (arm) => { if (selMachine?.kind === 'zone') for (const t of useFactoryStore.getState().snapshot?.tickets ?? []) if (t.machineId === selMachine.id && t.phase === 'zone' && !t.released) void store.release(t.ticketId, arm); },
    },
  }), [building, tool, dir, selMany, selTicket, selAway, selMachine, gate, zoneNext, hasClip, store, paste, copy, commit, removeMachine, needs.length, stepWaiting, beltSpeed, group, selTickets, layout, downloadFloor, schedRefusal, floorsNow, floorId, stepFloors, newFloor]);
  const card = useMemo(() => menuAt(root, path), [root, path]);
  /* a sub-menu belongs to what was on screen when it was opened: selecting something, or leaving build mode, closes it */
  const selKind = selection ? Object.keys(selection)[0] : '';
  /* but for the Floor menu opened from the floor's plate, which clears the selection to get to it */
  const keepPath = useRef(false);
  useEffect(() => { if (keepPath.current) { keepPath.current = false; return; } setPath([]); }, [building, selKind]);
  /* out of build mode an area is decor: it does not stay selected, alone or among others */
  useEffect(() => { if (!building && layout) { const next = outOfBuild(selection, layout.machines); if (next !== selection) setSelection(next); } }, [building, selection, layout]);
  /* where the card is, from the floor down: Factory › Build › Move */
  const trail = useMemo(() => [...(root.title === 'Factory' ? [] : ['Factory']), ...(building && root.title !== 'Build' ? ['Build'] : []), ...card.titles], [root.title, building, card.titles]);
  const runCommand = useCallback((c: Command) => {
    if (c.disabled) return;
    c.run?.();
    if (c.menu) setPath([...card.path, c.id]);
  }, [card.path]);

  // Saved selections, RTS style: Shift+1…9 and Shift+0 save; the digit alone selects, and pressed again on what is already selected it centres the view on it.
  const onGroup = useCallback((i: number, save: boolean) => {
    if (save) {
      const cur = live.current.selection;
      if (!cur) { toast.info('Select a machine or a ticket first'); return; }
      const next = groupsRef.current.map((x, k) => (k === i ? cur : x));
      setGroups(next);
      void useFactoryStore.getState().setSettings({ groups: next });
      return;
    }
    const g = groupsRef.current[i], s = useFactoryStore.getState(), v = viewRef.current;
    if (!g || !v) return;
    /* as in a strategy game: the key selects, and pressed again on what is already selected it goes there */
    if (!sameSelection(g, live.current.selection)) { setSelection(g); return; }
    /* what it holds is on another floor: the camera goes there, up or down the floors, and frames it (selected again there: a floor shown clears the selection) */
    const away = selectionFloor(g, s.snapshot, s.floorStates);
    if (away) { void voyager.go({ floorId: away, at: framingOf(ticketIds(g), machineIds(g)), onFloor: () => setSelection(g) }); return; }
    const at = [...ticketIds(g).map((id) => v.ticketPos(id)), ...machineIds(g).map((id) => { const m = s.layout?.machines.find((q) => q.id === id); return m ? { x: m.x + m.w / 2, y: m.y + m.h / 2 } : null; })].filter((p): p is { x: number; y: number } => !!p);
    /* the middle of what it holds: several things are framed around their centre */
    if (at.length) { v.cam.x = (Math.min(...at.map((p) => p.x)) + Math.max(...at.map((p) => p.x))) / 2; v.cam.y = (Math.min(...at.map((p) => p.y)) + Math.max(...at.map((p) => p.y))) / 2; }
  }, [voyager, framingOf]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      /* a dialog is open (a ticket, a machine, the instructions editor…): the floor's keys are not for it */
      if (transferOpen || deskForm || openItem || newItemAt || openTicket || openMachine || exitLog || archived || archivedItem || floorOpen || limitsOpen || talkOpen || stackOpen || floorEdit || document.querySelector('[data-overlay-top]')) return;
      /* Tab opens the list of the tickets on the floor; in the list, Tab closes it */
      if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setListOpen(true); return; }
      /* Ctrl/Cmd+Z takes back the last change to the floor, with Shift it puts it back: in build mode only */
      const chord = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey ? e.key.toLowerCase() : '';
      if (live.current.building && (chord === 'c' || chord === 'x' || chord === 'v')) {
        e.preventDefault();
        if (chord === 'v') paste(); else copy(chord === 'x');
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setFiltersOpen(true); window.setTimeout(() => { findRef.current?.focus(); findRef.current?.select(); }, 0); return; }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z' && live.current.building) {
        e.preventDefault(); setSelection(null);
        acted(() => void (e.shiftKey ? useFactoryStore.getState().redo() : useFactoryStore.getState().undo()));
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const fkey = FLOOR_FKEY.exec(e.code);
      if (fkey && !e.shiftKey && hasDesktop()) { e.preventDefault(); floorByKey(Number(fkey[1])); return; }
      if (e.code === 'Space') { e.preventDefault(); live.current.space = true; if (canvasRef.current && !press.current) canvasRef.current.style.cursor = 'grab'; return; }
      /* the floors: PgUp and PgDn go to the one above and the one under, O shows them all at once */
      if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); stepFloors(e.key === 'PageUp' ? 1 : -1); return; }
      if (e.code === FLOOR_CODES.floors && several) { e.preventDefault(); setStackOpen(true); return; }
      /* N goes to the next ticket that waits for someone, Shift+N to the one before: the arrows only ever move the view */
      /* U puts the console away and brings it back, in any mode */
      if (e.code === FLOOR_CODES.hud) { e.preventDefault(); flipHud(); return; }
      /* Y puts the Needs you list down to chips and back: the same switch as the button beside its title */
      if (e.code === FLOOR_CODES.needs && !e.shiftKey && !live.current.building) { e.preventDefault(); flipNeeds(); return; }
      if (e.code === FLOOR_CODES.next && !live.current.building) { e.preventDefault(); stepWaiting(e.shiftKey ? -1 : 1); return; }
      /* Enter talks: to the ticket selected, or, with nothing selected, to whoever was talked to last; an item opens */
      if (e.key === 'Enter' && selTicket?.item && !live.current.building) { e.preventDefault(); setOpenTicket(selTicket.ticketId); return; }
      if (e.key === 'Enter' && !live.current.building && (selTicket || !selMachine)) { e.preventDefault(); setTalkOpen(true); return; }
      if (e.key === 'Enter' && selMachine?.kind === 'exit' && !building) { e.preventDefault(); setExitLog({ machineId: selMachine.id }); return; }
      if (e.key === 'Enter' && selMachine && hasPopup(selMachine)) { e.preventDefault(); setOpenMachine(selMachine.id); return; }
      /* Escape with a zone's inventory open closes it, and only it */
      if (e.key === 'Escape' && zoneInvRef.current?.escape()) { e.preventDefault(); return; }
      if (e.key === 'Escape' && peekFor.current) { e.preventDefault(); setPeekOpen(false); return; }
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      /* seen through a camera, Shift with the arrows turns round the floor and tilts over it; the arrows alone move the view as it is turned */
      const v0 = viewRef.current;
      if (arrow && v0?.eye && e.shiftKey) { e.preventDefault(); v0.orbit(-arrow[0]! * ORBIT_STEP, -arrow[1]! * ORBIT_STEP * 0.5); return; }
      if (isArrow(e.key) && v0) { e.preventDefault(); keyPan.press(e.key); return; }
      /* H frames the floor, as the minimap's button does: a key outside the card, which uses all fifteen of its own */
      if (e.code === FLOOR_CODES.fit) { e.preventDefault(); fit(); return; }
      const digit = /^Digit([0-9])$/.exec(e.code);
      if (digit) { e.preventDefault(); onGroup((Number(digit[1]) + GROUPS - 1) % GROUPS, e.shiftKey); return; }
      /* the card's keys: the one of a command's place on the keyboard, whatever it types; then the named keys (Escape, Delete) */
      const slot = slotOfCode(e.code), key = e.key === 'Backspace' ? 'Delete' : e.key;
      const cmd = (slot >= 0 ? card.menu.slots[slot] : null) ?? byKey(card.menu, key);
      if (cmd) { e.preventDefault(); if (!cmd.disabled) { pressSlot(card.menu.slots.indexOf(cmd)); runCommand(cmd); } }
      else if (key === 'Escape' && selection) setSelection(null);
      /* Escape that nothing on the floor takes opens the main menu, as in a strategy game */
      else if (key === 'Escape') { e.preventDefault(); setMenuOpen(true); }
    };
    const onKeyUp = (e: KeyboardEvent) => { if (isArrow(e.key)) keyPan.release(e.key); if (e.code === 'Space') { live.current.space = false; if (canvasRef.current && !press.current) canvasRef.current.style.cursor = ''; } };
    /* a key released while the window is elsewhere never says so: let go of it */
    const onBlur = () => { live.current.space = false; keyPan.stop(); };
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur); };
  }, [card, runCommand, fit, selection, transferOpen, deskForm, openItem, newItemAt, openTicket, openMachine, exitLog, archived, archivedItem, building, floorOpen, limitsOpen, flipHud, flipNeeds, onGroup, copy, paste, selTicket, selMachine, stepWaiting, talkOpen, stackOpen, floorEdit, stepFloors, several, floorByKey, keyPan]);

  /* the card on a Stream Deck, when the desktop window was started with one: dimmed while a dialog has the floor's keys */
  useFactoryDeck(card.menu, runCommand, !!(transferOpen || deskForm || openItem || newItemAt || openTicket || openMachine || exitLog || archived || archivedItem || floorOpen || limitsOpen || talkOpen || stackOpen || floorEdit));

  /* another skin chosen while the page is open, or its decor switched: the floor is painted with it from the next frame */
  const skinShown = useRef(skinKey);
  useEffect(() => { if (skinShown.current !== skinKey) { skinShown.current = skinKey; viewRef.current?.setSkin(makeSkin()); } }, [skinKey, makeSkin]);

  const skinCtx = useMemo(() => ({ id: skin.id, chrome }), [skin.id, chrome]);
  const halted = snapshot?.floor.settings.halted === true;
  const toolHint = building && tool !== 'select' ? TOOLS.find((t) => t[0] === tool)?.[3] : null;
  return (
    <FactorySkinContext.Provider value={skinCtx}>
    {/* The page clips what goes past it (`overflow-clip`) and is not a box that scrolls (`overflow-hidden` is one, even
        with no bar): the console's parts go down past its foot when it is put away, and a box that scrolls is scrolled
        by the browser to keep the button just pressed in sight, taking the whole floor up with it. */}
    <div ref={rootRef} className="factory-page relative flex min-w-0 flex-1 flex-col overflow-clip bg-[var(--theme-bg-base)]" data-skin={skin.id} style={chromeStyle}>
      <style>{EDGE_CSS}</style>
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <canvas
            ref={canvasRef} className={cn('absolute inset-0 h-full w-full touch-none', building && tool !== 'select' && 'cursor-crosshair')}
            aria-label="Factory floor" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
            onPointerLeave={() => { live.current.hover = null; live.current.hoverPin = null; live.current.hoverLamp = null; live.current.hoverLock = null; live.current.ghost = null; tipRef.current?.hide(); lampTipRef.current?.hide(); zoneInvRef.current?.hover(null, null); }} onWheel={onWheel} onDoubleClick={onDoubleClick} onContextMenu={(e) => e.preventDefault()}
          />
          {/* the console casts a shadow on the floor along its contour; the build tape lies over it */}
          {!hudHidden && !hudLeaving && <FactoryHudShadow hud={HUD} light={chrome ? chrome.light : undefined} color={several && floorHere ? floorHere.color : null} />}
          {/* build mode says so all round the view: tape, and a plate in its corner */}
          {/* the floor framed in its colour, a window up to the console; the tape takes its place in build mode */}
          {several && floorHere && !building && !halted && <FactoryFloorFrame color={floorHere.color} hud={hudHidden ? null : HUD} />}
          {(building || halted) && <FactoryBuildFrame halted={halted} building={building} hud={hudHidden ? null : HUD} />}
          {/* a filter on says so all round the view, unless the tape is there: the banner at the top says it all the same */}
          {marks.dim && !building && !halted && <FactoryFilterEdge hud={hudHidden ? null : HUD} />}
          {/* the whole factory's figures, not the floor's: going to another floor changes none of them, and a ticket born or
              closed on another floor shows its delta here all the same (its floor is patched live) */}
          {snapshot && <FactoryCounters c={{
            ...factoryCounts(floorsNow, snapshot),
            running: snapshot.running, maxRunning: snapshot.floor.settings.maxConcurrentRuns, runsHour: snapshot.runsLastHour, maxRunsHour: snapshot.floor.settings.maxRunsPerHour,
            waiting: needs.length + unset.length,
          }} edge={several && floorHere ? floorHere.color : null} cost={<FactoryCostCounter />} />}
          <FactoryEdgeArrows ref={edgeRef} onGo={goArrow} />
          <FactoryTicketTip ref={tipRef} />
          <FactoryZoneInventory ref={zoneInvRef} onPick={pickFromZone} onMore={openMachineFromZone} />
          <FactoryLampTip ref={lampTipRef} />
          {several && floorHere && !stackOpen && <FactoryFloorPlate floor={floorHere} count={floorsNow.length} />}
          {!building && needs.length + unset.length > 0 && <FactoryNeeds needs={needs} unset={unset} shownFloor={floorId} selected={selTicket?.ticketId ?? selMachine?.id ?? null} onPick={selectNeed} onFocus={focusNeed} onPickMachine={pickUnset} below={hudHidden ? 40 : HUD.step + NEEDS_ROOM} minimized={needsMin} onToggleMinimized={flipNeeds} />}
          {/* the card about what is selected grows out of it and folds back into it (`PeekShell`) */}
          <PeekShell origin={peekOrigin()} color={several && floorHere ? floorHere.color : null}>
            {peekFor.current ? (selTicket?.item ? <FactoryItemPeek key={peekFor.current} hudHidden={hudHidden} itemId={peekFor.current} onOpen={() => setOpenItem(peekFor.current)} onClose={() => setPeekOpen(false)} />
              : <FactoryPeek key={peekFor.current} hudHidden={hudHidden} ticketId={peekFor.current} onOpen={() => setOpenTicket(peekFor.current)} onClose={() => setPeekOpen(false)} onPopOut={(executionId, title) => setRunLog({ executionId, title })} />) : null}
          </PeekShell>
          {runLog && <FloatingExecutionPanel key={runLog.executionId} executionId={runLog.executionId} title={runLog.title} onClose={() => setRunLog(null)} />}
          {/* the banners of the top, one under the other so none covers another: the stop, a notice, GitHub, then the filter */}
          {(halted || snapshot?.notice || snapshot?.github || marks.dim) && (
            <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col items-center gap-2" style={bannerTop}>
              {halted && (
                <div className={cn('pointer-events-auto flex w-full max-w-2xl items-center gap-3 rounded-lg px-3 py-2 text-xs shadow-lg', tint('red'))} role="alert">
                  <span className="min-w-0 flex-1"><b>Emergency stop.</b> Nothing moves and nothing runs. The runs that were cut start again when the floor restarts. You can still move tickets and build.</span>
                  <Button size="sm" variant="primary" onClick={() => void store.halt(false)}>Restart the floor</Button>
                </div>
              )}
              {snapshot?.notice && !halted && (
                <div className={cn('pointer-events-auto flex w-full max-w-3xl items-start gap-3 rounded-lg px-3 py-2 text-xs shadow-lg', tint('yellow'))} role="status">
                  <span className="min-w-0 flex-1">{snapshot.notice}</span>
                  <Button size="sm" onClick={() => void store.ackNotice()}>Got it</Button>
                </div>
              )}
              {snapshot?.github && !halted && !snapshot.notice && (
                <div className={cn('pointer-events-auto flex w-full max-w-3xl items-start gap-3 rounded-lg px-3 py-2 text-xs shadow-lg', tint('red'))} role="status">
                  <span className="min-w-0 flex-1">GitHub can't be reached (last try {new Date(snapshot.github.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}). Pull request conditions don't hold until it answers: tickets follow the other arms.</span>
                </div>
              )}
              {marks.dim && <FactoryFilterBanner summary={filterSummary} faded={marks.dim.size} onClear={() => setFinder(NO_FINDER)} />}
            </div>
          )}
          {layer && !building && (
            <div className={cn('absolute top-3 flex max-w-[min(560px,calc(100%-24px))] items-center gap-2 rounded-lg border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)] px-2.5 py-1.5 shadow-lg', needs.length + unset.length ? 'left-[292px]' : 'left-3')} role="status">
              <span className="flex-none text-xs font-semibold text-[var(--theme-text-primary)]">{LENS_LABEL[layer.kind]}</span>
              <span className="min-w-0 flex-1 text-[11px] text-[var(--theme-text-secondary)]">{layer.legend}{layer.kind !== 'load' && stats && layer.values.size === 0 ? ' — nothing to show yet.' : ''}</span>
              <Button size="sm" variant="ghost" onClick={() => setLens('none')}>Off</Button>
            </div>
          )}
          {layout && layout.machines.length <= 1 && !building && snapshot && snapshot.tickets.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="pointer-events-auto max-w-sm rounded-lg border border-[var(--theme-border)] bg-[var(--theme-bg-surface)] p-4 text-center">
                <div className="text-sm font-semibold text-[var(--theme-text-primary)]">The floor is empty</div>
                <p className="mt-1 text-xs text-[var(--theme-text-muted)]">Build belts, arms and stations, then hand tickets over: they land in the Inbound zone, and you drag them onto the floor to start them.</p>
                <div className="mt-3"><Button variant="primary" size="sm" onClick={() => setBuilding(true)}>Build</Button></div>
              </div>
            </div>
          )}
        </div>
      </div>
      <FactoryConsole leaving={hudLeaving} view={view} snapshot={snapshot} layout={layout} selection={selection} onSelect={setSelection} menu={card.menu} trail={trail} onRun={runCommand} groups={groups} onGroup={onGroup} everywhere={everywhere} miniRef={miniRef} lens={lens} onLens={setLens} onFit={fit} show={show} onShow={flipShow} hidden={hudHidden} building={building}
        tab={snapshot && <FiltersTab finder={finder} found={found} total={snapshot.tickets.length} open={filtersOpen} onToggle={() => setFiltersOpen((o) => !o)} tabRef={filters.refs.setReference} tabProps={filters.getReferenceProps()} />}
        strip={<ConsoleStrip halted={halted} onHalt={(on) => void store.halt(on)} hidden={hudHidden} onHide={flipHud} onMenu={() => setMenuOpen(true)} />}
        far={far} floor={several && floorHere ? floorHere : null} onFocus={focusSelection} away={selAway}
        rail={several ? <FactoryFloorRail floors={floorsNow} skin={skin.id} lit={leadsAway(selMachine) ? selMachine.toFloor : null} away={awayMark} onGo={goToFloor} onEdit={setFloorEdit} onMove={(id, position) => void useFactoryStore.getState().updateFloor(id, { position }).then((ok) => { if (!ok) toast.error('That floor could not be moved'); })} onStack={() => setStackOpen((o) => !o)} onNew={() => void newFloor()} /> : null}
        title={building ? 'Build' : 'Factory floor'}
        hint={toolHint ?? (building ? 'Pick a machine to place, or double-click one to set it up. Drag on empty floor to select several, Shift adds to the selection; then drag one of them to move them all. Space+drag, the arrow keys or the edges of the page move the view.' : 'Click to select, drag a ticket to move it, double-click a ticket or a machine to open it, drag on the floor to select several tickets, Shift adds to the selection. Space+drag, the arrow keys or the edges of the page move the view. Tab lists the tickets, hovering one shows what it is, / finds one.')} />
      <FactoryMainMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
      {/* a ticket opened from a machine's window covers it: closing the ticket brings the window back */}
      {openMachine && !openTicket && view && <FactoryMachinePopup machineId={openMachine} tab={openTab} view={view} onClose={closeMachine} onPatch={patchMachine} onRemove={removeMachine} onOpenTicket={setOpenTicket} onOpenMachine={openMachineOn} onNewItem={setNewItemAt} />}
      {exitLog && !openTicket && <FactoryExitLog machineId={exitLog.machineId} onClose={() => setExitLog(null)} onOpenTicket={setOpenTicket}
        onSettings={exitLog.machineId ? () => { const id = exitLog.machineId!; setExitLog(null); setOpenMachine(id); } : undefined} />}
      {archived && !archivedItem && <FactoryArchivedItems intakeId={archived.intakeId} onClose={() => setArchived(null)} onOpenItem={setArchivedItem} />}
      {archivedItem && <FactoryArchivedItemPopup itemId={archivedItem} onClose={() => setArchivedItem(null)} />}
      {floorOpen && <FactoryFloorPopup onClose={() => setFloorOpen(false)} onGoTo={showMachine} />}
      {limitsOpen && <FactoryLimitsPopup onClose={() => setLimitsOpen(false)} />}
      {/* every floor at once covers the page, console included: it is another way to look at the factory, not a layer of this floor */}
      {stackOpen && <FactoryStack floors={floorsNow} layout={layout} onGo={goToFloor} onEdit={(id) => { setStackOpen(false); setFloorEdit(id); }} onClose={() => setStackOpen(false)} />}
      {floorEdit && floorsNow.some((f) => f.id === floorEdit) && <FactoryFloorEdit floor={floorsNow.find((f) => f.id === floorEdit)!} floors={floorsNow} onClose={() => setFloorEdit(null)} />}
      {openTicket && <FactoryWorkbench ticketId={openTicket} needs={needs} tickets={snapshot?.tickets ?? []} onNavigate={openOn} onClose={closeTicket} />}
      {talkOpen && <FactoryTalk ticket={talkTicket} others={talkOthers} onClose={() => setTalkOpen(false)} onOpenTicket={(id) => { setTalkOpen(false); setOpenTicket(id); }}
        style={hudHidden ? { left: '50%', bottom: 44, width: 'min(640px, calc(100% - 32px))', transform: 'translateX(-50%)', position: 'fixed' } : { left: '50%', bottom: HUD.mid + 30, width: `min(640px, calc(100% - ${HUD.left + HUD.right + 32}px))`, transform: 'translateX(-50%)', position: 'fixed' }} />}
      {filtersOpen && snapshot && (
        <FloatingPortal>
          <div ref={filters.refs.setFloating} style={filters.floatingStyles} {...filters.getFloatingProps()} aria-label="Filters"
            className="z-[60] rounded-xl border border-[var(--theme-border-input)] bg-[color-mix(in_srgb,var(--theme-bg-surface)_94%,transparent)] p-3 shadow-2xl">
            <FactoryFinder finder={finder} onChange={setFinder} tickets={snapshot.tickets} found={found} onJump={jump} inputRef={findRef} onClose={() => setFiltersOpen(false)} />
          </div>
        </FloatingPortal>
      )}
      {planOpen && <FactoryPlanModal onPlace={placePlan} onClose={() => setPlanOpen(false)} />}
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" aria-label="Floor file to import" onChange={(e) => void onImportFile(e)} />
      {importing && <FloorImportChoice name={importing.name} incoming={importing.read.machines.length} here={layout?.machines.length ?? 0}
        onReplace={() => importReplace(importing.read)} onHand={() => importInHand(importing.read)} onClose={() => setImporting(null)} />}
      {importReport && <FloorImportReport {...importReport} onGo={(id) => { setImportReport(null); showMachine(id); }} onClose={() => setImportReport(null)} />}
      {listOpen && !openTicket && <FactoryTicketsModal onClose={() => setListOpen(false)}
        onGoTo={(id) => {
          setListOpen(false); setBuilding(false);
          /* a ticket of another floor (the list read it or All floors): the voyage there, and down onto it */
          if (useFactoryStore.getState().snapshot?.tickets.some((t) => t.ticketId === id)) goTo(id); else focusNeed(id);
        }} onDetail={(id) => { setListOpen(false); setOpenTicket(id); }} />}
      <ConfirmModal open={confirmGive} title={`Give ${selTickets.length} tickets back?`} confirmLabel="Give back" danger={false}
        message="They leave the Factory and keep their status. Their place on the floor is lost: handed over again, they land in Inbound."
        onCancel={() => setConfirmGive(false)}
        onConfirm={() => { setConfirmGive(false); for (const t of selTickets) void store.giveBack(t.ticketId); setSelection(null); }} />
      <TransferModal open={transferOpen} onClose={() => setTransferOpen(false)} onPick={transferTo} />
      {openItem && <FactoryItemPopup itemId={openItem} onClose={() => setOpenItem(null)} />}
      {newItemAt && <FactoryNewItem intakeId={newItemAt} onClose={() => setNewItemAt(null)} />}
      {deskForm && <FactoryDeskForm desk={deskForm.desk} onClose={() => setDeskForm(undefined)} onOpenTicket={setOpenTicket} />}
    </div>
    </FactorySkinContext.Provider>
  );
}
