# Factory 3D — the working level, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Below a zoom threshold, the 3D skin shows the floor at its "working" level: plain volumes in their kind's colour with a standing sign, zones with a counter, bigger crates coloured by type with a state light, titles always shown on tickets that wait for you; above it, today's detailed 3D.

**Architecture:** A pure, three-free module decides the level from the camera's zoom (`cam.z`, pixels per tile at the centre) with hysteresis, and what each sign and each crate light says. The world (`skins/three/world.ts`) is told the level in its `Frame`; it builds each box with today's model (close) or a plain model (working, new `skins/three/plain.ts`), keyed by level so a switch rebuilds them. The skin cross-fades the previous picture over the new one when the level changes. The map level is a later plan.

**Tech Stack:** TypeScript, three.js (lazily loaded), Canvas 2D overlay, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-factory-3d-readable-zoom-design.md`

## Global Constraints

- Close level = today's 3D, unchanged. Build mode (`st.edit`) is always the close level.
- Pure logic (`zoomLevel.ts`, `signs.ts`, `ticketLight.ts`) imports no three.js; three.js stays lazily loaded.
- "Waits for you" = `needsHuman(t)` (`types.ts`). Light colours: failed `#ef4444`, waits for you `#f59e0b`, running `#2fbf65`, otherwise `#9ca3af`.
- Belts keep today's look (dark, moving chevrons); no colour by path.
- No server change; the flat skins and `scene.ts` unchanged.
- Thresholds are first guesses, tuned live with the user: `CLOSE_Z = 44` (px per tile), hysteresis ±5 %.
- Typecheck: `npm run lint` from the repo root. Tests: `npx vitest run src/factory` from `packages/web`.
- Commit on the detached HEAD of `~/.fleex/repo`, then `git push origin HEAD:claude/factory-skin-3d` and `git branch -f claude/factory-skin-3d HEAD` (never check out a branch there).

## Review Focus

