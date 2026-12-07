# Factory 3D Option overlay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While Option (Alt) is held, the 3D skin paints over the floor one plate per configured element, saying its basic configuration.

**Architecture:** A pure module (`factory/peek.ts`) turns the scene into plates (where, what colour, which lines) and stacks overlapping plates; the 3D skin projects and paints them on the layer it already paints the tickets' names on. The page follows the Option key like it follows Space, and hands a `peek` flag to the skin in `ViewState`.

**Tech Stack:** TypeScript, React page, Canvas 2D on top of a three.js picture, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-factory-3d-option-overlay-design.md`

## Global Constraints

- Only the 3D skin (`Fleex3DSkin`) paints plates; the flat skins ignore `peek`.
- No plate is hidden because it overlaps another: overlapping ones are moved up, never dropped.
- At most three lines a plate; a longer list ends with "…".
- Plain belts (no `set`, no `toll`), labels and areas get no plate.
- `factory/peek.ts` must not import three.js (the 3D world is loaded lazily); kind words and colours come from a three-free module.
- Typecheck with `npm run lint` from the repo root; tests with `npx vitest run src/factory` from `packages/web`.
- Commit on the detached HEAD the running instance uses, then `git push origin HEAD:claude/factory-skin-3d` (never check out a branch in `~/.fleex/repo`).

## Review Focus

- Option held then the window loses focus (Cmd+Tab): plates must go away (blur resets the flag) — Task 1.
- A dense row of stations seen from afar: plates stack upward, none overlap, none disappear — test in Task 3.
- A toll with no rules yet / a gantry with nothing set: the plate still shows the scene's own wording ("rejects nothing yet", "nothing set yet") — test in Task 2.
- An element behind the camera or off screen: no plate painted, no crash — Task 4 (skip when `project(...).d <= 0`).
- An arm with no rule (`tag === null`): no plate — test in Task 2.

---

### Task 1: The Option key reaches the skin

**Files:**
- Modify: `packages/web/src/factory/renderer.ts` (`ViewState`, near `allNames`)
- Modify: `packages/web/src/factory/FactoryPage.tsx:329` (`live`), `:430` (view state handed to the renderer), `:1213`, `:1243`, `:1245` (key handlers)

**Interfaces:**
- Produces: `ViewState.peek?: boolean` — true while Option/Alt is held.

- [ ] **Step 1:** Add `peek?: boolean` to `ViewState` with the doc comment "Option is held: the 3D skin shows every element's configuration over the floor."
- [ ] **Step 2:** In `FactoryPage.tsx` add `peek: false` to `live.current`; in `onKey`, when `e.key === 'Alt'` set `live.current.peek = true` and wake a frame (as the other keys do, via the existing wake on `keydown`), before the early `if (e.metaKey || e.ctrlKey || e.altKey) return;`; in `onKeyUp`, `e.key === 'Alt'` sets it false; `onBlur` sets it false; pass `peek: l.peek` where `allNames: l.show.names` is passed (line ~430).
- [ ] **Step 3:** Run `npm run lint` (repo root). Expected: no TS error.
- [ ] **Step 4:** Commit: `git commit -m "Factory: the Option key is handed to the skin (peek)"`.

### Task 2: What each element's plate says

**Files:**
- Create: `packages/web/src/factory/skins/three/words.ts` — move `EXEC` and `KIND_WORD` here from `skins/three/parts.ts`; `parts.ts` re-exports them (`export { EXEC, KIND_WORD } from './words';`).
- Create: `packages/web/src/factory/peek.ts`
- Test: `packages/web/src/factory/peek.test.ts`

**Interfaces:**
- Consumes: `Scene` (`boxes`, `belts`, `arms`) from `scene.ts`; `portName` from `teleport.ts`; `EXEC`, `KIND_WORD` from `skins/three/words.ts`; `DESK_COLOR`, `SCHEDULER_COLOR` (`machineArt.ts`), `WEBHOOK_COLOR` (`webhook.ts`), `GITHUB_COLOR` (`githubIntake.ts`), `SOURCE_COLORS` (`items.ts`).
- Produces:
  ```ts
  export interface PeekLine { text: string; mono?: boolean; color?: string }
  export interface PeekPlate { id: string; x: number; y: number; at: 'machine' | 'belt' | 'arm'; m: MachineSpec | null; color: string; lines: PeekLine[] }
  export function peekPlates(S: Pick<Scene, 'boxes' | 'belts' | 'arms'>): PeekPlate[];
  ```
  `x, y`: the point of the floor the plate hangs over (a machine's centre, a belt tile's centre, an arm's base `bx, by`). `m`: the machine, so the skin can ask its height (`null` for an arm, whose height is fixed).

- [ ] **Step 1: Write the failing tests** in `peek.test.ts`, building minimal views with casts (`as unknown as StationView` etc.):
  - `station: kind word, name, model` — an agent station named "Build", model "claude-sonnet-4-5" → `lines` = `[{ text: 'AGENT · Build' }, { text: 'claude-sonnet-4-5', mono: true }]`, `color === EXEC.agent`.
  - `status station: the status it sets` — `kind: 'status'`, `m.sets: 'done'` → first line `'SET DONE'`.
  - `zone: name, release and limit` — name "Inbound", release "manual", limit 5 → `['Inbound', 'manual · limit 5']`; without limit → `['Inbound', 'manual']`.
  - `desk / intake: kind or source, name` — a gmail intake named "Inbox" → `['GMAIL · Inbox']`.
  - `gantry: what it sets` — a belt whose `gantry.lines = ['status → reviewing', 'reject: fix']`, `set = 1`, no toll → one plate, lines `[{ text: 'status → reviewing', mono: true }]`.
  - `toll: its rules` — same belt with `toll` set → lines `['status → reviewing', 'reject: fix']` (mono), the rule line coloured `#ef4444`; with `gantry.pass` the rule line is `#2fbf65`.
  - `toll without rules keeps the scene's wording` — `gantry.lines = ['rejects nothing yet']`, `set = 0` → `['rejects nothing yet']`.
  - `arm: its rule` — `tag: 'type is fix'` → plate at `(bx, by)` with `['type is fix']` mono; `tag: null` → no plate.
  - `plain belt, label, area: no plate`.
  - `three lines at most` — a toll with five rule lines → three lines, the third ending with `…`.
  - `teleporter: name and where it leads` — a departure named "To Delivery" with `to` set → `['To Delivery', '→ <arrival name>']` when the arrival is on this floor, `'→ another floor'` otherwise.
