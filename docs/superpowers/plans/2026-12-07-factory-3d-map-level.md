# Factory 3D — the map level Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zoomed out far enough, the 3D floor turns into a map seen straight down: flat coloured footprints, container names and ticket pins of fixed size on the screen, the tickets at rest in one box grouped into one pin that selects and drags them all.

**Architecture:** `zoomLevel.ts` gains a third level, `map`, and a pure camera hold that straightens the view's own camera (`FactoryView.cam`) on the way in and gives back the user's yaw and tilt on the way out. The view now owns the level (it holds the camera); the skin reads it from the surface. Grouping is a pure module (`mapPins.ts`). The world draws flat footprints and hides crates, signs and arms at the map; the skin paints the labels and pins on its 2D layer and answers the pointer for them (`SkinEye.pinAt`), so the existing click, Shift, group drag and drop code paths do the rest.

**Tech Stack:** TypeScript, three.js (lazily loaded), canvas 2D, vitest + jsdom.

**Spec:** `docs/superpowers/specs/2026-12-07-factory-3d-readable-zoom-design.md` (section "Map"). The working level (plan `2026-12-07-factory-3d-working-level.md`) is shipped.

## Global Constraints

- three.js stays lazily loaded; pure logic (levels, grouping, what a sign says) lives in three-free modules, tested.
- The flat skins and the scene (`scene.ts`) are not changed, except to expose what the levels need.
- No server change.
- Build mode keeps today's close look at every zoom (no simplified models, no top-down camera).
- Belts stay neutral.
- Anti-goals: a label moved away from what it names; a floor covered in text.

## Review Focus

1. **Zooming in after the map gives back the user's yaw and tilt**, including when they had turned the floor before zooming out, and across a level switch caused by entering build mode at map zoom (build is always close: the camera must come back, not stay straight).
2. **Turning or tilting at the map** (Shift+arrows, right-drag, the camera pad) does nothing, and does not corrupt what is restored.
3. **A group pin dragged onto a zone** moves every ticket of the group, through the multi-ticket drag; dropped somewhere that does not take many, the usual warning and nothing moves.
4. **A ticket that waits for you, a selected one, a found or named one, or one on the move** never disappears into a group pin, and keeps its own clickable pin.
5. **Two-click flow on a group:** click selects all (the group's tickets are then selected, so they fan out round the group's place); a click on one of the fanned pins selects that one alone; clicking empty floor folds it back.

Each line has a test in the task that owns it (Tasks 1, 1, 4, 2, 2).

---

## File Structure

- `packages/web/src/factory/zoomLevel.ts` — add `'map'`, `MAP_Z`, three-level `levelOf`, `CamHold`, `turns(level)`.
- `packages/web/src/factory/mapPins.ts` (new) — which tickets are pinned alone, which grouped, and where a fanned-out pin goes.
- `packages/web/src/factory/renderer.ts` — the view owns the level, holds its camera through `CamHold`, refuses to orbit at the map, passes `level` on the surface; `Hit` gains `group`; `pickSeen` asks `eye.pinAt` first.
- `packages/web/src/factory/skins/skin.ts` — `Surface.level?`, `SkinEye.pinAt?`, `ViewState` reads `hoverPin`.
- `packages/web/src/factory/skins/three/plain.ts`, `machines.ts`, `world.ts` — flat footprints, nothing standing, at the map.
- `packages/web/src/factory/skins/fleex3d.ts` — paints labels and pins at the map, answers `pinAt`, lists the titles of a hovered group.
- `packages/web/src/factory/FactoryPage.tsx` — a group hit: press takes the group in hand, click selects it, hover sets `hoverPin`.
- `packages/web/src/factory/shots/shots.ts` — a `3d-map` shot.

---

### Task 1: The map level and the camera hold

**Files:**
- Modify: `packages/web/src/factory/zoomLevel.ts`
- Test: `packages/web/src/factory/zoomLevel.test.ts`

