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

- A label moved away from what it names: you can no longer tell what belongs to what. (The first version stacked
  overlapping plates upward so none was hidden; seen live, the piles drifted far from their elements and the floor was
  unreadable. Revised 2026-12-07.)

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

- On every element, one short line pinned where it stands, never moved: a station's name, a zone's name, a departure's
  destination, an arm's rule, a gantry's or a toll's first line ("· N more" when it has others). A dark label edged in
  the kind's colour; rules in the mono font.
- Where two labels would cover each other, the nearer keeps its line and the other becomes a dot of its colour on its
  element; zooming in brings it back.
- The element under the pointer shows all it says (the table above, three lines at most, then "…") on a plate over
  it, on a stem down to its top (`heightOf`; a gantry: its beam).

## Key

Option is followed as Space already is in `FactoryPage.tsx` (keydown / keyup, released on window blur), and handed to
the skin in the view state (`ViewState`), as a new flag. Only the 3D skin reads it.

## Left to the builder

Exact sizes, the plate's colours, the stacking algorithm.