- [ ] **Step 2:** Run `npx vitest run src/factory/peek.test.ts` (from `packages/web`). Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `peekPlates` in `peek.ts`. Kind/colour per element as in the spec's table; dock colours as `dockColor` in `skins/three/machines.ts` computes them (move that one-liner into `peek.ts` and import it back into `machines.ts`). Exits: `[name]`. The three-line cap is one helper `cap(lines: PeekLine[]): PeekLine[]`.
- [ ] **Step 4:** Run the test file. Expected: PASS. Run `npm run lint`. Expected: no error.
- [ ] **Step 5:** Commit: `git commit -m "Factory: what each element's peek plate says"`.

### Task 3: Plates that overlap are stacked, never hidden

**Files:**
- Modify: `packages/web/src/factory/peek.ts`
- Test: `packages/web/src/factory/peek.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface PeekBox { x: number; y: number; w: number; h: number } // screen px, (x, y) = top-left
  export function stackPlates(boxes: PeekBox[], gap?: number): number[]; // how far up (px, >= 0) each box is moved, in input order
  ```
  Input order is paint order (farthest first); later boxes yield: a box is moved up past every already-placed box it overlaps, until it overlaps none. `gap` defaults to 3.

- [ ] **Step 1: Write the failing tests:**
  - `no overlap, no move` — two disjoint boxes → `[0, 0]`.
  - `the later one moves up past the earlier` — `{0,100,100,20}` then `{10,105,100,20}` → `[0, 28]` (105 − 28 + 20 + 3 = 100).
  - `a row of five on top of each other: none overlap after` — five identical boxes → offsets strictly increasing, and no pair of moved boxes intersects.
  - `nothing is dropped` — output length equals input length.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement `stackPlates` (greedy: for each box in order, while it intersects a placed box, set its top to that box's top − h − gap; re-check against all placed boxes).
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `git commit -m "Factory: overlapping peek plates are stacked, never hidden"`.

### Task 4: The 3D skin paints the plates

**Files:**
- Modify: `packages/web/src/factory/skins/fleex3d.ts` (`top()`, new `private peek(st: ViewState, S: Scene): void`)
- Modify: `packages/web/src/factory/shots/shots.ts` (a `3d-peek` shot)

**Interfaces:**
- Consumes: `ViewState.peek` (Task 1); `peekPlates`, `stackPlates`, `PeekPlate` (Tasks 2–3); `this.world.heightOf(m)`; `project`, `this.B`.

- [ ] **Step 1:** In `top()`, after `this.names(st, S, pal)`, call `if (st.peek) this.peek(st, S)`.
- [ ] **Step 2:** Implement `peek`: for each plate, anchor = `project(B, x, y, h)` with `h = m ? world.heightOf(m) : 1.3` (belts: `1.65`, above the gantry's display); skip when `d <= 0` or off the canvas by more than 200 px; plate box = text measured in the skin's name font (bold sans for the first line, mono for `mono` lines), padding 6 px, line height 15 px, a stem of 22 px above the anchor; sort by `d` descending; `stackPlates`; paint each: stem from anchor to the plate's bottom, a rounded dark plate (`rgba(14,16,20,.88)`), a 2 px left edge in `color`, lines in cream (`#f6ecd6`) unless a line has its own `color`.
- [ ] **Step 3:** Add `{ name: '3d-peek', theme: 'light', cam: { x: 13, y: 10, z: 38 }, st: { peek: true }, skin: s3() }` to `SHOTS`, next to `3d-turned`.
- [ ] **Step 4:** Run `npm run lint` and `npx vitest run src/factory`. Expected: no error; all tests pass.
- [ ] **Step 5:** Check by eye: open `http://localhost:<web port>/scripts/factory-shots/index.html`, run `await window.shoot('3d:peek')`, look at the picture: every station, zone, dock, gantry, toll, arm has a plate; none overlap. Then on `/factory`, hold Option: plates show; release: gone; Option + drag turns the camera with plates shown.
- [ ] **Step 6:** Commit: `git commit -m "Factory 3D: hold Option to read every element's configuration over the floor"`, then `git push origin HEAD:claude/factory-skin-3d`.