**Interfaces:**
- Produces: `type Level = 'close' | 'working' | 'map'`; `MAP_Z = 22` (pixels per tile; first guess, tuned live); `levelOf(z, edit, was): Level` (three levels, same ±5 % hysteresis at each threshold); `turns(level: Level): boolean` (false at map); `class CamHold { hold(cam: { yaw: number; tilt: number }, level: Level): void }`, which on entering map saves `{yaw, tilt}` and sets `yaw = 0`, `tilt = TILT_MAX`; while at map keeps them there; on leaving map restores the saved pair once and forgets it.
- `restHeight`/`armHeight` treat `map` like `working`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('the map level', () => {
  it('map when zoomed out past MAP_Z, working between, close above CLOSE_Z', () => {
    expect(levelOf(MAP_Z * 0.8, false, null)).toBe('map');
    expect(levelOf((MAP_Z + CLOSE_Z) / 2, false, null)).toBe('working');
  });
  it('no flicker round MAP_Z', () => {
    expect(levelOf(MAP_Z * 0.97, false, 'working')).toBe('working');
    expect(levelOf(MAP_Z * 1.03, false, 'map')).toBe('map');
    expect(levelOf(MAP_Z * 0.94, false, 'working')).toBe('map');
    expect(levelOf(MAP_Z * 1.06, false, 'map')).toBe('working');
  });
  it('a jump from close to far lands on map, and back on close', () => {
    expect(levelOf(MAP_Z * 0.5, false, 'close')).toBe('map');
    expect(levelOf(CLOSE_Z * 2, false, 'map')).toBe('close');
  });
  it('build mode is close even at map zoom', () => { expect(levelOf(MAP_Z * 0.5, true, 'map')).toBe('close'); });
  it('no turning at the map', () => { expect(turns('map')).toBe(false); expect(turns('working')).toBe(true); });
});

