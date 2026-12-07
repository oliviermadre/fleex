# Factory 3D — the Option overlay: every element's configuration, while Option is held

## Why

Seen from afar, the 3D skin reads worse than the flat Fleex and Neon skins: what is painted on the machines is too small.
As in an RTS or an action RPG (hold ALT, the health bars and names show), holding Option shows, over the floor, the
basic configuration of every element that has one.

## Goals

- One plate per configured element, of a fixed size on the screen: readable at any zoom, from any angle.
- Shown on keydown of Option (Alt), gone on keyup. It also shows while the camera is turned with Option + drag.

## Non-goals

- Live state (what runs, what waits, errors).
- An "always on" toggle (may come later).
- The flat skins.
- Plain belts, labels and areas: they already are words on the floor.

## Anti-goal

- Hiding a plate because it overlaps another: nothing is left out.

## Approaches

- **A (chosen)** — plates painted on the layer the 3D skin already paints over its picture, where the tickets' names
  are drawn (`skins/fleex3d.ts`, `top()`, after `names`). Sharp, fixed pixel size, same look as the tickets' names; the
  texts already exist for the flat skins. Overlaps are ours to handle.
- **B** — HTML elements over the canvas: easy to style, but each must be moved at every frame while the camera turns;
  with a hundred machines it risks stuttering.
- **C** — billboards in the 3D scene: they shrink with distance like everything else, which does not solve the problem.

## What each plate says (Claude's calls, to correct)

Every text below is already computed for the flat skins; it is reused, not rewritten.

| Element | Plate |
|---|---|
| Station | a dot of its kind's colour, kind (AGENT, SKILL…), name, model |
| SET STATUS station | the status it sets |
| Zone | name, release (manual / auto / batch), limit |
| Desk / intake | kind or source, name |
| Set gantry | what it writes (`status → reviewing`) |
| Toll | its rules (`reject: fix`, or `✓ …` in pass mode) |
| Arm | its rule (the tag the flat skin writes over an arm) |
| Exit, teleporter | name; for a teleporter, where it leads |

## Look

- A dark plate, edged in the kind's colour; rules in the mono font.
- A stem from the plate down to the top of the element (its height from the world: `heightOf`, the gantry's beam).
- Drawn from the farthest to the nearest; a plate that overlaps one already placed is moved up, its stem longer.
- At most three lines a plate; past that, "…".

## Key

Option is followed as Space already is in `FactoryPage.tsx` (keydown / keyup, released on window blur), and handed to
the skin in the view state (`ViewState`), as a new flag. Only the 3D skin reads it.

## Left to the builder

Exact sizes, the plate's colours, the stacking algorithm.
