# Factory 3D — readable at every zoom: three levels of detail

## Why

At the zoom the user works at, the 3D skin reads worse than the flat Fleex skin (screenshots compared 2026-12-07): the
names are painted small on dark headers seen at an angle, every station looks like every other (white boxes, desks,
robots), zones are pale rectangles on a floor of the same tint, and the tickets are tiny crates. The skin has the most
potential of all, but today it is a show, not a tool.

What the user needs from the floor, at a glance, in this order:

1. **Where the tickets are**, and find one fast; know its state; grab it and drag it across the floor.
2. **What each one is in** (the station or zone that holds it).
3. **Where it stands in its flow**: the steps and which way things go.

Configuration (models, rules, release modes) is not read on the floor: it is behind opening an element (the double-click
that exists), like a game's inventory.

## Goals

- The three needs above met at the working zoom, and at the map zoom (the whole floor on screen).
- A ticket is readable and grabbable at every zoom.
- Up close, the current detailed 3D (desks, robots, arms, animations) stays: it is appreciated, not used daily.

## Non-goals

- Showing configuration on the floor (the Option overlay was tried twice and reverted, 2026-12-07).
- Changing the flat skins.
- Colouring belts by "main path": a floor has no main path (several exits, abandon exits…). Belts stay neutral.

## Anti-goals

- A label moved away from what it names.
- A floor covered in text: titles show only where they earn it.

## The three levels (RTS-style: the representation changes, not only the size)

### Close (detail)

Today's 3D, unchanged: machines with their desks, robots, arms, painted plates, the beacon, the stamp, the toll.

### Working (the default zoom) — "volumes and signs" (mock-up A, `flow-v2.html`)

- **Stations**: a plain block in relief, tinted in its kind's colour (`EXEC` in `skins/three/parts.ts`), no desks or
  robots. A **standing sign** on it: the kind's icon and the station's name, white on the kind's colour, large. Its
  light and beacon stay.
- **Zones**: a tray with a coloured rim (their colour as today), and a standing sign with the name and a **counter** of
  the tickets in it.
- **Docks, exits, teleporters, status stations, gantries, tolls**: same treatment: a simple volume in their colour and a
  sign with the name (a departure: where it leads). The gantry and the toll keep their recognisable shape, simplified.
- **Belts**: dark, with their moving chevrons, on a **neutral floor** that recedes (less contrast than today, so belts
  and trays stand out).
- **Arms**: a simple marker of where a ticket is taken, no rig.
- **Tickets** (mock-up B, `tickets-v2.html`): **bigger crates coloured by type** (as today's `typeColor`, with the
  type's icon on the face), and a **state light** on top: red failed, amber waits for you, green runs, grey otherwise
  (waits, travels). They scale with the zoom.
- **"Waits for you"** means `needsHuman(t)` in `types.ts`, the rule the factory's "waiting for you" count and the console
  already use: a decision, a question, a failure, set aside, lying on the floor. *(Claude's call: the floor agrees with
  the count shown above it.)* Those tickets show their title permanently and are never grouped; any other ticket shows
  its title on hover.
- **Today's name boxes** (`names()`: favourites, the selection, the filter's `named` set, the "all names" toggle) keep
  working at this level, drawn over the new crates. *(Claude's call: they are what the user turns on to find tickets;
  removing them would take a tool away.)*

### Map (zoomed out, the whole floor) — "plan with grouped tickets" (mock-up C, `map-v2.html`)

- The camera **straightens to look straight down** and volumes flatten to coloured footprints (same colours as the
  working level). The tilt the user had set comes back when zooming in again.
- Each container keeps a **label of fixed size on the screen** (its name).
- Tickets become **pins of fixed size on the screen** (type icon, ring in the state's colour).
- **Grouping**: the tickets **at rest in one box** (a zone, a station, a dock, an exit, with the quay lines of its arms)
  become **one pin with a count**. Hover lists their titles.
  - **A group pin is a group of tickets**, as the floor already knows them (several tickets selected together, the
    group actions of the console, a drag that moves them together and drops them where there is room for many):
    clicking it **selects them all** (the group actions apply); **dragging it moves them all**, through that same
    multi-ticket drag.
  - To take **one** ticket out, the selected group pin **fans out**: its pins spread in a small circle round it, each
    a ticket that can be clicked, opened or dragged alone; clicking elsewhere or zooming folds it back.
    *(Fan-out: Claude's call. Group = selection and group drag: the user's, 2026-12-07.)*
- **Never grouped**: tickets that wait for you (above), the selected ones, the ones a filter finds or names, and tickets
  on the move (on a belt, in an arm, on a bridge or a toll, lying loose): each keeps its own pin; those that wait for you
  keep their title. *(Claude's call: finding a ticket is need #1; a found ticket must not hide in "+7".)*
- **Camera**: straight down and **north up** (yaw back to 0, so labels read level); turning and tilting are off at this
  level. Zooming back in restores the yaw and tilt the user had. The view's own camera (`view.cam`) is what changes, so
  picking, panning and `toWorld` follow it without a second camera. *(Claude's call.)*
- `names()` boxes at this level: only for the selected ticket and for the "all names" toggle when it is on.

### Between levels

The levels follow the zoom: a short cross-fade around each threshold, no jump. Thresholds are expressed as how large a
floor tile is on screen.

## Build mode

Build mode keeps today's close look at every zoom (no simplified models, no top-down camera): placing arms, ghosts and
machine picking rely on the detailed models. *(Claude's call: the levels are for operating the floor; building is rarer
and already works. Cost if wrong: building zoomed out keeps today's readability.)*

## Interactions (every level)

- Click selects, double-click opens (the "inventory"), drag moves a ticket: the existing picking (`seat`, `pickSeen`),
  extended to the working crates and to the map's pins.
- Hover a ticket: its title.

## Constraints

- three.js stays lazily loaded; pure logic (levels, grouping, what a sign says) lives in three-free modules, tested.
- The flat skins and the scene (`scene.ts`) are not changed, except to expose what the levels need.
- No server change.

## Approaches (how to build it)

1. **(chosen)** Evolve the existing 3D skin with three levels of detail: close = today's models; working = simplified
   volumes and sign meshes; map = a top-down camera, with labels and pins painted on the flat layer the skin already
   paints tickets' names on. Continuous zoom in one view, reuses the scene, the positions, the picking and that layer.
2. A 3D working level, then hand the map over to the flat 2D renderer under a threshold: less code for the map, but the
   flat skin's look is neither the working level's nor the grouping, and the switch between two engines shows.
3. A new "readable 3D" skin beside the current one: breaks nothing, but loses the continuous zoom from detail to work.

## Left to the builder

- Exact thresholds (to tune live with the user), fade length, sizes, the simplified shapes of each kind, sign
  typography, the floor's neutral tint.
- How the working level is built in three.js (separate models per level, or the same model with parts hidden).
- The order of delivery: the working level first is the natural cut (it is where the user works).