describe('CamHold', () => {
  it('straightens at the map and gives back yaw and tilt after', () => {
    const h = new CamHold(), cam = { yaw: 0.7, tilt: 0.6 };
    h.hold(cam, 'map'); expect(cam).toEqual({ yaw: 0, tilt: TILT_MAX });
    h.hold(cam, 'map'); expect(cam).toEqual({ yaw: 0, tilt: TILT_MAX });
    h.hold(cam, 'working'); expect(cam).toEqual({ yaw: 0.7, tilt: 0.6 });
  });
  it('a change made at the map does not stick, and is not what comes back', () => {
    const h = new CamHold(), cam = { yaw: 0.7, tilt: 0.6 };
    h.hold(cam, 'map'); cam.yaw = 1.2; h.hold(cam, 'map'); expect(cam.yaw).toBe(0);
    h.hold(cam, 'close'); expect(cam).toEqual({ yaw: 0.7, tilt: 0.6 });
  });
  it('leaves the camera alone away from the map', () => {
    const h = new CamHold(), cam = { yaw: 0.3, tilt: 0.8 };
    h.hold(cam, 'working'); h.hold(cam, 'close'); expect(cam).toEqual({ yaw: 0.3, tilt: 0.8 });
  });
});
```

- [ ] **Step 2: Run** `cd packages/web && npx vitest run src/factory/zoomLevel.test.ts` — Expected: FAIL (`MAP_Z`, `turns`, `CamHold` not exported).
- [ ] **Step 3: Implement** in `zoomLevel.ts` (import `TILT_MAX` from `./eye`). `levelOf` decides from `was` with the margin on whichever threshold the zoom crosses; from `null` the zoom alone.
- [ ] **Step 4: Run** the same command — Expected: PASS, and the existing level tests still pass.
- [ ] **Step 5: Commit** `Factory 3D: a map level, and a camera that straightens for it`.

---

### Task 2: Which tickets are pinned alone, which grouped

**Files:**
- Create: `packages/web/src/factory/mapPins.ts`
- Test: `packages/web/src/factory/mapPins.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface PinIn { id: string; box: string | null; x: number; y: number; alone: boolean; selected: boolean }
  export interface Pin { key: string; ids: string[]; x: number; y: number; box: string | null; fan: number | null }
  export function pinsOf(tickets: readonly PinIn[], centre: (box: string) => { x: number; y: number }): Pin[];
  export function fanAt(i: number, n: number): { dx: number; dy: number }; // unit circle offset, first one up
  ```
  `box` is null for a ticket on the move (belt, arm, bridge, toll, loose). `alone` = waits for you, found or named. A ticket with no box or `alone` gets its own pin at its `x, y` (`key` = its id, `fan` null). Of the others in one box: the unselected ones make one pin at the box's centre (`key` = `box:<id>`, `ids` in the order given); one unselected ticket alone in its box gets its own pin at the centre. The selected ones of a box that also has a group pin, or of a box with two or more selected, each get a pin at the box's centre with `fan` = their index among the selected of that box (the painter spreads them on `fanAt`, a radius in pixels). Pins come out in input order of their first ticket.

- [ ] **Step 1: Write the failing tests**

```ts
const C = () => ({ x: 10, y: 5 });
const T = (id: string, box: string | null, o: Partial<PinIn> = {}): PinIn => ({ id, box, x: 1, y: 2, alone: false, selected: false, ...o });
it('the tickets at rest in one box make one pin at its centre', () => {
  expect(pinsOf([T('a', 'z'), T('b', 'z'), T('c', 'z')], C)).toEqual([{ key: 'box:z', ids: ['a', 'b', 'c'], x: 10, y: 5, box: 'z', fan: null }]);
});
it('one ticket in a box is its own pin', () => { expect(pinsOf([T('a', 'z')], C)).toEqual([{ key: 'a', ids: ['a'], x: 10, y: 5, box: 'z', fan: null }]); });
it('never grouped: waits for you, found or named, on the move', () => {
  const p = pinsOf([T('a', 'z'), T('b', 'z'), T('y', 'z', { alone: true }), T('m', null)], C);
  expect(p.map((q) => q.ids)).toEqual([['a', 'b'], ['y'], ['m']]);
  expect(p[1]).toMatchObject({ x: 1, y: 2 }); expect(p[2]).toMatchObject({ x: 1, y: 2, box: null });
});
it('the selected tickets of a box fan out round its centre', () => {
  const p = pinsOf([T('a', 'z', { selected: true }), T('b', 'z', { selected: true }), T('c', 'z')], C);
  expect(p.map((q) => [q.key, q.fan])).toEqual([['a', 0], ['b', 1], ['box:z', null]]);
});
it('fanAt spreads n pins on a circle, the first up', () => {
  expect(fanAt(0, 4)).toEqual({ dx: 0, dy: -1 });
  const pts = [0, 1, 2].map((i) => fanAt(i, 3)); expect(new Set(pts.map((p) => `${p.dx.toFixed(3)},${p.dy.toFixed(3)}`)).size).toBe(3);
});
```

- [ ] **Step 2: Run** `npx vitest run src/factory/mapPins.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `mapPins.ts` (no three.js, no DOM).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `Factory 3D map: which tickets are pinned alone, which grouped`.

---

### Task 3: The view owns the level and holds its camera

**Files:**
- Modify: `packages/web/src/factory/renderer.ts` (`cam`, `orbit`, `straighten`, `draw`, the surface it hands the skin)
- Modify: `packages/web/src/factory/skins/skin.ts` (`Surface.level?: Level`)
- Modify: `packages/web/src/factory/skins/fleex3d.ts` (`ground` reads `on.level`)
- Test: `packages/web/src/factory/renderer.test.ts`

**Interfaces:**
- Consumes: `levelOf`, `CamHold`, `turns` (Task 1).
- Produces: `FactoryView.level: Level | null` (null for a flat skin); `Surface.level` set from it. In `draw`, right after `constrain`, when `this.skin.eye`: `this.level = levelOf(this.cam.z, !!st.edit, this.level); this.hold.hold(this.cam, this.level)`; with no eye: `this.hold.hold(this.cam, 'close'); this.level = null` (a skin switch away gives the camera back). `orbit` and `straighten` do nothing when `this.level === 'map'` (`!turns(level)`). The skin's `ground` uses `on.level ?? levelOf(...)` (the shots harness and the picker paint without a view level) and keeps `this.level` only as the level last shown, for the fade.