- Zooming slowly across the threshold: no flicker back and forth (hysteresis) — test in Task 1.
- Build mode at a working zoom: today's detailed look, so placing arms and ghosts still work — test in Task 1.
- Dragging a ticket at the working level: the bigger crate is what the pointer picks (`seat` box follows the crate's scale) — checked by eye in Task 4.
- A floor where many tickets wait for you: their titles merge as today's name boxes do, not one box each over the others — Task 5 reuses `names()`.
- Level switch while the camera lifts to another floor: the fade shows no picture of the other floor — Task 5 skips the fade while `world.lifting`.

---

### Task 1: The level, from the zoom

**Files:**
- Create: `packages/web/src/factory/zoomLevel.ts`
- Test: `packages/web/src/factory/zoomLevel.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Level = 'close' | 'working';
  export const CLOSE_Z = 44;
  /** The level a camera at zoom `z` shows, given the one shown before (hysteresis ±5 % round CLOSE_Z); build mode is always close. */
  export function levelOf(z: number, edit: boolean, was: Level): Level;
  ```

- [ ] **Step 1: Write the failing tests** in `zoomLevel.test.ts`:
  - `close when zoomed in` — `levelOf(80, false, 'working')` → `'close'`.
  - `working when zoomed out` — `levelOf(20, false, 'close')` → `'working'`.
  - `no flicker round the threshold` — `levelOf(CLOSE_Z * 0.97, false, 'close')` → `'close'`; `levelOf(CLOSE_Z * 1.03, false, 'working')` → `'working'`; `levelOf(CLOSE_Z * 0.94, false, 'close')` → `'working'`; `levelOf(CLOSE_Z * 1.06, false, 'working')` → `'close'`.
  - `build mode is always close` — `levelOf(10, true, 'working')` → `'close'`.
- [ ] **Step 2:** Run `npx vitest run src/factory/zoomLevel.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `levelOf` in `zoomLevel.ts`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `git commit -m "Factory 3D: the level of detail follows the zoom"`.

### Task 2: What a sign says, what a crate's light says

**Files:**
- Create: `packages/web/src/factory/signs.ts`, `packages/web/src/factory/ticketLight.ts`
- Test: `packages/web/src/factory/signs.test.ts`, `packages/web/src/factory/ticketLight.test.ts`

**Interfaces:**
- Consumes: `BoxView` (`scene.ts`), `KIND_WORD`/`EXEC` colours (move `EXEC` and `KIND_WORD` from `skins/three/parts.ts` into a three-free `skins/three/words.ts`, `parts.ts` imports and re-exports them), `dockColor` (move the one-liner from `skins/three/machines.ts` into `signs.ts`, import it back), `needsHuman`, `humanCall` (`types.ts`).
- Produces:
  ```ts
  // signs.ts
  export interface Sign { kind: string; text: string; color: string; count: number | null }
  /** The standing sign of a box at the working level; null for what has none (a label). */
  export function signOf(v: BoxView): Sign | null;
  // ticketLight.ts
  export type Light = 'failed' | 'you' | 'running' | 'idle';
  export const LIGHT_COLOR: Record<Light, string>; // failed #ef4444, you #f59e0b, running #2fbf65, idle #9ca3af
  export function lightOf(t: FactoryTicket): Light;
  ```
  `Sign.kind`: a station's `exec`, a dock's `kind` (or `intake`), `zone`, `exit`, `port`, `status` — the painter picks the icon from it.

- [ ] **Step 1: Write the failing tests:**
  - `signs.test.ts`: `station: its name, its kind's colour` — an agent station "Build" → `{ kind: 'agent', text: 'Build', color: EXEC.agent, count: null }`; unnamed → `text: 'AGENT'`. `zone: name and how many tickets it holds` — zone "Todo" with `stock: 3` → `{ kind: 'zone', text: 'Todo', count: 3 }`. `departure: where it leads` — a port view with `dep: true, line: '→ Doing Manual'` → `text: '→ Doing Manual'`; an arrival → its `name`. `exit: its name, green` → `color: '#2fbf65'`. `label: no sign` → `null`.
  - `ticketLight.test.ts`: `failed` (phase `failed`) → `'failed'`; `question`, `review`, `aside`, `loose` → `'you'`; `running` → `'running'`; `wait`, `belt`, `zone` → `'idle'`; `LIGHT_COLOR.you === '#f59e0b'`.
- [ ] **Step 2:** Run both test files. Expected: FAIL.
- [ ] **Step 3:** Move `EXEC`/`KIND_WORD` to `words.ts` and `dockColor` to `signs.ts`; implement `signOf` and `lightOf` (`failed` first, then `needsHuman`, then `phase === 'running'`).
- [ ] **Step 4:** Run the two files, then `npx vitest run src/factory` and `npm run lint`. Expected: PASS, no error.
- [ ] **Step 5:** Commit: `git commit -m "Factory 3D: what a sign and a crate's light say"`.

### Task 3: The plain models

**Files:**
- Create: `packages/web/src/factory/skins/three/plain.ts`
- Modify: `packages/web/src/factory/skins/three/machines.ts` (`modelOf`, `keyOf` take the level)

**Interfaces:**
- Consumes: `signOf`, `Sign` (Task 2); `Model` (`machines.ts`: `g`, `key`, `height`, `lamp`, `sync`); `stackLight` (`parts.ts`); `H` heights.
- Produces:
  ```ts
  // plain.ts
  export function plainKey(v: BoxView): string | null;            // signOf(v) + geometry (x, y, w, h) + stock for a zone
  export function plain(v: BoxView, root: THREE.Object3D): Model | null;
  // machines.ts
  export function modelOf(v: BoxView, root: THREE.Object3D, level: Level): Model | null;
  export function keyOf(v: BoxView, level: Level): string | null; // `${level}|…`: a level change rebuilds the box
  ```
  A plain model: a block over the box's tiles (stations, docks, status stations, exits: height ≈ 0.45; zones: a tray, rim 0.08 high, in the sign's colour), tinted from `sign.color`; a **sprite** sign (`THREE.Sprite`, canvas texture: the kind's icon and `text` in bold white on `sign.color`, `count` in a dark pill when not null), about 0.8 tile high, standing over the box's back edge, always facing the camera; stations keep their light (`stackLight`) and its `lamp` seat so `lampAt` and the lamp's hover still work. `height` is the block's top, so `heightOf` picks it.

- [ ] **Step 1:** Implement `plain.ts`, and make `modelOf`/`keyOf` choose `plain`/`plainKey` at `'working'`, today's builders at `'close'`.
- [ ] **Step 2:** Run `npm run lint`. Expected: no error (the world passes the level in Task 4; until then call sites pass `'close'`).
- [ ] **Step 3:** Commit: `git commit -m "Factory 3D: plain volumes and standing signs for the working level"`.

### Task 4: The world at the working level

**Files:**
- Modify: `packages/web/src/factory/skins/three/world.ts` (`Frame`, `sync`, `syncArms`, crate `put`)
- Modify: `packages/web/src/factory/skins/three/parts.ts` (`Tote`: a light)
- Modify: `packages/web/src/factory/skins/three/hall.ts` (neutral floor)
- Modify: `packages/web/src/factory/skins/fleex3d.ts` (`ground`: the level), `packages/web/src/factory/shots/shots.ts`

**Interfaces:**
- Consumes: `levelOf`, `Level`, `CLOSE_Z` (Task 1); `lightOf`, `LIGHT_COLOR` (Task 2); `modelOf`/`keyOf` with level (Task 3).
- Produces: `Frame.level?: Level` (default `'close'`); `Tote.set(type, num, faded, light: string | null)`; `Hall.plain(on: boolean)`; `Fleex3DSkin.level: Level` (the level last shown, kept between frames).

- [ ] **Step 1:** In `fleex3d.ts` `ground`: `this.level = levelOf(cam.z, !!st.edit, this.level)`, pass `level: this.level` in the `Frame`.
- [ ] **Step 2:** In `world.ts` `sync`: pass `f.level ?? 'close'` to `keyOf`/`modelOf`; at `'working'`: arm rigs hidden (`rig` group `visible = false`, still posed so carried crates stay where the scene puts them) with a small disc in the arm's hue at its base; crates scaled ×1.5 (`k = clamp(p.s * 1.75, 0.5, 0.95) * 1.5`, the `seats` box follows `k`) and `set(..., LIGHT_COLOR[lightOf(p.t)])`, `null` at close; `this.hall.plain(level === 'working')`.
- [ ] **Step 3:** `Tote`: a small emissive sphere on top of the crate, shown with the given colour, hidden when `light` is null. `Hall.plain(on)`: the floor's material colour lerps to a neutral `#d9d4ca` (walls untouched).
- [ ] **Step 4:** Add shots next to `3d-turned`: `{ name: '3d-work', theme: 'light', cam: { x: 13, y: 10, z: 28 }, st: {}, skin: s3() }` and `{ name: '3d-work-edit', theme: 'light', cam: { x: 13, y: 10, z: 28 }, st: { edit: true }, skin: s3() }`.
- [ ] **Step 5:** Run `npm run lint` and `npx vitest run src/factory`. Expected: no error, all pass.
- [ ] **Step 6:** Check by eye: open `http://localhost:<web port>/scripts/factory-shots/index.html`, `await window.shoot('3d:work')`: blocks in their colours with readable signs, zones with counts, bigger crates with lights, no desks/robots/rigs; `3d:work-edit`: today's detailed look. `3d:` (all 3D shots) at close zooms: unchanged. On `/factory`, zoom out past the threshold and drag a ticket at the working level: the crate under the pointer is the one picked.
- [ ] **Step 7:** Commit: `git commit -m "Factory 3D: the floor at the working level"`, push.

### Task 5: Titles of tickets that wait for you, and the fade between levels

**Files:**
- Modify: `packages/web/src/factory/skins/fleex3d.ts` (`names`, `ground`)

**Interfaces:**
- Consumes: `needsHuman` (`types.ts`); `this.level` (Task 4).

- [ ] **Step 1:** In `names()`, at `'working'`, a ticket for which `needsHuman(t)` is true is named as if it were in `st.named` (it joins today's boxes, which merge when close). At `'close'`, unchanged.
- [ ] **Step 2:** In `ground()`, when `this.level` differs from the level of the previous frame and `!this.world.lifting`: keep a copy of the previous picture (an offscreen canvas the size of `on.cv`, filled before painting the new one) and draw it over the new picture with alpha going 1 → 0 over 180 ms (`performance.now()`), asking for frames meanwhile (`this.animated`); `prefers-reduced-motion`: no fade.
- [ ] **Step 3:** Run `npm run lint` and `npx vitest run src/factory`. Expected: no error, all pass.
- [ ] **Step 4:** Check by eye on `/factory`: at the working zoom, every ticket that waits for you shows its title; zooming across the threshold fades from one look to the other, no flicker when stopping near it.
- [ ] **Step 5:** Commit: `git commit -m "Factory 3D: titles of what waits for you, and a fade between levels"`, push.