- [ ] **Step 1: Write the failing tests** in `renderer.test.ts`, with a view on a jsdom canvas and a stub skin that has an `eye` (`{ heightOf: () => 0 }`) and no-op paint methods (extend `FleexSkin`, override `get eye()`):

```ts
it('zoomed out to the map, the camera looks straight down, and turns back as it was when zoomed in', () => {
  const v = eyeView(); v.cam = { x: 10, y: 10, z: 60, yaw: 0.5, tilt: 0.7 };
  v.draw(state(), 0); v.cam.z = MAP_Z * 0.5; v.draw(state(), 0);
  expect(v.level).toBe('map'); expect(v.cam.yaw).toBe(0); expect(v.cam.tilt).toBe(TILT_MAX);
  v.orbit(0.3, -0.2); expect(v.cam.yaw).toBe(0);
  v.cam.z = 60; v.draw(state(), 0);
  expect(v.cam.yaw).toBe(0.5); expect(v.cam.tilt).toBe(0.7);
});
it('entering build mode at map zoom gives the camera back', () => {
  const v = eyeView(); v.cam = { x: 10, y: 10, z: MAP_Z * 0.5, yaw: 0.5, tilt: 0.7 };
  v.draw(state(), 0); v.draw(state({ edit: true }), 0);
  expect(v.level).toBe('close'); expect(v.cam.yaw).toBe(0.5);
});
```

  (`eyeView()`/`state()` are local helpers in the test file; `constrain` must not clamp `z` above `MAP_Z * 0.5` for the layout used: give it a floor large enough, e.g. 200 × 120 tiles, and a view 800 × 600.)
- [ ] **Step 2: Run** `npx vitest run src/factory/renderer.test.ts` — Expected: FAIL (`level` undefined).
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** — Expected: PASS; then `npx vitest run src/factory` — all pass.
- [ ] **Step 5: Commit** `Factory 3D: the view owns the level and straightens its camera at the map`.

---

### Task 4: The world at the map, and the pins painted and picked

**Files:**
- Modify: `skins/three/plain.ts` (`plain(v, root, flat = false)`: at the map a footprint 0.04 high in the kind's colour, the zone's tray as at working, no sprite, no stack light; `plainKey` unchanged, the map key is `map|` + it), `skins/three/machines.ts` (`keyOf`/`modelOf` for `'map'`), `skins/three/world.ts` (at map: crates hidden, arm rigs and bases hidden, `hall.plain(true)`), `skins/fleex3d.ts`, `skins/skin.ts` (`SkinEye.pinAt?(sx, sy): { ids: string[]; key: string } | null`; `ViewState.hoverPin?: string | null`), `renderer.ts` (`Hit` ticket form gains `group?: string[]; pin?: string`; `pickSeen` with tickets asks `eye.pinAt` first: one id → `{ ticketId }`, several → `{ ticketId: ids[0], group: ids, pin: key }`), `FactoryPage.tsx`, `shots/shots.ts`
- Test: `packages/web/src/factory/renderer.test.ts`, `packages/web/src/factory/mapPins.test.ts` (painter-free parts only)

**Interfaces:**
- Consumes: `pinsOf`, `fanAt` (Task 2); `FactoryView.level`, `Surface.level` (Task 3); `signOf`, `signBg` (`signs.ts`), `LIGHT_COLOR`, `lightOf` (`ticketLight.ts`), `TYPE_COLORS`, `needsHuman`.
- Produces, in `Fleex3DSkin`, at `level === 'map'` only:
  - `top()` paints, over the world: for every box with a sign, its name at a fixed 12 px bold on a plate filled with `signBg(color)` (zones: white plate, dark text), centred on the box's top edge projected; then the pins.
  - Pins: built each frame by `pinsOf` from every `Placed` the scene has (the same walk as `marks()`), `box` = the id of the box that holds it at rest (station places/deciding/stuck/aside/quays, status slots/out/quays, zone and dock held/quays, port held), null for belts, bridges, arms, tolls, loose; `alone` = `needsHuman(t) || p.found || S.named has it`; `selected` = `p.selected`. A single pin: a 20 px disc in the type colour with a 3 px ring in `LIGHT_COLOR[lightOf(t)]`; a group pin: 24 px disc in the zone/box's sign colour, a white count, ring grey; a fanned pin is drawn at the centre + `fanAt(i, n)` × 30 px with a thin line back to the centre. Tickets that wait for you carry their title (`names()` already adds them at working: do the same at map). `names()` at the map: only the selected ticket and the "all names" toggle.
  - A hovered group (`st.hoverPin === pin.key`) lists its titles in a plate next to it, `names()`' plate look, at most 8 lines then `+N more`.
  - `pinAt(sx, sy)`: the pin painted last whose disc contains the point (radius + 4 px), from the pins of the last frame; null when not at the map.
- `FactoryPage.tsx`: on press, a hit with `group` puts `group` in hand (`press.current.group = hit.group`); released without a drag it does `setSelection(ticketsSel(hit.group))` and opens no peek; on hover a hit with `group` sets `live.hoverPin` to the pin's `key` (as `pinAt` returns it; the `Hit` carries it as `pin?: string`) and hides the single-ticket tip; `hoverPin` goes into the view state.
- Shots: `3d-map` at `cam.z = MAP_Z * 0.8`.

- [ ] **Step 1: Write the failing tests** in `renderer.test.ts` with the Task 3 stub skin, its eye given a `pinAt`:

```ts
it('at the map a pin of several answers the pointer as a group', () => {
  const v = eyeView({ pinAt: () => ({ ids: ['a', 'b'], key: 'box:z' }) }); v.cam.z = MAP_Z * 0.5; v.draw(state(), 0);
  expect(v.pick(100, 100, state(), true)).toEqual({ ticketId: 'a', group: ['a', 'b'], pin: 'box:z' });
});
it('a pin of one is that ticket', () => {
  const v = eyeView({ pinAt: () => ({ ids: ['a'], key: 'a' }) }); v.cam.z = MAP_Z * 0.5; v.draw(state(), 0);
  expect(v.pick(100, 100, state(), true)).toEqual({ ticketId: 'a' });
});
it('in build mode pins are not asked', () => {
  const v = eyeView({ pinAt: () => ({ ids: ['a'], key: 'a' }) }); v.cam.z = MAP_Z * 0.5;
  expect(v.pick(100, 100, state({ edit: true }), false)).not.toMatchObject({ ticketId: 'a' });
});
```

  And in `mapPins.test.ts`, the Review Focus #3 contract on the page's side is the existing multi-ticket drop (`groupTarget`): no new test there; it is checked live (Step 6).
- [ ] **Step 2: Run** `npx vitest run src/factory/renderer.test.ts` — Expected: FAIL (`group` absent).
- [ ] **Step 3: Implement** the view and page parts, then the world and the skin as in Interfaces.
- [ ] **Step 4: Run** `npx vitest run src/factory` — Expected: PASS. `npm run lint` from the repo root — Expected: exit 0.
- [ ] **Step 5: Commit** `Factory 3D map: flat footprints, fixed-size names and ticket pins, grouped per box`.
- [ ] **Step 6: Look** — the shots page (`/scripts/factory-shots/index.html`, `await window.shoot('3d-map')`): footprints in colour, every container named level, pins readable, group pins with a count; then in the factory page: zoom out to the map, the view straightens; hover a group, click it (its tickets fan out), drag it to a zone; zoom back in, the yaw and tilt come back.

---

## Rulings made while planning

- The view, not the skin, owns the level: it holds the camera the spec says must change (`view.cam`), and picking, panning and `toWorld` read that camera. The skin reads the level from the surface. — Cost if wrong: a one-frame lag would be the alternative's bug; here, none.
- The switch to straight down is a cut covered by the existing 180 ms fade, not a tilt that eases with the zoom. — Cost if wrong: the turn feels abrupt; an eased tilt can be added in `CamHold` alone.
- Fan-out is what selection already does: a group pin clicked selects its tickets, selected tickets are never grouped, so they are drawn round the group's place. Clicking elsewhere clears the selection and they fold back. — Cost if wrong: none beyond the spec's own wording.
- `MAP_Z = 22` px per tile, a first guess (the working shot is at 28, the floor seen whole from about 18). — Tuned live.
