# Factory (experimental)

A floor of machines that the tickets handed over to it travel through: belts, arms (optionally with conditions on
the ticket or on the outcome of the station it leaves), stations (an agent, a skill, a panel, a human gate, or a status change), zones
and exits. Nothing is routed in advance: a ticket reacts to what it stands on. The concept and its interactive
mock-up are in `docs/factory/`.

An arm takes a ticket when all its conditions hold (`conditions.ts`): on the outcome, the type, the board, the tags,
whether it is a favourite (is / is not), and on the priority and the complexity, which are ordered (at least, at most,
above, below, between). With no condition it takes what the arms next to it leave. Floors saved with the earlier single
`filter` are still read, and rewritten as conditions at their next save.

Arms and tolls can also look at the links of a ticket (#842): its repositories (has any of, all of, exactly, none of,
or how many), its pull requests (at least one, every one, none, with state, CI and merge ticks that must all hold on
one same pull request), how many open pull requests it has, and whether it links a GitHub issue or a Slack message.
Pull requests are read on GitHub (`readPrs`, the PR chip's adapter, 15 s cache) only for a ticket an arm or a toll
that looks at them is in front of: at once, then every 30 s. Until GitHub answers, a condition on them is not known
(`evaluate` returns `unknown`), and no arm of that departure takes the ticket; when GitHub fails, it does not hold, the
ticket follows the other arms, and the snapshot carries the error. A toll rejects when any condition holds, or, with
`mode: 'pass'`, lets through what all of them hold for and rejects the rest. Dispatch stations do not offer these
fields: they decide at once and cannot wait for GitHub.

Any arm can be given a name (`name`, 40 characters at most), written by it on the floor. The arms that take out of a
zone are also lettered A, B, C… clockwise round it from its top left corner (`arm-letters.ts`, mirrored in the page's
`armLetters.ts`): the floor shows its name, or its letter when it has none. A ticket waiting in a zone can be released by one of them
(`release(ticketId, arm)`, `POST …/release { arm }`, `fleex factory ticket release 42 --arm B`, Release › A / B / C on
the command card; a zone selected with several arms lets out every ticket waiting in it by the arm picked): it remembers the arm (`releasedTo`), that arm alone takes it out, whatever its conditions, and it
is forgotten as soon as the ticket changes machine. An arm picked that is no longer on the floor is ignored: the
ticket leaves as any released one does.

An arm takes a little over a second to swing one way, and a ticket that is done in a station rests there a second
before an arm may take it: the floor is meant to be watched. The page draws the swing itself between two snapshots.

The engine moves things four times a second and the page reads the floor every 600 ms, while it draws sixty times a
second. So what moves is not drawn where it was last said to be, which would stand still and jump: an arm keeps turning
at its own pace (`armMotion.ts`), and a ticket on belts follows what was last said along the belts themselves, at their
pace, a fraction of a second behind (`ticketMotion.ts`; the snapshot carries `beltSpeed` and `fastBelt` for it).

An agent or skill station can run on another model than its persona's (`model` on the station; a skill's persona is the
one the skill belongs to).

When a station's agent asks a question instead of answering, the ticket waits in the station, pulsing with a "?".
It leaves only by an arm filtered on the reserved outcome `question` (an unfiltered arm leaves it alone, so an
unanswered ticket never carries on down the normal path). A Factory run creates no mention and no workflow step run,
so the ticket view's usual cards never see it: a card at the foot of the ticket's thread says it waits for you and
carries the action (Run again, the gate's outcomes). Replying to a question gives the ticket back to the station that
asked it (see "In the Work view").

The floor grows with what is built: it is what is built plus a margin, so there is always room to extend it. In the
page it is the map, as in a strategy game: it takes the shape of the view, the view cannot zoom out past the point
where the floor fills it nor move beyond the floor's edge (`FactoryView.constrain`). The minimap frames the layout
alone, never the view (#837): out of build mode it holds still and only the view's rectangle moves on it, leaving
it when zoomed far out; in build mode it follows the map as it grows.

Moving the view is the same in build mode and out of it: Space and a drag (or a drag with the right button), the arrow
keys, the minimap, and the edges of the page (`edgeScroll.ts`). Within 10 px of an edge (against the app's navigation,
under the top bar, at the right and at the bottom of the window, under the console) the view glides that way, faster
the closer the pointer is, and the pointer turns into an arrowhead towards the edge; not while it is over a control.
A plain drag never moves the view: it is for tickets and machines.

Out of build mode a drag that starts anywhere but on a ticket draws a frame, and the frame takes tickets only
(machines are selected in build mode, where the same drag takes them). While it is dragged, the tickets inside it are
ringed in its colour: what is ringed is what will be selected (`pick.ts`). Several tickets selected together have their
own menu on the command card, each command where a single ticket has it (Release, Run again, Star, Give back, Set
aside), acting on those of them it applies to; giving several back is asked first. Dragging one of them moves them
all, into a zone, a station or an exit.
Where two belts must cross, a **bridge** tile carries each ticket straight across. A bridge has no direction of its
own: a ticket crosses it the way it arrives, in any of the four directions, on the east-west lane or on the north-south
one. The page draws each lane the way the belts (or the arm) that feed it send tickets across.

A **fast belt** (`fast` on a belt) carries a ticket twice as fast (`FAST_BELT`). It is laid like a belt (Build › Move ›
Fast belt); laid over belts already there, it speeds them up, and belts selected in build mode are sped up or slowed
down from the command card. It shows its speed three ways: its chevrons come in pairs, in blue, and run twice as
fast; its rails are blue too, which reads from far and on the minimap. A bridge has no speed of its own either: each
lane goes at the speed of the belt that feeds it (fed by an arm, of the belt it leads to), in the engine (`fastLane`)
and on the page (`bridges.ts`), where that lane then looks like a fast belt while the other keeps its own look.

In build mode every change to the
floor can be taken back and put back (Ctrl+Z, Ctrl+Shift+Z); that history lives in the page and is gone on reload. A selection of
machines can be copied, cut and pasted (Ctrl+C, Ctrl+X, Ctrl+V, then a click): the copies keep their settings and get
new ids.

A ticket is handed over by hand, from the Factory page. It lands in the **Inbound** zone (one per floor, created on
demand) and waits there: dragging it onto a belt or a machine is what starts it. There is no automatic intake.

## Desks: where a ticket is born

A **desk** (`kind: 'desk'`, Build › Area › Desk) is where a ticket is created on the floor itself, never through the
Work view. It was picked on `docs/factory/intake.html` (I1 for its look, N3 for how it is reached): a loading dock of
3 by 2 tiles, green, a badge with a plus, "NEW TICKET" over its name.

- **New ticket** on the command card (T, at the end of the first row with nothing selected) opens the creation form
  on the desk selected, else on the floor's first desk; with no desk on the floor the ticket is handed over without
  a target and lands in Inbound. A desk selected has New ticket where a zone has Release. Out of build mode a
  double-click on a desk opens the form too; its settings are Edit.
- The form is the Work view's whole new-task flow (`NewTask`, mounted by `FactoryDeskForm.tsx`): a title, a link that
  is recognised and imported, or a source to browse (GitHub issues and pull requests, Slack), then the composer. It
  runs on a draft of its own (`NewTaskDraftProvider`), so the Work view's draft is left alone; `onCreated` replaces
  opening the ticket in the Work view, and an import that already has a ticket opens that one in the workbench
  (`onOpenTicket`). A desk's `defaults` (board, type, priority) prefill the draft; the rest is as it is.
- Once created, the ticket is handed over to the Factory at the desk (`POST …/transfer` with the desk's id). It is
  released at once: the first arm that wants it takes it out. Nothing else can put a ticket into a desk (a drop, a
  move, an arm, a belt): `canTake` is false for it, and `transfer` is the only way in.
- Being born at a desk sets nothing on the ticket: its status is the form's (`doing`), its fields what was chosen.

## Webhooks: a desk fed over HTTP

A **webhook** (`kind: 'webhook'`, Build › Place › Webhook, #843) is a desk another tool calls: each
`POST /hooks/factory/<identifier>` that carries its key creates a real ticket (`CreateTicketUseCase`), handed over on
the webhook as a desk's is, and the first arm that wants it takes it out. `webhooks.ts` is all of it; the popup is
`FactoryWebhookPopup.tsx`.

- **The address.** `identifier` is a slug (`[a-z0-9]` words joined by dashes, 64 at most), unique among the webhooks
  of the floor: `normaliseLayout` refuses a layout with two, and gives one sent without (the CLI) its name's, suffixed.
  A paste or an import suffixes it too. The page builds the URL on its own origin and says LOCAL on the loop-back.
- **The key.** One per machine, `fx_wh_` + 32 hex, shown whole once (in the popup's state only), kept as its SHA-256
  (`factory_webhook_keys`), compared in constant time. Regenerating replaces it in one write; revoking deletes it. It
  is not a PAT: it opens nothing under `/api`, and no Fleex session or PAT opens a webhook.
- **The route** sits outside the auth middleware (`/hooks/` beside `/auth/` and `/health`): the key is checked in every
  mode, before the body is read (the route takes the raw stream; `bodyLimit` would refuse a large body before the key).
  Checks, the first that fails answers: Factory off 503, unknown identifier 404 (logged nowhere), no key or wrong key
  401, paused or board gone 503, more than 60 authenticated calls in a rolling minute 429 (in memory: it starts over
  with the server), over 64 KB 413, not JSON 415, not an object or a field wrong 422, a known `external_id` 200.
- **What it creates.** On the machine's board (never the caller's), in `backlog`, type and priority from the call or the
  machine, the caller's tags but `source:*` and `webhook:*`, plus `source:webhook` and `webhook:<identifier>`; an `url`
  ends the description (`Source: <url>`). Its creation is the webhook's (`actorType: 'agent'`, `Webhook · <name>`). A
  ticket created whose hand-over fails still answers 201, and goes to Inbound.
- **Idempotence.** `factory_webhook_tickets` reserves `(machine_id, external_id)` before the ticket is created (the
  unique key decides between two calls at once), then points it at the ticket. A ticket deleted since frees it.
- **The log and the counters.** `factory_webhook_calls`: the last 50 calls of the last 7 days, never a body;
  refusals of the same code and reason within a minute are one line (`repeat`). `factory_webhook_stats`: received and
  refused hour by hour, for RECEIVED / REFUSED over 24 h on the dock (the snapshot's `webhooks`, with `hasKey`).
- **Pause** is a station's switch (`off`, `POST …/machines/:id/power`). The emergency stop does not stop calls: the
  ticket waits on the dock.
- Nothing of it is in the layout but the spec: an exported floor carries no key, and an imported webhook comes with
  `imported` set (its popup says to make a key; the first key made takes it off).


## GitHub Intakes: issues of a Project, as tickets

A **GitHub Intake** (`kind: 'github'`, Build › Place › GitHub, #864) is a dock that reads the issues of a GitHub
Project (Projects v2) satisfying a filter, and creates a real ticket for each one that **enters** the filter, born on
the dock and released at once, as at a webhook. `github-intake.ts` is the service, `github-filter.ts` the filter,
`github-ticket.ts` what a ticket says, `github-project.port.ts` what it asks GitHub (the adapter reads it through the
machine's `gh`: `infrastructure/adapters/github-project.adapter.ts`); the popup is `FactoryGithubIntakePopup.tsx`.

- **The spec** keeps a Project (`ownerType`, `owner`, `number`, `title`) and a filter, never a view nor the URL pasted:
  a view or Project URL only prefills the form (`POST /api/factory/github/prefill`; a `filterQuery` in the URL wins
  over the view's saved filter). An empty filter is the whole Project. `slug` is set once, as a Scheduler's, and gives
  `github:<slug>`. `everySec` is one of 60, 300 (default), 900, 1800, 3600.
- **The filter** is always read and applied by Fleex (`github-filter.ts`), whatever GitHub could do: `field:value`,
  quoted values, `a,b` (any), `-field:` (none), `label:`, `assignee:`, `is:open|closed`, `no:`/`has:`. Anything else
  (`updated:`, comparisons, `@me`, free text) is refused with the part highlighted, so a station never imports a wrong
  set. A field removed from the Project after the save fails the pull.
- **A pull** reads every item of the Project (pages of 100, drafts, pull requests and archived items left out),
  keeps those the filter takes (`M`), and imports `M` minus what matched at the last successful pull (`known`, in
  `factory_github_state`). An issue that left the filter and comes back is imported again if it has no ticket. A
  creation that fails stays out of `known`, so the next pull tries it again; a pull that fails keeps `known` and says
  why on the dock; a rate limit stops every call until the time GitHub gives (15 min when it gives none).
- **Starting.** Nothing is pulled until Save and start. "New issues only" takes `known := M` and creates nothing;
  "Import existing" (`/preview`, then `/start` or `/import`) creates a ticket for every issue of `M` without one, by
  batches of 20, pulls suspended meanwhile; confirmation from 25, refused over 500. Stop import (and a server stop,
  told in the log at the next start) leaves the rest in `known`: Import existing takes it again. Changing the Project
  or the filter takes `known` again on the next tick and imports nothing (the log says how many match now).
- **Never twice.** An issue with a ticket anywhere (a `github_issue` link, compared without case, archived tickets
  included) is skipped and counted "already on floor". `factory_github_claims` reserves an issue before its ticket is
  created, so two intakes or two servers create one ticket; a ticket deleted frees its issue for Import existing.
- **The ticket.** Board, type and priority of the station, in `backlog`, the issue's title; a `github_issue` link, and
  the repository attached when Fleex knows it (`resolvedRepositories`), else a line says so. Tags: `source:github`,
  `github:<slug>`, `repo:<owner/name>`, one per Project field (`track:support-tma`; a text field is `<field>:yes`),
  `label:` and `assignee:` per value, `milestone:`, the issue's own type when the Project's Type field says nothing.
  The description: a provenance line (content written outside Fleex), the body, "GitHub fields" (full values),
  "GitHub Metadata" (as a manual import writes it), "GitHub thread" (every comment, bots included, minimized ones left
  out) and "Files copied from GitHub". A snapshot: nothing is synchronised after.
- **Files.** Attachments GitHub hosts (`github.com/user-attachments/…`, `github.com/<owner>/<repo>/assets/…`,
  `(private-)user-images.githubusercontent.com`) are copied into Fleex (100 MB each, 50 per issue, any type) and their
  links rewritten to `/api/files/<id>`. The token of `gh` goes to github.com only, never to the storage a redirect
  signs. One that fails keeps its link, followed by why, and the log says so. `/api/files/:id` shows images and PDFs
  only; anything else (SVG and HTML included) is downloaded (on the disk driver; Supabase redirects to its signed URL).
- **The log and the counters.** `factory_github_log` (7 days): created, already on the floor, created with files not
  copied, created without repository, could not create, pull failed, import, filter changed; consecutive empty pulls
  are one line. `factory_github_stats`: created and skipped hour by hour, for the dock's 24-hour counters (the
  snapshot's `githubIntakes`).
- Nothing of it travels with a floor: an imported GitHub Intake has no state, so it starts "Not set up".


## Items, and the intakes they come in by

An **item** is a conversation that came in from a source (Slack, Gmail, GitHub, or made by hand) and may ask
something of the owner. It is not a ticket: it has its own table, `factory_items` (migration 047), one row per
conversation, keyed by its source and its key there (`source_key`), and becomes a ticket only when a machine makes it
one (not built yet). Its content is not copied: a title, who it is from, a few lines (`excerpt`) and a link back.

- **On the floor** an item travels as a ticket does (belts, arms, zones, teleporters), saved in its own row
  (`machine_id`, `state`). Arms see it with the type `src:<source>` and the tag `source:<source>`, so a condition
  routes it. What only a ticket has is skipped: no status is set, a gantry leaves it untouched, and **an exit archives
  it** (soft delete,
  `archived_reason = 'exit'`). Archive (the command card, its card on the floor) archives it as junk; Give back does
  the same. It is never listed among the tickets the rest of Fleex leaves alone (`managedIds`).
- **A station runs on an item** (agent, skill, panel; a gate decides on it). There is no ticket: the run is one with a
  subject, as a routine's (`ticketId: null`), whose brief is the item in words (`item-brief.ts`, generic: source,
  author, title, messages, link, tags, the lines it came with, then what stations said about it before), under the
  heading "Factory item from <source>" (`RunSubject.heading`). The station's prompt and outcomes work as for a ticket:
  the item leaves by the outcome the agent names. An item has no thread, so each visit is kept in
  `factory_item_runs` (migration 048) with the agent's reply and the deliverable it produced (saved with no ticket, so
  it shows in Docs); its card lists them, under "What stations said". A question keeps it in the station; run again,
  the agent is told what it said before. A script station runs on an item too (see "Named actions, and the script station"). Item
  visits count with the tickets' runs: in a station's latest runs (`GET /api/factory/runs` reads both tables, an item
  by its title and source) and in the floor's figures and the cost layer (`computeStats`: an item's run has no ticket,
  so its cost is read by execution, `AgentEventStorePort.getExecutionsByIds`). An exit's counter counts the items
  archived there with the tickets it shipped.
- **An intake** (`kind: 'intake'`, Build › Area › Intake, picked on `docs/factory/intake.html`, I1) is a dock of 3 by
  2, one per source. Items come in through `POST /api/factory/items` (`FactoryEngine.ingest`): what the sources'
  connectors will call, and what **New item** (on the command card with the intake selected, or its popup's button)
  calls until they exist: a popup of its own, with what every item has and its source's fields. The intake's
  settings come in two parts. **Every source**: a name, its source, the quiet delay. **Its source only**: rules on
  that source's own fields, which its connector fills and an item carries in `fields` (`item-sources.ts`: a Slack
  channel, kind and bot; Gmail's To, Cc, labels, attachment; GitHub's repository, reason, draft; nothing for an item
  made by hand). What every item has (who from, title, text) is not filtered on: it says nothing of a source. A rule is
  a way, a field, an operator (`contains`; `is`, `is not` with values separated by commas) and a value; one with no
  value yet decides nothing. **Drop if** drops what it matches; **Keep only if** rules let in only what one of them
  matches. A new item goes to the first intake of its source that lets it in, in the order they were built; when none
  does it is **dropped**: saved archived with the reason `dropped`, counted at the first, and it never reaches the
  floor. Otherwise it waits in the intake **while its conversation moves**, and is let out once it has been quiet for the intake's delay (`quietSec`, two minutes unless
  said); an arm then takes it. A new message on a known key updates the item where it is (in its intake, it waits
  again); an archived item comes back to its intake. Nothing on the floor can put anything into an intake.
- **On the page** desks and intakes are one view of the scene (`DockView`, `dock` in `scene.ts`) that each skin
  paints (`dock` in `skins/fleex.ts`, which Neon inherits). An item is an object in relief, as a ticket is
  (`ticketToken.ts`), drawn from its source's mark instead of a type's icon, in its source's colour (`items.ts`). A
  dock shows two of what it holds, far enough apart that their icons do not touch, then a count. The marks: four capsules in a pinwheel for Slack, an envelope
  for Gmail, a cat's head for GitHub, a written sheet for one made by hand. These marks recall the sources; they are not their logos.
  An intake shows its source's mark in relief on its badge, `HELD` (what waits for its conversation to be quiet,
  drawn faded in the dock) and `DROPPED` (over 24 hours). A click on an item opens its card beside it
  (`FactoryItemPeek.tsx`): source, author, messages, its lines, what stations said, and Open, Open in <source>,
  Release, Archive. **Opening it** (Open, Enter, a double-click, a list) opens its popup (`FactoryItemPopup.tsx`):
  what every item has, edited (title, from, link, tags that arms read, text; `PATCH /api/factory/items/:id`), its
  source, messages and place read only; its source's part, its fields edited as they suit (each source will have
  its own part there as its connector comes); the item as the Factory holds it, as JSON; what stations said.

### An item's content, and what it delivered

Picked on `docs/factory/item-content.html` (A, A, A). gog gives a mail's HTML part as its text when the mail has no
text part: the Gmail adapter reads each pull twice (text, then `--body-format html`), keeps the text part (or the HTML
part read as text, `htmlToText` in shared) and the HTML part as sent. The whole of an item's latest message is kept
apart, in `factory_item_bodies` (migration 051), written when the message comes and not each time the item moves;
`GET /api/factory/items/:id/body` gives it (`kept: false` for an item made by hand, or kept before: its first lines,
read as text when they are HTML). Before that, only the first 2,000 characters of a mail were kept: such an item is
asked again from its source when it is opened or a station runs on it (`readItem`, `FactoryEngine.itemBody`; a mail:
`gog gmail thread get`, the Gmail API's thread, its parts decoded by the adapter), and its message is kept whole then.

A station running on a mail is told **its whole conversation**, asked again from Gmail at the start of the run: every
message, oldest first, each whole (20,000 characters at most each, 60,000 in all: past that the oldest are left out,
and the brief says so). Without its source (gog cannot read Gmail), the latest message as kept.

- **Its card** shows text, never HTML. When a station delivered something on it, the card's first button opens the
  latest deliverable ("Open delivered: …").
- **Its popup**: a band under the bar lists what it delivered, each deliverable a card to open (`DeliveredBand`).
  Content has two tabs for a mail (`ItemContent`): Text, its whole message, read only (an item made by hand keeps its
  text editable); Email, its HTML as sent, in a frame that runs nothing (`sandbox` without scripts, a CSP that fetches
  nothing) and opens links in a new tab. Images from the internet stay unloaded until Load images: loading them tells
  the sender the mail was opened.

### Tickets, items or both

The lists that hold both (Tab's list of the floor, what left by the exits) have a choice, **Tickets · Items · Both**,
each with its count (`KindChoice.tsx`). It narrows the list only: nothing is faded on the floor, unlike Tab's filters.
It is kept per list in the viewer's browser; Tab opens on the tickets, the exits' list on both.

### Archived items

Picked on `docs/factory/archived-items.html` (A, A, A). **Archived** on the floor's card (every intake) and on an
intake's card (what it let in) lists the items archived over the stats' period (`GET /api/factory/items/archived`),
the latest first, with how each left: **by hand** (Archive, Give back), **by an exit** (named when that was kept, since
an item archived at an exit keeps it), or **dropped by a rule** (hidden unless the filter asks). Filters: a title or
sender, intakes, how it left, sources. A line opens the item read only (`GET /api/factory/items/:id`: what it
delivered, its content, how it left, what the stations said); **Bring back** (`POST …/bring-back`,
`FactoryEngine.bringBack`) puts it in the intake it came in by, past the rules, with what it had.

### Gmail: a pulled intake

Gmail is the first source with a connector. It is **pulled**: Fleex asks it, rather than it telling Fleex
(`PULLED_SOURCES` in `item-sources.ts`). The Factory knows nothing of the tool that reads the mailbox: it asks a
`MailSourcePort` (`mail-source.port.ts`: `status()`, `search(query, since)`), and the one adapter today is gogcli
(`infrastructure/google/gog-mail.source.ts`), as for the agenda: installed and authorized on the server host
(`gog auth add you@example.com --services gmail --gmail-scope readonly`), run read-only, `FLEEX_GOG_ACCOUNT` and
`FLEEX_GOG_BIN` as for the agenda. Another tool would be another adapter; nothing else would change.

- A Gmail intake has **a query** (Gmail's search syntax) and **an interval** (`everySec`, five minutes unless said,
  one minute at least), and **no rules**: the query is the filter. Its popup says gogcli is required, with the setup
  steps until gog can read Gmail (`GET /api/factory/mail/status`), then its version and account.
- `IntakePuller` (`intake-puller.ts`, every 15 s) pulls each intake that is due: one `gog gmail messages search` with
  `(<query>) after:<epoch>`, from the intake's cursor minus ten minutes (for what Gmail indexed late), every page,
  each message's text, recipients and attachments (a flag an older gogcli does not know, `--include-recipients` before 0.44 or
  `--include-attachments` before 0.40, is dropped and the search run again). **The first time it sees an intake it only sets the cursor**: what
  was in the mailbox before stays there. Each message is ingested as an item of its thread (key: the thread id),
  naming the intake that saw it; its fields are To, Cc, labels, attachment. The cursor and the last error are kept in
  `factory_intake_pulls` (migration 050), not in the layout: a failed pull keeps its cursor, says why on the intake
  (`PULL FAILED` on the floor, the reason in its popup) and waits its interval. **Pull now** in the popup
  (`POST /api/factory/intakes/:id/pull`) does not wait.
- `ItemInput.at` is when the message came. A message no later than the last one known of its conversation is
  nothing new: a pull sees the same message twice, and an archived item stays archived until a new one comes. Without
  `at` (by hand, `POST /api/factory/items`), every entry is new, as before.
- **One mail is one item**, whichever intakes see it. The intakes of a source are **served in order** (`priority`,
  kept dense 1..n per source by the save; Earlier / Later in the popup). An item that waits on the dock of an intake
  served later is taken over by one served earlier that sees it too: the quiet delay is when that is settled. Once an
  arm took it out, it stays on its lane. An archived item that comes back goes to the intake it came in by, or to the
  one that saw it when that one is served first. A judgement (is it urgent?) is not a query: one intake, then a
  triage station whose outcomes lead to the lanes.



A station that runs something (an agent, a skill, a panel) works on as many tickets as it has places (`cap`). Nothing
queues inside it: full, it takes nothing more and what feeds it backs up on the belts. What is done and not yet taken
by an arm waits apart, and intake also stops when that piles up as high as the station is big.

A ticket can be **set aside** in its station, three ways: the agent asked a question, the run failed, or a human took
it off the station's hands (`POST /api/factory/tickets/:id/aside`, which stops a run in progress through
`ExecuteAgentUseCase.cancelExecution`). Set aside, it stays in the station, takes none of its places, and waits to be
**put back** (`POST …/put-back`): `again` gives it back to the station for another run with what is now in the thread,
`as` with an outcome sends it out by the arm of that outcome, as if the station had concluded it. Sending it to
another machine is a move, as for any ticket. A gate has nothing to set aside: it only waits for a human.

Such a station has a **switch** (`off` on its spec, `POST /api/factory/machines/:id/power`): off, it still takes
tickets in but starts nothing on them; what already runs finishes.

A decision at a gate (`…/resolve`, with an optional `reason`) is written in the ticket's thread in the human's name,
as a comment that creates no mention and so starts no agent.

## Machines, and the version of a layout

A station that is not a status station is drawn as a machine (`packages/web/src/factory/machineArt.ts`): a head plate
with an icon for what it is, a light, as many places as it works on tickets at once (six at most), and a hatched bay
for what is set aside. What is done has no tray: it goes to a quay (see "Quays, arms, zones and exits" below). It takes
5 by 4 tiles (the engine accepts 3 by 3 to
8 by 6). The light says: red the machine is off, green it is on, amber it is on and something in it is set aside; on a
gate, amber while something is to decide. On a machine that runs something it is the switch: a click turns it off or
on, and pointing at it says what runs, what is set aside and whether the exit is clear. The floor's glow follows the
light: amber around a machine that needs someone, a dimmer red around one that is off.

The four kinds that run something are told apart at a glance, as a gate is by its dashed amber edge (`KIND_LOOK`,
`bodyOf` in `machineArt.ts`). Each has a hue for its edge and its badge, its word over the name, and a body of its
own: an agent is violet, with round shoulders and an antenna; a skill is blue, with cut corners; a panel is orange, a
stack of three plates; a script is lime, a terminal window with its title bar. A free place says faintly what will
work there (a robot's head, a tool, three seats, a prompt). Seen from far the word goes and the shape and the hue
remain; the minimap paints each station in its hue. A panel's parts stand on its front plate and a script's under its
title bar, so both have a little less room than the other two.

A layout carries a `version` (`layout-versions.ts`). When what a layout means changes, the version goes up and a step
is added, as a migration is for a table. A change of shape is converted when the floor is loaded. A change of
geometry cannot be: the step returns null, the old layout is kept as an archived floor (`default@v<n>-<time>` in
`factory_floors`), the floor starts over with only Inbound, the tickets go back to Inbound, and the page says so once
(`notice` in the snapshot, `POST /api/factory/notice/ack`). Version 2 is the first such step: stations grew from 3 by 3.

**Odd sizes.** A machine of a fixed size is odd on both sides, so that what comes in and goes out lines up on its
middle row: a station is 5 by 5 (5 by 3 and 7 by 5 can be chosen too), a desk and an intake 3 by 3. Zones, exits and
areas are sized by hand. Nothing was migrated: a station built 5 by 4, a dock built 3 by 2, keep their size (the engine
accepts both) until they are given another in their popup (Size: it grows down and right, and says when there is no
room); no layout version was needed. A plan made from a workflow puts its first arm out on a station's middle row. The
status station is no longer offered in the build menu (a Set gantry on a belt does what it did); one already built
still works.

## Areas

An area (`kind: 'area'`) is a part of the floor named as a place, "Build line", "Rework": a rectangle of whole
tiles, a name, a colour, and where its name is written (in a corner, or over or under it). It is decor. The engine
ignores it, it takes no tile (machines stand on it, as on a label), and nothing in the data links it to the machines on
it. Two areas nest or keep apart, never cross: one lies wholly inside the other or they do not meet (`normaliseLayout`
refuses a layout where two cross; the page refuses to draw, move, resize or paste one across another).

It is changed in build mode only (Build › Place › Area): a drag draws it, it is resized by its sides and corners,
moved by its name (a drag elsewhere on the floor stays the frame that selects machines, which never takes an area),
selected by its name or by a click on one of its handles, which every area shows in build mode (the selected one's
first, else the innermost where two share an edge), edited in its popup and removed like a machine. The floor inside
an area is the floor: a click there clears the selection, as anywhere else; undo, copy and
paste work as for machines (`packages/web/src/factory/areas.ts`). Out of build mode it answers no click. The skins
paint it as a tinted slab bordered in its colour with its name on the floor.

## The decor

Each skin can give the floor a decor (`packages/web/src/factory/decor.ts`): a hall round what is built, a few tiles
off it, with a yard outside; on its top wall windows, a sign over what is built, a clock at the real time, a door,
notice boards; props on free tiles (a tile off every machine, never in an area); trees in the yard. It is generated
from the layout and a seed per tile, so it is the same from one visit to the next and moves when the floor does;
nothing of it is kept or answers a click, and props fade in build mode. Fleex's skin draws it as an architect's plan, the
neon one in lit tubes. A switch under the skins in Settings › Appearance turns it on or off for the skin in use
(`factoryDecor` in the settings, skin by skin): off by default. The server knows nothing of it.

With the decor come the people (`packages/web/src/factory/people.ts`): a few walkers about the hall on the free tiles,
a reviewer who comes in by the door to wait at the foot of a gate that waits for a decision, and at each station that
runs something a worker who does what it does: works, raises a hand under "!" (its run failed) or "?" (the agent
asked), waits, or sleeps. They carry nothing, take no tile, answer no click, follow the floor's clock, fade in build
mode, and stand still for whoever asked for less motion.

## Plans

A workflow can be put down on the floor as a plan (Build › Import plan): `packages/web/src/factory/workflowPlan.ts`
turns a template into machines (a station per step, an arm per way out, the belts between them, bridges where they
cross, a zone to come in by and one to gather in) and says what it could not carry over. It is a conversion made in the
page, placed like anything pasted: the workflow is not changed, nothing links the two afterwards, and the server knows
nothing of plans. A step that branches on one field of its own output keeps those values as outcomes; other conditions
cannot be evaluated by arms, so the outcomes are named after the ways out and the plan says so. Sub-workflows, routing
steps and native actions other than a status change have no equivalent yet.

## The command card

The commands of the page are a grid of five columns by three rows (`packages/web/src/factory/menu.ts`), organised as
menus that open sub-menus: Factory, then Build, then Move, Station or Place. Three levels at most. A command is found
by its place, and its key is its place: the grid lies on the keyboard, the top row of letters for the first row, the
home row for the second, the bottom row for the third (`keys.ts`). A key is bound to where it is, not to what it
types, so the command at the top left is under the same finger on any keyboard; the tile prints what that key types
(A Z E R T on a French keyboard, Q W E R T on an English one). The layout is read from the browser when it says,
else seen in the first letter typed on a key the two disagree on, else guessed from the language; a click on its name
in the card's header forces the other one.

The bottom row never moves: Undo and Redo first in build mode, Next fourth on the floor, and last the way in and
out (Build, Done, Previous, Cancel), so one key enters build mode and leaves it. Fit is fourth in the middle row of
every menu, which is F on any keyboard. The card's head fills the room over the grid, under the cut corner: where one is, in
the middle and large, and the keyboard as it was read, aside. Some commands also answer to a named key: Escape for the way back, Delete to
remove, Tab for the list of tickets, N for Next. Copy, cut and paste are on the keyboard only, and a click or a drag
selects: none of them takes a place on the card. A label is one or two short words and is never cut.
`factoryMenu.test.ts` holds every menu to these rules.

With nothing selected the card has **Limits** next to Stats: the floor's two run limits, runs started per hour
and runs in flight at once, in a popup of their own (`FactoryLimits.tsx`; the same fields close the Stats popup). The
console shows where the floor stands against each ("running 1/3", "runs this hour 4/20").

The console is not a straight bar (`hudShape.ts`): the block of the minimap and the block of the command card stand
taller than its middle, their inner top corners cut, and the floor shows in the notch between them. The two blocks
are as wide as each other, so the middle sits in the middle. The page gives the console the height of its middle;
the two side blocks rise over the foot of the floor's view.

The console stands over the floor instead of lying flat on it: it casts a shadow on the floor along its whole
contour (`FactoryHudShadow.tsx`: one still shape under the console, blurred once, deep on a dark theme and light on
a light one, so nothing in the console is filtered), its top edge is a line stronger than a border, and its surface
is a little lighter at the top on a dark theme.

- **The block of the minimap is one instrument** (picked on `docs/factory/minimap.html`): the map is a framed
  screen, the four toggles are tabs on its top edge, the five layers a column of buttons on its right edge (each
  with its name in a tooltip), the zoom a small group in its bottom corner. The map frames what is built and its
  margin, never the view, on a faint quadrille of terrain; under a layer, stations and zones take
  the colour of their reading and the rest goes grey, and the layer's name is written in a corner of the screen.
- **Over the minimap**, the time it is, to the second.
- **In the notch**, the saved selections (`Groups` in `FactoryHudBits.tsx`): ten places that never move, Shift+1 to
  Shift+0 to save. The digit selects what was saved; pressed again while it is the selection, it centres the view
  on it, as in a strategy game. A place shows only once something is saved in it and is always the same
  size: its key, an icon, and a ticket's number or how many things it holds. Pointing at one says what it holds.
- **In the middle**, what is selected. Several things show as one icon each (`Units`): pointing at one says what it
  is, a click keeps only it, Shift and a click take it out. Twenty-four at once, the rest as pages.
- **Against the command card**, a portrait of what is selected (`FactoryAvatar.tsx`): the factory with nothing
  selected, a work site in build mode, a ticket as its own object, large and gently tilting before a glow of its
  colour, a machine as what it does, a stack with a count for several things. It gives way when the middle is narrow.

The console can be put away to give the floor the whole page: a handle at the end of the notch, or U. The handle
is all that stays, at the foot of the floor; the keys of the command card still work. The choice is kept in the
browser (`viewToggles.ts`).

Shift adds to a selection (`addTo` in `pick.ts`): Shift and a click add a machine in build mode, a ticket out of it,
or take it out when it was already selected; Shift and a frame add what the frame takes; Shift and a click on bare
floor leave the selection as it is.

Build mode says so all round the view (`FactoryBuildFrame.tsx`): hazard tape, yellow and black on the diagonal like
the bay of what is set aside, and a plate in the corner, "BUILD MODE, the floor keeps running" (or "the floor is
stopped" under the emergency stop). It is laid over the floor and takes no pointer event. The tape follows the
console's contour while the console is shown, steps and cut corners included, and is a plain frame when it is put
away (`tapeShape`): a shape measured from the view's own edges, so nothing has to be measured.

## Light themes

The floor's colours were picked on a dark floor, where they are light: the hues of the station kinds, the paint of
zones, the pastel inks of plates. On a light theme (`isLight` of the floor's colour) the renderer keeps the hues and
changes what they are written with (`legible` in `floorLook.ts`): an ink that would not read on a light ground is
darkened, the lighter the more, until it does; `floorLook.test.ts` holds every hue of the floor to a contrast of 4.5
on a light body. The near-black plates of labels turn light, with a hairline, and the tags of arms become light
plates tinted with their colour. The places of a station are a faint shade instead of a deep hollow. What is paint
and not text keeps one colour on any theme: the hazard yellow of the build tape, of the toggles and of what is set
aside, and the three lights of a station's lamp. A theme's warning colour is a text colour, brown on a light theme:
gates are drawn in amber there. Nothing changes on a dark theme.

## Reading the floor

Every station visit is a row in `factory_runs`; a ticket reaching an exit leaves one too (executor `exit`, from
hand-over to exit, which is the lead time). An exit sets the ticket to `done`, or to `cancelled` when set so
(**Sets tickets to** on its card, `ExitSpec.status`, absent for done); its run's outcome is then `cancelled` instead of
`shipped`, kept out of Shipped, the lead time and the cost per ticket shipped, still counted on the exit's counter and
in its log (where a ticket is "reopened" once it is no longer what its exit set it to). Items are archived either way. `GET /api/factory/stats?days=7` turns those rows into figures per machine
(`stats.ts`, a pure function): runs, failures, questions, outcomes, average run time, time spent waiting for a human
(a gate's decision; a question until the ticket's next run) and cost. A run is priced by the agent execution it
started; a panel starts one execution per persona and links only its synthesis, so a panel run also takes the
ticket's other executions started while it ran. The route only reads, and its result is kept 20 seconds.

On the page, four layers tint stations and zones (what stands there now, cost, run time, human wait; chosen next to
the minimap), and the figures themselves are read in the sheets described below.

## The floor itself

Out of build mode the floor is dressed (`packages/web/src/factory/floorLook.ts`): a dot where tiles meet instead of
lines, a soft light over the middle, a shadow under each station, and around a station the glow of its
lamp while it works (green), waits for a decision or an answer (amber) or has a failed run (red). The glow is the
station's own state bar shining on the floor, nothing more; under a layer it is off, since colour there is the layer's
reading. Build mode keeps plain lines and no light: that is the drawing one places machines against. The Grid toggle
hides the dots as it hid the lines. Light and glows are painted on a canvas of their own, redone only when the view,
the floor, the theme or a station's state changes, so their cost does not grow with the number of stations lit.

## Quays, arms, zones and exits

How these four are drawn was chosen on mock-ups first (`docs/factory/looks.html`, then `docs/factory/looks-2.html`).
Nothing of it is in the engine or in the layout: it is the web renderer reading the same snapshot.

- **A quay per arm** (`packages/web/src/factory/quays.ts`). Arms stand anywhere round a station, so what is done is
  not kept in one tray for all of them. Each arm that takes from a station has a quay, a notch in the station's edge
  on the tile the arm reaches; a ticket that is done slides to the quay of the arm that will take it, and waits in
  line there. Which arm that is, is decided as the engine decides it (`wants` in `armRules.ts` mirrors the engine: a
  conditional arm takes what its conditions hold for, a plain arm what the others leave). A ticket no arm takes will
  not leave by itself: it goes to a tray marked "NO ARM", in red, which is there only then. A question taken by an
  arm that asks for questions stands at that arm's quay, not in the bay. The same holds for a zone: a released ticket
  stands at the quay of its arm, a dashed square painted on the zone's edge.
- **An arm** is a base, a flat link and a suction cup. The cup goes where the ticket is: over the middle of a belt's
  tile, over the quay of a station or a zone, so its reach changes while it turns and it lifts what it is on; what it
  carries moves with it. Its colour is its band and its base: grey when it has no condition, amber when it has some,
  or one of sixteen picked in its popup (`color` on the arm, `#rrggbb`, kept by the engine as paint and nothing
  more; `PALETTE` in the web `types.ts`), so that the arm that takes what failed can be red. Its quay, its tag and
  the arrow under it take the same colour. Under it, painted on its own tile, an arrow in that colour says which way it works: narrow where it takes, wide
  where it drops, its head at the edge. In build mode, an arm that is selected, or in hand before it is put down,
  shows the tile it takes from (blue, dashed, "TAKES FROM" and what is there) and the tile it drops on (green, "DROPS
  ON"), and that a right click turns it. **In hand, an arm finds its own way** (`armFacing` in `layoutOps.ts`): put
  against a station, a zone, a desk, an intake, an arrival or a belt that ends on its tile, it takes from that and drops
  away from it, on whichever side; with nothing that gives, it drops into an exit or a departure beside it; else it faces
  the way chosen. A right click (or Face) turns what is in hand a quarter turn, from the way it is shown, and it then
  stays as turned until it is put down.
- **What left by an exit** (`FactoryExitLog.tsx`, picked on `docs/factory/exit-log.html`: A, A, A). A double-click on
  an exit out of build mode, Enter with it selected, or **View** on its card (Edit, its name and size, is under E)
  opens a list like Tab's: the tickets it shipped over the stats' period (the period its counter on the floor shows),
  each with its lead time (hand-over to exit), when it left and what it is now (one set back to work since is flagged
  "reopened"), and the items archived there, in the same list, the latest first. **Exits** on the floor's card (under
  Stats) opens the same list for every exit of the floor, grouped by exit (one removed since keeps the name its runs
  remember). Filters as Tab's: a title, number or tag, exits, boards, types (an item's is its source), priorities,
  what it is now. Figures over what the filters keep: shipped, throughput (shipped per day of the period), median
  lead time, reopened since, items archived; and the tickets shipped each day as bars. Detail opens a ticket;
  Settings opens the exit's own popup. `GET /api/factory/exits/:id/log?days=` (one exit) and
  `GET /api/factory/exits/log?days=` (every exit) read the `exit` runs, with each ticket as it is now, and the items
  archived there: an item archived at an exit keeps that exit in `machine_id` (only those archived since).
  An exit's name on the floor stops short of its counter rather than running under it.
- **A zone** is paint on the floor, in the colour of the status it sets (the accent for the intake): a faint fill, a
  dashed line, three corners. What it says is stencilled: its name, a padlock (shut and red: nothing leaves without you; open
  and green, with chevrons: it lets tickets out by itself), and how many tickets it holds as a large figure on the ground, under
  them.
- **An exit** is a frame of light that holds nothing: a ticket that reaches it is handed back to Fleex. So it is seen
  leaving: when a ticket that was on a belt or in an arm leading into an exit is gone from the snapshot, it is drawn
  a moment longer, up to the frame as it was, then as an outline with a tick that fades towards the middle while the
  side it came in by lights up. (A ticket that goes from anywhere else was taken back, and just goes.) The exit carries
  how many tickets left by it over the period of the floor's figures: `exits` in `GET /api/factory/stats`, a count
  per exit, to which the page adds what it has seen leave since it last asked.

## Tags of the form key:value

A tag written `key:value` gives a ticket one value for that key (`tags.ts`, the same file on the server and on the
page). Setting `type:major` replaces `type:minor`; a key can be counted on (`passes:2`), from nothing; a plain tag is
left as it is. An arm has a condition for it, **Tag value**: a key, an operator and what to compare to (`passes > 3`).
The two are compared as numbers when both are, and a ticket that does not have the key counts as 0, which is what a
counter that has not started is. Otherwise they are compared as text, where only "is" and "is not" mean anything.

Nothing is stored anywhere else: these are the ticket's own tags, seen and filtered as such in the rest of Fleex.

## The Set gantry

A gantry over a belt tile that sets things on every ticket that goes under it, with no agent: status, priority,
type, complexity, board, favourite, blocked, tags (add, remove, set a `key:value`, add 1 to a key, remove a key), and
repositories (link or unlink an `org/name`). A line of belts per app can so link that app's repositories by itself.
It is not a machine of its own: it is `set` on a belt (`set-ops.ts`), so a ticket never leaves the line for it, and
everything that is true of a belt (direction, speed, bends, bridges) stays true.

The order matters, and is kept by the engine (`underGantry`): the ticket stops in the middle of the tile, the changes
are applied to the engine's own copy and written on the ticket by the ordinary path (`applyChange`, which is
`ApplyTicketMutationUseCase`: a status is a move, the rest are fields), and **the ticket only goes on once that write
is confirmed**; what the engine knows of the ticket is then read again. So whatever looks at the ticket next sees what
was written, and the engine's periodic re-read cannot bring an older value back. A write that fails keeps the ticket
under the gantry, which says so in red and tries again every few seconds. A ticket the gantry has dealt with is
marked (`released`), so a restart of the server does not count it twice.

A repository is linked as from the ticket (`infrastructure/ticket-repo-links.ts`, the code the ticket route uses):
the link, then the ticket's workspace and the repository's worktree in it, and unlinking removes the worktree. A
worktree that cannot be made (a clone that fails) is logged, never a reason to hold the ticket: the link stands, and
the next agent run derives what is missing. A repository never cloned on this machine is cloned there and then, so the
first ticket of a repository may wait under the gantry the time of that clone. The engine knows a ticket's
repositories (`repos` on what it reads of it), so a ticket that has them already goes under without a write.

On the page it is two posts and a beam, with a plate beside it that lists what it does, one operation a line: its
setting is read from the floor. It is placed from Build › Station › Set, on a belt that is there or with a belt of
its own. Its popup is a console as a station's (`FactoryGantryConsole.tsx`): its plate, what it does as numbered steps
(each with its icon, its value as chips where the choice is short), a toolbox to add a step, the plate as it reads on
the floor, and for a toll what it rejects and the two sides across the belt, drawn as arrows.

## The toll

A toll is the Set gantry with something to reject: `toll` on a belt, next to `set`. It is one component: placed
(Build › Move › Toll), moved, copied and set up as one, in one popup.

Once the gantry has done its work on a ticket, and that is written, the toll tests the ticket against its conditions.
They are an arm's conditions, **any** of which is enough. A ticket that is rejected is taken off the belt by the
toll's own arm, a short red arm on the edge of the tile, and put on the tile next to it on the side it was told
(`out`, always across the belt: it turns with it). What is not rejected goes on along the belt. While the arm
carries, the belt under the toll is free; if there is nowhere to put what it rejects, the ticket waits under the toll
and the line waits behind it.

Operations first, condition after: "add 1 to passes" then "passes is above 3" lets a ticket round a loop three times
and takes it out the fourth. The count is a tag on the ticket, so it is cleared by a plain Set gantry ("remove key
passes") put wherever the ticket should start again from nothing, on the way out of the zone where someone looks at
it for instance. Nothing resets by itself.

A toll with no operation is a plain filter on a belt ("reject when type is not build").

The engine keeps the toll's arm on the belt's own machine (`armState`, `item2`) and tells the page about it among
the arms, under the belt's id. A ticket in that arm is `arm` on the belt's id; after a restart it is back under the
toll, already dealt with, and is rejected again without being counted again.

## Qualifying, then dispatching

A ticket created in a few words (a dictated one) is qualified before it is sent anywhere, and the two are kept apart:
stations upstream write what they find on the ticket's own fields and tags, a dispatch station downstream reads them
to choose a lane. Nothing passes between the two but the ticket.

**Qualify** (Build › Station › Qualify) is an agent station whose instructions are written (`qualifyPrompt.ts` on the
page): it links the repositories the work touches (`fleex repo list`, `fleex ticket link`), sets the type, estimates
the complexity on the Fibonacci scale against the closest finished tickets (`fleex ticket list --status done
--json-full`), tags what the ticket needs (`needs:spec`, `needs:design`, `scope:front|back|full`, `risk:low|medium|high`,
one value a key), pins an annotation on the timeline saying why, and re-assesses what was set already, saying what it
changed. It runs in edit mode, the only one with a shell for the CLI, and leaves by `qualified` or `unsure` (it could
not tell the repositories, or the ticket is too vague to estimate). Only its persona is to choose. It is an agent
station like any other: the instructions are a starting point, edited in its console.

**Dispatch** (`exec: 'dispatch'`, Build › Station › Dispatch, `dispatch.ts`) runs nothing. Its `rules` are tried in
order, each an arm's conditions and a lane; the first whose conditions all hold names the lane, and a ticket no rule
takes goes to its `fallback` (`triage` unless said). Its outcomes are its lanes, then the fallback, deduced at the
save, so each lane leaves by the arm that takes its outcome, and a lane no arm takes yet shows on its Routing tab: a
line to build. A condition on the outcome reads what the station before concluded (a Qualify's `unsure`, sent to a
human). The ticket is read again as it arrives, so what the station before wrote counts even before its event reached
the floor; the visit is recorded as a run whose outcome is the lane, and a line in the ticket's thread says the lane
and the rule that chose it (`recordDispatch`, an agent's comment that creates no mention). A dispatch with no rule
keeps what it takes, and sends it on once it has one. A new one starts with a table to adapt: `unsure` → human,
`needs:design` → design, complexity 13 and up → product, `needs:spec` → spec, 0 to 3 points → direct.

From the CLI: `fleex factory machine add --exec dispatch --spec '{"rules":[{"when":[…],"to":"direct"}],"fallback":"triage"}'`.

## Arms that read the clock

Two conditions of an arm are about time, not about the ticket.

- **Time waited here** (`waited`, `gte`, one duration: `30s`, `45m`, `2h`, `1d`): how long the ticket has stood where
  the arm takes it, counted from when it entered the zone or from when the station was done with it. A toll and a
  dispatch rule do not take this condition: a toll sees tickets go by, a dispatch decides at once.
- **Day and hour** (`clock`, `is` / `is_not`, values `[days, from, to, time zone]`): the wall clock of a time zone is
  inside, or outside, a window. Days are `mon,tue,…` or `*`. `from` is included, `to` is not. A window that crosses
  midnight belongs to the day it opens on; the same hour twice is the whole day.

They combine with the other conditions like any of them (all must hold). The engine reads them at every tick, so a
ticket that no arm wants yet simply waits where it is, and leaves when the condition comes true: nothing is scheduled,
and a restart loses nothing. The page evaluates the same rules (`timeRules.ts`) to draw the quay a ticket will take.

## The Splitter

A station whose `exec` is `split` turns a ticket that holds several pieces of work into several tickets. Its persona
runs in plan mode and writes nothing: it answers with a plan (`SPLIT_SCHEMA` in `split.ts`), and the Factory carries
it out (`applySplit`). The agent never creates a ticket itself.

Three ways out, which are its outcomes:

- `promoted`: an epic is created, with a description, and the new tickets are attached to it. An epic's description is
  given to every run of its tickets, which is how what the pieces share stays known.
- `split`: several tickets, no epic.
- `pass`: the ticket is fine as it is, and goes on.

On `promoted` and `split`, each ticket created carries the tag `from:<n>` and, at the top of its thread, which ticket
it comes from and which others were made with it. The ticket it replaces is told which ones, is cancelled and leaves
the floor. The new tickets are born on the station, done, with its outcome: an arm takes them from there like any
other. They carry the origin's board, repositories and tags, and its type and priority where the plan gives none.
They start from the main branch and each must stand alone: nothing orders them. A zone released by hand, behind the
station, is where a human orders them when that matters.

Settings (`split`): `max` (2 to 20, 8 unless said) caps how many tickets one ticket may become; `epic` is `auto`
(the agent decides), `always` or `never`; `resplit` lets the station split a ticket that already carries a `from:`
tag, which it otherwise passes without a run, so that a splitter never feeds on what it made.

A plan is taken whole or not at all: one that names more tickets than `max`, fewer than two, or a ticket without a
title fails the run, and nothing is created. If creating fails half way, what was created is deleted and the origin is
left as it was; a second run on a ticket whose tickets already exist (same `from:` tag) refuses rather than doubling
them. An item cannot be split: it passes.

## Zones that let out by lots

A zone whose `release` is `batch` lets its tickets out together. `batch` holds a threshold (`size`: a lot forms from
that many tickets and takes everything waiting), slots (`slots`: `at` a time on some days, `every` 1 to 12 hours, or a
`cron`), or both, whichever comes first. The zone's `timezone` (IANA) reads its slots and its `hours`.

`hours` is a week of 7 strings (Monday to Sunday) of 24 `1`/`0`, open or red; absent, the zone is always open. In red
nothing leaves by itself and a slot that falls in red is skipped; a human gesture (Release, Let it out, form a lot)
overrides it. The zone's `onRelease` (a persona, a prompt, a model) is an agent run before tickets leave: once per lot in
`batch`, once per ticket in `manual` and `auto` (in `auto` tickets still leave one at a time, runs included; parallel runs
come from human Releases). A run that fails three times sets its ticket aside with Retry / Let it out (per ticket); a lot stays shut until a human retries it or lets it out (per lot). The older
`batch.schedule`, `batch.timezone` and `batch.run` are read as `slots`, `timezone` and `onRelease`. A zone has no WIP
`limit` any more.

A lot is a row of `factory_lots` (migration 056): the zone, why it formed (`size`, `schedule`, `manual`), and the
ids of its tickets. The rules that make it safe:

- **The list is written down when the lot forms, in the same tick that chose it, and never changes.** By threshold:
  every ticket waiting once `size` is reached. By slot: every ticket that was already waiting at the slot. Nothing
  is done with a lot until its row is saved; if storage refuses, there is no lot and the next tick tries again.
- **One open lot per zone** (a partial unique index says so too). A ticket that comes in afterwards waits for the next
  lot, however long the action takes.
- **The action is given the tickets, it does not look for them.** Its brief (`lotBrief` in `lots.ts`) carries each
  ticket of the lot in full and says the list is closed. It is one run for the whole lot, on no ticket in particular;
  what it answers is written in the thread of each ticket of the lot.
- **Only the tickets of the lot are let out**, once the action is done, or at once when the zone has none.
- **A run that fails keeps the lot shut.** It is tried three times (at once, after 30 s, after 2 min), then the lot
  waits for a human, who runs it again or lets it out as it is (`POST /api/factory/zones/:id/lot/retry|release`).
  `…/lot/form` makes a lot now of everything that waits; `GET …/lots` is the zone's history.
- **A restart takes the lot up again** with the same tickets; a run that was cut counts as an attempt. A slot missed
  while the server was down is caught up, since what waited then still waits.

A ticket dragged out of the zone by hand leaves its lot. The padlock of such a zone is amber and does nothing on a
click: its gauge says how far the next lot is, or that one is open, running, or waiting for someone.

## Named actions, and the script station

**Its panel** (picked on `docs/factory/script-station.html`: B, A, A) says first what runs, on a ticket and on an item,
and says it when nothing would. Each line chooses where it runs (the workspace, every repository of the ticket, one
repository), and that can change at any time; a new line runs in the workspace. The variables a command gets are pills
to click, put quoted in the command last edited. A ticket's default action and what to do when something goes wrong are
folded away. **When nothing ran at all** (an item and only lines for repositories, a ticket with no repository), the
station leaves by "ko" (or its own "unconfigured"), and says why: leaving by "ok" would say it was done.

**On an item**, a script station has no repository and no worktree: its lines for the workspace run in a folder of the
item's own (`factory-item-<id>` under the workspaces), its lines for a repository have nothing to run for. The item is
in the environment, under the same names whatever its source (`item-env.ts`): `FLEEX_ITEM_KEY` (its key in its source:
a Gmail thread id), `FLEEX_ITEM_SOURCE`, `FLEEX_ITEM_TITLE`, `FLEEX_ITEM_AUTHOR`, `FLEEX_ITEM_URL`, `FLEEX_ITEM_TAGS`,
`FLEEX_ITEM_ID`, `FLEEX_ITEM_MESSAGES`, each field of its source as `FLEEX_ITEM_FIELD_<NAME>`, and the whole item as
`FLEEX_ITEM_JSON`. A new source brings its fields; the station has nothing to learn. What the commands printed is the
station's answer on the item. Values from outside (a subject) are exported quoted, never spliced: a command quotes them
(`gog gmail archive "$FLEEX_ITEM_KEY"`).

**Named actions** are actions that have a name of their own ("test", "lint", "build"), which each repository fills
in with its own command. The list is `namedActions` in the configuration, edited in Settings › General; a
repository's commands are `repoConfigs[<org/name>].actions`, edited in the repository's Config tab
(`packages/web/src/factory/NamedActions.tsx`, mounted by one line in each of those two screens, and shown only while
the Factory is on). A new action shows everywhere without touching what uses the others. Nothing but the Factory
runs them yet.

A **script station** (`exec: 'script'`, `script-runner.ts`) runs shell commands when a ticket arrives, with no agent.
It is not about testing in particular: it runs whatever it is given.

- It has an optional **default action**: with one, each repository of the ticket runs its own command for it; with
  none, the station runs only its own lines.
- It has **lines of its own**: for one repository, for any repository, or for the ticket's workspace (run once,
  whether or not the ticket has a repository; the workspace directory is created if it is not there yet). A line
  is a named action or a command typed in.
- For each repository of the ticket: its own line, else the "any repository" line, else the default action, else
  nothing to run.
- A command runs in the worktree, through the host's shell, with the ticket in its environment
  (`FLEEX_TICKET_NUMBER`, `FLEEX_TICKET_TITLE`, `FLEEX_TICKET_ID`, `FLEEX_REPO`, `FLEEX_WORKSPACE`), and a time
  allowed (300 s unless said otherwise).
- It concludes by itself, so its outcomes are not typed in: **ok** when every command exits with 0, **ko** when one
  does not (or runs out of time, or its worktree is not on disk). After a failure the others are run anyway, or
  not, as the station says. A repository it has nothing to run for is skipped, counts as a failure, or sends the
  ticket out by a third outcome, **unconfigured**, which the station then has: "the tests fail" and "I do not know
  how to test this" need not go the same way.

It is a station like the others that run something: places, a switch, tickets set aside. What failed, and the end of
what the command said, is kept on the run (its `error`), and shows in the station's latest runs. Two limits: a
command in progress is not stopped when its ticket is set aside or when the emergency stop is pressed (its result is
ignored, but it runs to its end); and the output of a command that succeeded is not kept.

## Floors

A factory has one floor or several (`MAX_FLOORS`, 24): one line of work per floor (product, dev, QA, release,
routines…) instead of all of them side by side on one. The concept was settled on a mock-up first
(`docs/factory/multi-floor.html`).

**What a floor is.** Each floor has its own layout, its own Inbound zone, its own tickets and items, and grows on its
own: nothing lines floors up, and a machine's place means nothing on another floor. A floor has a name, a colour and
a place counted from the ground (1). The factory starts with the **home floor** (id `default`): it is the floor an
address written before floors means, where the tickets of a removed floor go, and it cannot be removed.

**On the server.** One `FactoryEngine` per floor, each wrapped in a `FactoryFloor` (its engine, its loop, its state);
`FactoryModule` is the hub that opens them, tells each what the others hold (`FactoryPeers`: a ticket is on one floor
only, a machine id and a webhook identifier are unique across the factory) and carries what is the factory's rather
than a floor's:

- the two run limits and the **emergency stop** hold for the whole factory (set on every floor at once; the runs
  counted against the limits are every floor's);
- a floor is a row of `factory_floors`, as before. No migration: its colour, its place and `archivedAt` (a removed
  floor is kept, archived) live in the row's `settings` JSON; a new floor's id is `f-<8 hex>`.

**The routes.** Every `/api/factory/*` route takes `?floor=<id>` (an unknown floor is a 404). What a request acts on
says its floor first: the floor that holds its ticket or item, the floor its machine stands on; then the floor named;
then the home floor. The lists (`/overview`, `/needs`, `/tickets`, `/machines`, `/runs`) cover every floor when none
is named, and each row says its floor (`floorId`, `floor`); `/state`, `/layout`, `/stats`, `/exits/log` and what adds
to a floor mean the home floor then.

- `GET /floors`: every floor from the ground up, with what stands on each in a few numbers.
- `GET /floors/state`: every floor as the page draws it (what the rail, the stack and the list of needs read).
- `POST /floors` (`name`, `color`: both optional): a new floor on top.
- `PATCH /floors/:id` (`name`, `color`, `position`: 1 is the ground floor).
- `DELETE /floors/:id`: refused for the home floor and while a run is in flight on it; its tickets and items go to
  the home floor's Inbound.
- `POST /tickets/:id/send` (`{ floorId }`): a ticket or an item to another floor's Inbound, by hand.

The live feed (`factory:patch`) is per floor: a patch carries `floorId`. The page applies it to the floor shown, or
to its copy of another floor (`floorStates`), which keeps the rail, the stack and the list of needs up to date.

**From one floor to another.** By a teleporter: a departure's `toFloor` names the floor its arrival (`to`) stands on,
and the ticket lands in that arrival as it would on its own floor (see Teleporters). Or by hand: "Send to" on a
ticket's card, `fleex factory ticket move <ref> --floor <floor>`. Nothing else crosses: a belt, an arm and an area
are of one floor.

**On the page** (`packages/web/src/factory/`). With one floor nothing changes. With several:

- a **rail** in the minimap's block (`FactoryFloorRail.tsx`): the floors top-down, each with its colour, its number,
  its name and a count: how many of its tickets wait for someone, in a badge (red when a run failed there), or else
  how many it carries. A click goes there, a double click edits. A floor **dragged** up or down the rail is moved
  among the others (`dropPlace` in `floors.ts`; a line shows where it would land, Escape puts it back). Under the
  pile, `+ floor` and `stack`. With more floors than the block is tall, the rows get thinner (nine fit at full
  height, eleven at their thinnest), then the rail scrolls, and keeps the floor shown in view;
- the **edge of the console** and the **frame of the minimap** take the colour of the floor shown, and the minimap
  is headed with its number and its name;
- a **plate** at the top, in the middle (`FactoryFloorPlate.tsx`): the number, the name and one line of what stands
  on the floor shown. The name is not written on the floor itself;
- the floor's colour on the **walls of the decor** (`flatWalls`), not on the floor: areas keep their colours;
- a **Floor** level in the command card (`factoryMenu.ts`): Floors (the stack), Go up, Go down, New floor, Edit;
  Page Up and Page Down change floor, `O` opens the stack;
- the **stack** (`FactoryStack.tsx`, `stackView.ts`): every floor at once, as a pile or as a mosaic (a toggle), each
  plate placed by the middle of what is built on it (the pile is threaded on one axis, wherever each floor stands), with
  the spacing of the pile adjustable; a click goes to a floor. A teleporter that leads to another floor is a curve
  between the two plates (`stackLinks`), with a dot where it leaves and an arrowhead half-way and where it lands;
  pointed at, it stands out and its departure and its arrival are named where they are;
- **Needs you** lists the whole factory, tickets and stations that are not set up alike, each card with a chip in
  its floor's colour (number and name); picking one of another floor goes there;
- a ticket that leaves for another floor is not followed: a toast offers **Follow**;
- the camera and the saved selections are kept per floor; the floor shown is remembered (`fleex.factory.floor`).

`floors.ts` holds what is decided about floors with no drawing in it (the list, the next floor up or down, where a
ticket is, the far ends of teleporters), `teleport.ts` what a teleporter says of another floor (`FarPorts`).

## The emergency stop

One button, always in the page's header: **Emergency stop**. It is `halted` in the floor's settings
(`POST /api/factory/halt`, `setHalted` in the engine), so it survives a restart of the server.

On, the engine's tick does nothing: belts, arms, zones and teleporters stay where they are and no station starts
anything. Every run in progress is cut at once (its execution is cancelled, its run row says "Cut by the emergency
stop") and its ticket goes back in line in its station, in its place. People can still move tickets by hand, decide at
gates and build: what they do waits with the rest. On the page nothing moves either (chevrons, arms and rings stand
still) and a red notice says so. **Restart the floor** lifts it: everything carries on from where it stood, and the
tickets whose run was cut are run again.

It is not a pause to work in: there is no stepping, and no way to stop one line only (a station's own switch does
that). In a factory of several floors it stops them all: there is one switch, not one per floor.

## Teleporters

A jump across the floor, so that a ticket can be sent to another line without a belt running all the way there. The
concept was settled on a mock-up first (`docs/factory/teleport.html`).

A teleporter takes one tile and holds one ticket. It is a **departure** or an **arrival**, has a name, and can be
given one of the sixteen colours.

- A **departure** takes a ticket from an arm, a belt or a hand, one at a time, and leads to an arrival (`to`, that
  arrival's id). It sends its ticket as soon as that arrival is free. Without a destination (none chosen, or the
  arrival was removed, which the engine notices when the layout is saved) it keeps what it is given.
- An **arrival** takes nothing from the floor: an arm pointed at it never picks, a belt that leads into it holds its
  ticket at its end, and a ticket cannot be dropped on it by hand. It only receives from its departures, and an arm
  takes the ticket out, with its conditions as anywhere else.
- **Several departures can lead to one arrival.** While it holds a ticket they keep theirs; when it is emptied, the
  ticket that has waited longest in its departure goes first (`updateTeleporters`, once per tick).
- A ticket stays in view a moment (`TELEPORT_REST_MS`) in a departure before it goes and in an arrival before an arm
  takes it, so the page sees it there. A jump is not a run: nothing is written on the ticket, in `factory_runs` or on
  the timeline. In a teleporter a ticket's phase is `port`.

On the page (`packages/web/src/factory/teleport.ts` for what is decided, `renderer.ts` for what is drawn): a ring
where the ticket stands, four chevrons that go in on a departure and come out on an arrival, a frame that is closed
on a departure and open in the middle of each side on an arrival. The ring is amber dashes while a departure waits
for its arrival, and the pad is red when it cannot work: a departure with no destination, an arrival holding a
ticket no arm takes. A plate beside it carries its name and one line (where it leads, how many lead to it, or what
is wrong). Without a colour of its own a departure takes the colour of its arrival, so the two read as a pair. The
link between them is not drawn all the time: it shows for the teleporter that is selected or pointed at (for an
arrival, every departure that leads to it), and while a ticket crosses, with the ticket as a dot on it. An arm that
points into an arrival carries a no-entry sign, and in build mode says "NO ENTRY" where it would say "DROPS ON".

They are placed from Build › Move › Teleporter, as a departure; the popup sets the name, the role, the destination
(among the arrivals of the floor) and the colour, and an arrival's popup lists the departures that lead to it. Copied
with its arrival, a departure leads to the copy; copied alone, to the arrival it led to.

An arrival can stand on **another floor** (`toFloor` on the departure, next to `to`): the popup lists the arrivals of
the other floors under those of this one, as "Floor › Arrival", and offers to go there. Nothing is drawn across
floors: the departure's plate names the floor, the arrival's counts the departures that lead to it from elsewhere, and
the stack draws the link. Departures of several floors can share an arrival: each floor sends the ticket that has
waited longest in its own departures as soon as the arrival is free. A departure whose floor of arrival was removed
has no destination again.

## Messages on the floor, and Enter to talk

On the Factory, toasts are not cards (picked on `docs/factory/floor-messages.html`): the page sets the Toaster's
`floor` skin (`useToastSkin`), and every toast, the floor's own and Fleex's notifications, is a line of text over the
console's middle, with no plate, fading by itself (hovering holds it; an action stays a link, a toast that waits for
something stays). The Toaster keeps the last 50 (`useToastHistory`).

Enter on the floor (with nothing selected, or a ticket selected) opens a line to talk over the console
(`FactoryTalk.tsx`), with the log of those 50 above it; the messages stop showing over the floor meanwhile (`quiet`
skin). Who it talks to is at its start and Tab changes it: the assistant, or a ticket (the one selected, else the first
that needs you). To a ticket it is a comment in its thread, as you (an answer, when it waits on a question); its
agents' replies come back as toasts. To the assistant it is a question in a conversation of its own ("Factory floor"),
told once that its answer is read in a one-line log; the answer comes back as a toast, with Open to read it whole.
With a ticket selected, Enter talks to it: its thread opens with Open, or a double-click. An item still opens on Enter.

A ticket a station sets aside writes to you in that log (picked on `docs/factory/ticket-talk.html`): its agent's
question (its last comment), with its closed choices as replies to click, or its failed run, with Run again. Once per
set-aside, and the line then opens on it (a ticket selected first, then the last one that wrote, then the first that
needs you). A ticket that waited before the page opened puts its question in the log when the line opens on it. A
reply to a question is the answer, so its station runs again, as from the ticket's thread; a reply to a failed run is
a comment, and Run again stays a click. A gate does not write: talking to it comments, its decision stays on its
buttons. The station's comment carries the agent's closed choices for this (`questions`).

A slash in the line lists the commands for whoever it talks to (`talkCommands.ts`), those that start with what is
typed: Tab completes, the arrows choose, Enter runs. A ticket's are those of its command card that apply where it
stands: `/run` (its station again, after a question, a failure, a set-aside), `/stop` (the run, kept in its station),
`/release` (out of its zone), `/open`, `/star` or `/unstar`, `/giveback` (typed twice). The assistant's: `/new`, a new
conversation. A command is no comment: nothing is posted in the thread; the log says what it did. A gate's
decision has no command: it stays on its buttons.

## Fast arms

An arm can be fast, as a belt can (`fast` on the arm, picked on `docs/factory/fast-arm.html`): it swings twice as
fast, there and back. It keeps its own colour; what says it is fast, in every skin, is the fast belts' blue, painted
by the renderer over the skin: a double ring round its pivot, and a trail behind its cup while it swings. In build
mode, Fast arm is in Move next to Arm (as Fast belt is next to Belt), and Speed up / Slow down acts on the arms
selected as on the belts.

## No top bar: the overlays

The Factory has no bar over the floor (picked on `docs/factory/hud-overlay.html`). What it held is on the floor:
the counters top right, with no plate behind them (tickets, items, runs in progress and per hour against their limits,
what waits for you; each says what it counts on hover, `FactoryHudOverlay.tsx`); the search and filters in a popup
out of the Filters tab on the minimap, which counts the filters on and the tickets kept ("/" opens it, Enter jumps to
the next ticket found, Escape clears the search then closes); and, in a strip over the command card, the emergency
stop beside the switch that hides the console (U). The stop is held for a second to stop the floor (let go before,
nothing happens); stopped, it reads "Stopped · Restart" and the floor gets the hazard tape of build mode. With the
console hidden, the tab and the strip stay in the floor's bottom corners. The desktop title bar reads fleex.factory
on this page and fleex.dev elsewhere.

## A station that is not set up

A station that runs something and has nothing to run yet takes tickets in and starts nothing on them, as if switched
off: an agent, skill or panel station with no persona, skill or panel chosen, a script station with no line and no
named action (`setupGap` in `engine.ts`). Its tickets wait with "X is not set up (no persona): it starts nothing until
it is", and start as soon as it is set. On the floor it has a dashed amber outline and a "!" in every skin (painted by
the renderer over the skin, `unsetMarks`), and it is listed with what needs you. The page also marks one that names a
persona, skill or panel this instance does not have (`setupGap` in `floorFile.ts`); the engine does not know those
lists, and such a station still runs (and fails).

## Exporting and importing a floor

In build mode, **Export** downloads the floor as `fleex-floor-<date>.json` (with machines selected, only them), and
**Import** reads one back (`floorFile.ts`, picked on `docs/factory/floor-import.html`). The file holds the machines and
their settings: no tickets, items, runs, nor an intake's last pull. What a machine names is matched by name on import:
a persona, a skill (its command), a panel, a model, a board (the file carries the name of each board it uses; a
board's id is the instance's own). What this instance does not have is taken off the machine, never the machine
itself, and listed in a report with a way to each: a station left without its persona is then not set up (above).
An arm or a toll whose "board is" condition is left with no board keeps the board it named, which no ticket is on
here: it takes nothing rather than everything. A model is kept when the list of models is only the fallback one.
Imported machines get new ids (teleporters stay paired). On an empty floor the import replaces it; otherwise it asks:
replace the floor (Undo brings it back, the tickets of the machines gone lie on the floor), or take it in hand like a
paste (the report shows once it is put down). A file of another layout version is refused.

## From the command line, the MCP and the API

The floor is operated without the page too, as the rest of Fleex is. Three ways in, one behind the other: a tool of
the MCP runs a command of the CLI, a command calls routes of the API, and the routes are the ones the page uses plus a
few made for this.

**The API** (`/api/factory`, `factory.routes.ts`). The page draws from `GET /state`, the whole snapshot with its
layout: thousands of belt tiles, which is not what a command or a tool call should print. So the same snapshot is
also read as answers of a few lines, with no layout in them (`operate.ts`, pure functions of a snapshot):

- `GET /overview`: stopped or not, runs against the two limits, tickets and items, how many wait for someone and for
  what, how many machines of each kind, the stations that start nothing (switched off, not set up).
- `GET /needs`: what waits for someone, the longest wait first, as the page lists it (`needs.ts` on the page; the two
  say the same thing of the same ticket).
- `GET /tickets` (`?kind=ticket|item`, `?machineId=`) and `GET /tickets/:id`: each ticket or item with where it
  stands in words (`where`, `state`), what it waits for (`need`), what can be done with it now (`actions`, as the
  engine would accept it) and the outcomes it can be given.
- `GET /machines` (`?kind=`): the machines without their settings, each with how much stands on it;
  `GET /machines/:id`: one, with its settings as the layout holds them (`spec`) and what stands on it.
- `GET /layout`: the layout alone, as `PUT /layout` takes it back.

The page saves the whole layout. A command changes one machine, so three routes read and write the layout in one go
on the server (a change made there cannot undo one the page made meanwhile), each checked as a whole layout is
(`normaliseLayout`) and refused with the reason: `POST /machines` (a spec, or `{ machines: [...] }` for a line of
belts; ids are given when missing), `PATCH /machines/:id` (what the body names replaces what the machine had, a
`null` takes a setting off; neither its id nor its kind changes), `DELETE /machines/:id` (what stood on it is left on
the floor). Everything else a command does goes through the routes the page already had.

**The CLI** (`packages/cli/src/commands/factory/`, `fleex factory --help`):

| | |
|---|---|
| `status`, `enable`, `disable` | the factory at a glance, each floor in a line; the workspace's switch (`factoryEnabled`) |
| `floor list\|create\|edit\|remove` | the floors: add one on top, rename, repaint or reorder one (`--position`, `--up`, `--down`), remove one |
| `needs` | what waits for someone, with what to type for each |
| `halt`, `resume`, `limits` | the emergency stop; the two run limits |
| `stats`, `runs`, `exits` | what the floor did, its latest runs, what left by the exits |
| `ticket list\|show\|send\|move\|release\|decide\|retry\|aside\|put-back\|take-back\|runs` | a ticket of the floor: hand it over, move it, decide at a gate, run its station again |
| `item list\|show\|create\|edit\|archive\|archived\|bring-back\|runs` | what only an item has; it is moved and decided on with the `ticket` commands |
| `machine list\|show\|power\|add\|edit\|remove` | one machine at a time: common settings as flags, anything else as `--spec <json>` |
| `layout export\|import` | the floor as the file the page's Export writes |
| `intake pull\|mail` | pull a Gmail intake now; whether the mailbox can be read |

A ticket is named by its number (`42`, `#42`), an item by the start of its id, a machine by its name (case does not
matter), its id or the start of it; a reference that matches several is refused with the list, never guessed. Every
command that acts on a ticket answers with where it stands now, so what to do next is in the answer; with `--json` that
is one line of JSON, and never the snapshot. `machine remove` and `layout import` ask first (`-f` skips it).
`layout export` prints and writes no file: it is also a tool an agent calls, and a shell redirects.

A floor is named by its number from the ground (`2`), its name, its id or the start of it. `status`, `needs`, `stats`,
`runs`, `exits`, `ticket list` and `machine list` cover every floor (a FLOOR column appears when the rows are of
several) and take `--floor` to keep to one. `machine add`, `layout export` and `layout import` are about the home
floor unless `--floor` names another. `ticket send --floor` hands a ticket over onto that floor's Inbound;
`ticket move --floor` sends one that is already in the factory to another floor (alone it lands in Inbound; with
`--to` or `--x`/`--y` it is then put there, and `--to` a machine of another floor changes floor by itself). `floor
remove` asks first, like `machine remove`.

**The MCP** (`packages/mcp`): the tools are made from the CLI's command tree, so the group is one more name in
`DEFAULT_INCLUDE` (`generator.ts`) and each command is a tool, `fleex_factory_<command>`; readings are announced
read-only, `machine remove`, `floor remove` and `layout import` destructive.

Not there: drawing a floor (placing by hand is the page's job; a plan from a workflow is made in the page), the
saved selections, and a floor from another instance, which the page's Import matches by name where `layout import`
keeps what the file says.

## What waits for someone

Out of build mode, the tickets that wait for someone are listed top-left over the floor (`needs.ts`,
`FactoryNeeds.tsx`): a decision at a gate, a question, a failed run, a ticket set aside by a human, one lying on the
floor; longest wait first, with what each is, where it stands and for how long. N goes to the next one and Shift+N to the one before
(**Next** on the command card, at the same place in every menu out of build mode); the arrows only ever move the view.

A zone can say that its tickets wait for someone ("Its tickets wait for me" in its popup, `needsYou`): a zone of work
done by hand, such as Doing. Every ticket in it, released or not, is then listed too, as "Doing · waiting for you",
counted from when it came into the zone; it leaves the list when an arm takes it out. Other zones list nothing, so
Inbound and queues do not fill the list (picked on `docs/factory/zone-needs.html`).

A click on a ticket, there or on the floor, opens its thread beside its machine (`FactoryPeek.tsx`): the whole
conversation, scrolled to its end, with the latest deliverables on top. What the ticket waits for is done from there:
a gate's decision with an optional reason, an answer (which gives the ticket back to the station that asked, see
"In the Work view"), another run after a failure. Enter, V or a second click opens the whole ticket; Escape closes the card.

## No side panel: the console, and popups

The floor takes the whole width of the page. Nothing of the Factory opens beside it.

- **The console** along the bottom says what is selected, read only (`FactoryConsole.tsx`): for a station whether it
  is running or stopped, its model and mode, its places, its outcomes and arms, and what it did over the period; for
  the floor, the tickets on it and what it did. The command card acts on it: a station that runs something is stopped
  and started there (Q), and **Edit** (V, at the place where a ticket has Open; also Enter or a double-click) opens
  its popup.
- **A machine's popup** (`FactoryMachinePopup.tsx`): a station shows its settings, the tickets it holds with what each
  needs, and what it did with its latest runs; a zone its settings and its tickets; an arm, an exit, a label or an area, which
  have only settings, a small popup. Everything a machine has to be set is set there, in build mode or out of it. A
  belt and a bridge have nothing to set and no popup.
- **The floor's popup** (`FactoryFloorPopup.tsx`, **Stats** on the card when nothing is selected): what the floor did
  machine by machine, where tickets stand, and the safety limits.

The three popups and the workbench share one frame (`FactoryPopup.tsx`): Fleex's `Modal`, in the middle of the
window, with a bar along its top. It is of glass: slightly translucent, blurring what is behind it, over a backdrop
lighter than a dialog's and that blurs nothing, so the floor stays in sight around and under it. `Modal` got three
opt-in props for it (`variant="glass"`, `flush`, `guardEscape`); a dialog that sets none of them is unchanged.

## The workbench

Opening a ticket from the floor (Enter, V, a second click) brings up the Work view itself (`FactoryWorkbench.tsx`):
a popup over the floor, nearly as wide and as high as the window. It is `WorkView` with its queue column left out, on the ticket that was opened (the Work store's own
`openTicket`, pinned so the queue's filters do not hide it): same modes, thread, panels and tools, nothing done
differently. Left and right arrows go to the previous and the next ticket, of the ones that wait for someone or of
the same machine (a switch says which, and they are listed along the top); Escape goes back to the floor. The lighter
ticket sheet the Factory had is gone.

## In the Work view

A ticket of the floor carries the Factory with it wherever the Work view shows it, on the floor or not
(`useFactoryTicket.ts`):

- **Context** has a Factory group (`FactoryContextGroup.tsx`): where the ticket is and what happens to it there, and
  the one thing done from that panel, taking it out of the line or putting it back. A ticket a station is working on
  can be set aside; one that is set aside (by someone, by a question, by a failed run) can run its station again,
  leave as any of the station's outcomes, or be sent to another machine.
- **The thread** asks what the floor asks of someone, at its foot (`FactoryThreadCard.tsx`): a gate's decision with
  its optional reason, a question, a failed run to run again. A Factory run creates no mention and no workflow step
  run, so the thread's own "waiting for you" cards never fire for it; this is that signal. The strip the Factory used
  to put across the top of a ticket is gone: the timeline already says what happened.

What is written in the thread reaches the floor (`FactoryModule.listen`, on `comment.posted`):

- **Launching an agent, a skill or a panel by hand** (a mention in a comment, or the skill's or panel's own button) on
  a ticket a station is working on sets it aside first: the station's run is stopped, its place is freed, and the
  ticket waits for whoever launched it to put it back or send it out. A ticket that is anywhere else on the floor (a
  belt, a zone, a gate) is left as it is.
- **A plain reply** to a station that asked a question gives the ticket back to that station, which runs again with
  the answer in the thread. A reply that launches something is a launch, not an answer.
- **A workflow cannot start** on a ticket of the floor, from a mention, the API, a routine or another workflow
  (`refusesWorkflow`, asked by `CreateWorkflowRunUseCase`): the comment that asks for one is refused before it is
  written, with the reason. Give the ticket back first.

At the foot of that panel, above "Delete Ticket", is the hand-over (`FactoryHandover.tsx`): **Send to Factory** for a
ticket plain Fleex drives (it lands in the Inbound zone; a ticket that is done or cancelled cannot be sent), **Take
back from Factory** for one the floor drives (it leaves the floor at once and is an ordinary ticket again, in the
status it has; a run in progress is left to finish and its result is ignored). It is there for every ticket while
the Factory is on, and is the only thing of the Factory a ticket that is not on the floor shows.

## Finding a ticket

The snapshot carries what tells tickets apart: board, type, priority, complexity, favourite. They are shown with
Fleex's own icons. On the floor a ticket is a small object in the shape of its type's icon and in its usual colour
(`ticketToken.ts` reads the shape from `TicketTypeIconSvg`, so there is one drawing per type in the app), with a star
when it is a favourite and a pip when it is urgent or high. A ticket with no type is a plain crate; too small to be
told apart, a ticket is a square. Hovering a ticket shows a card; favourites and the selected ticket carry their name on the
floor, and a toggle above the minimap names every ticket. That row of toggles also switches what each arm takes, the
ticket numbers and the grid; the choice is kept in the browser. Tab opens the list of the tickets on the floor, with
the same filters and a few more (status, machine, state, a range of complexity, blocked). Tickets of one machine, or close together on a belt, share a box that lists
them, and boxes keep clear of each other. The header has a search (title, number, tag) and filters (boards, types, priorities, favourites, waiting for a
human): what a filter leaves out is faded, never hidden. Starring a ticket from the Factory changes the ticket itself
(`PATCH /api/tickets/:id`), then `POST /api/factory/tickets/:id/refresh` re-reads it without waiting for the
engine's ten-second sweep.

Off unless `factoryEnabled` is `true` in the workspace config (Settings › General). While off the engine does not
tick, no `factory_*` table is read or written, the routes answer 403 and the nav entry is hidden.

## On a phone

The mobile shell (`docs/mobile.md`) has the Factory as a mode of its own, picked on `docs/factory/mobile.html`: its
tile among the "Plus" pages opens it in place of Fleex's tabs and bar, and the back arrow of its header goes back to
them. It is all in `packages/web/src/factory/mobile/`, and asks nothing new of the server: every gesture is a route
the page already calls. The phone follows the floor, settles what waits for someone and moves tickets; nothing is
built from it, and items (mails) are only shown.

- **Tickets**, the first screen (`MobileFactoryTickets.tsx`). **Needs you** is the page's list (`needsOf`), longest
  wait first, each ticket a card with its buttons. **All tickets** lists every ticket by the machine it stands in, the
  machines from left to right as they stand on the floor, then what travels, then what lies on the floor
  (`ticketList.ts`); a zone that still holds several has Release all. A search narrows both (number, title, type, tag).
- **What a ticket offers** is read from where it stands, by the rules of the command card (`ticketActs.ts`, drawn by
  `TicketActsBar`): a gate's outcomes; Run again, or Leave as one of its station's outcomes, for a ticket set aside, a
  failed run or a question; Release in a zone; Set aside while a station works on it. A question whose agent declared
  one closed question has its options as buttons (the agent's last comment is read once per time the ticket came
  there, `useLastWord`); any other is answered in words, in the ticket's conversation.
- **The undo window** (`mobileFactoryStore.ts`, as Focus has on the phone): a gesture hides what it acts on at once,
  and its request leaves five seconds later, unless Undo was touched. What the floor does next cannot be taken back
  on the server, so Undo has to come before the request. What still waits is sent when the page goes away. Sending a
  ticket to the Factory is the exception: it is sent at once, since taking it back undoes it.
- **A ticket's own screen** is the shell's (`MobileTicketDetail`), with three pieces of the Factory
  (`MobileFactoryTicket.tsx`): under its title, where it stands on the floor, which a tap shows on the map; at the
  foot of its conversation, what the floor asks, with a gate's optional reason, and Set aside; at the foot of its
  context, Send to Factory, or Take and Take back from Factory.
- **The +** in the middle of the Factory's bar (`MobileFactoryPlus.tsx`) brings a ticket onto the floor: a new one,
  through the new-task flow of Tasks on a draft of its own, born at a desk as with `FactoryDeskForm` (one line a desk
  when the floor has several; in Inbound when it has none); or one of the open tickets Fleex drives, sent to Inbound.
- **Map** (`MobileFactoryMap.tsx`) is the page's own view (`FactoryView`, the skin chosen in Settings) moved by touch:
  one finger moves it, two fingers zoom (`FactoryView.pinch`: free, or a step at a time for a skin whose zoom goes by
  steps), a tap opens a sheet. Seen from far (under `FAR_Z` pixels a tile) each place carries how many tickets it
  holds, in amber when one waits for someone (`farBadges`, painted on a canvas of its own over the view), and a tap
  means the place before the tickets in it; a finger reaches a ticket from 26 pixels (`nearestTicket`). A machine's
  sheet says how it stands and lists its tickets, a zone's with Release; a ticket's has its buttons, Take and Open.
  Next goes to the next ticket that waits.
- **A ticket is not dragged.** Take puts it in hand: the map then waits to be touched where it goes, shows the ticket
  there with what putting it there does (the rules of a drag on the page, now shared: `dropTarget.ts`), and Put it
  there sends the move. On the bare floor it may be put, and will not move by itself.

Left for later: the emergency stop and the limits, a station's switch, the line to talk, the layers, what items offer.

## What it touches

Everything lives here, in `packages/web/src/factory/`, and in eleven tables created by migrations `045_factory`
(`factory_floors`, `factory_tickets`, `factory_runs`), `047_factory_items` (`factory_items`),
`048_factory_item_runs` (`factory_item_runs`), `050_factory_intake_pulls` (`factory_intake_pulls`) and
`051_factory_item_bodies` (`factory_item_bodies`), `053_factory_webhooks` (`factory_webhook_keys`, `factory_webhook_calls`,
`factory_webhook_stats`, `factory_webhook_tickets`);
`049_factory_item_fields` adds `fields` to `factory_items`. No existing table is altered: a ticket is "handed over" when it
has a row in `factory_tickets`.

It does write through the normal paths, as any automation would: a zone, a status station or the exit changes the
ticket status with `ApplyTicketMutationUseCase` (so moving to `done` triggers the usual summary and mention
resolution), and a station posts the agent's comment and deliverable on the ticket. Switching the flag off stops the
machines; it does not undo those writes.

Stations reuse the workflow step executors (`AgentStepExecutor`, `SkillStepExecutor`, `PanelStepExecutor`) by
presenting each station as a one-step workflow named "Factory". Runs therefore share the global SDK concurrency
limiter and the execution log. The Factory adds two limits of its own, editable on the page: runs started per hour
(default 20) and runs in flight (default 3).

Supported storage: SQLite and Supabase. On pgsql the store is `null` and the module is absent, like workflows.

### What it reads, and how often

The floor moves in memory: the 250 ms tick, `GET /api/factory/state` (the page polls it every 600 ms),
`/api/factory/managed` and the checks the rest of Fleex makes (`refusesWorkflow`, `launchedByHand`) never query the
database. With the flag off nothing is read at all, not even the floor. What does reach the database:

- at the first tick with the flag on: the floor, its tickets, the runs left running, the runs of the last hour;
- every 2 s, only when something moved: one upsert per ticket that changed machine or phase (not per tick), never two
  writes in flight;
- every 30 s: every ticket of the floor re-read through the ticket store, 8 at a time, a sweep never doubled. A ticket
  changed in Fleex (`ticket.updated`, `moved`, `blocked`, `favorited`, `deleted` and their opposites) is re-read at once
  by its event; the sweep is the safety net, mainly for archiving;
- each station run: its row in `factory_runs`, start and end, beside the usual execution log;
- each pull of a Gmail intake (at its interval, five minutes unless said): a gog call, then the items it touched and
  one upsert in `factory_intake_pulls`;
- the page, while open: the stats every 30 s (cached 20 s on the server: runs of the period, then the executions of
  the tickets that ran, 8 at a time), a machine popup's runs every 4 s, a ticket's thread every 3 s.

## Hooks in existing code

| File | What |
|---|---|
| `infrastructure/migrations/index.ts` | registers `045_factory` to `053_factory_webhooks` (046, an index on `factory_runs`, among them) |
| `infrastructure/http/auth-middleware.ts` | `/hooks/` skips the middleware: a webhook checks its own key, in every auth mode |
| `infrastructure/container.ts` | gives the module `webhookStore` (the factory store) and `createTicket` |
| web: `vite.config.ts` | proxies `/hooks` in dev, so the address the popup shows answers |
| `infrastructure/google/gog-mail.source.ts`, `google-calendar.client.ts` | the gogcli adapter of `MailSourcePort`; the agenda's client shares its gog runner and error mapping with it (`defaultGogRunner`, `gogFailure`, `parseJson`) |
| shared `types/routine.ts`, `application/use-cases/execute-agent.ts` | `RunSubject.heading`: the first line of a run with no ticket ("Factory item from Slack"); unset, it stays "Routine run" |
| `infrastructure/adapters/storage-factory.ts` | `factoryStore` per driver |
| `infrastructure/container.ts` | builds the module (with the gogcli mail source), exposes `container.factory` |
| `application/ports/agent-event-store.port.ts` and its four adapters | an optional `getExecutionsByIds`: what a run with no ticket (an item's) cost. It can stay |
| `main.ts` | registers `/api/factory/*`, starts and stops the engine |
| cli: `packages/cli/src/commands/factory/`, mcp: `generator.ts` | the `fleex factory` commands, and `factory` in `DEFAULT_INCLUDE` so each is a tool (see "From the command line, the MCP and the API") |
| `application/ports/config.port.ts` | `factoryEnabled`, `isFactoryEnabled()` |
| `infrastructure/http/focus.routes.ts` | a Factory-managed ticket is not listed as `idle` |
| `application/use-cases/execute-agent.ts`, `services/step-executors/{types,agent-step-executor,skill-step-executor}.ts` | an optional model for one workflow-step or skill execution (`model`, `modelOverride`): unset by workflows, set by an agent or skill station |
| web: `components/ui/Modal.tsx` | a dialog leaves Escape to a popover opened from it (a general fix, found with the ticket list's filters; it can stay) |
| web: `components/ui/Modal.tsx` | three opt-in props for the Factory's popups: `variant="glass"`, `flush` (no padding), `guardEscape` (Escape stays in a field, and is left to what is opened over the dialog). Unset, a dialog is unchanged; they can stay |
| web: `uiStore.ts`, `RouterSync.tsx`, `MainPanel.tsx`, `AppLayout.tsx`, `NavSidebar.tsx` | the `/factory` page and its nav entry |
| web: `SettingsPanel.tsx`, `settingsStore.ts` | the switch |
| `application/ports/config.port.ts`, web: `settingsStore.ts` | `factorySkin`: how the floor is painted, read by the page only |
| web: `components/settings/AppearanceTab.tsx` | one line to mount the choice of skin under the theme |
| web: `lib/themes.ts` | `themeVars(theme)`: the CSS variables of a theme, which `applyTheme` sets on the root; the Factory sets those of a night theme on its own page under the neon skin. Pure, it can stay |
| `application/ports/config.port.ts` | `namedActions`, and `actions` in a repository's config: the named actions script stations run |
| `infrastructure/container.ts` | gives the module the host's shell and where a ticket's workspace and worktrees are (`host`), for script stations |
| web: `SettingsPanel.tsx`, `repository-dashboard/RepoConfigPanel.tsx`, `settingsStore.ts` | one line each to mount the list of named actions and a repository's commands for them; their two fields in the settings type |
| `application/use-cases/create-workflow-run.ts`, `domain/errors.ts`, `infrastructure/http/error-handler.ts`, `application/domain-event-listener.ts` | an optional `refuses(ticketId)` asked before a run is created, its `WorkflowRefusedError` (409), and the mention that asked for it closed |
| `infrastructure/http/tickets.routes.ts` | a comment that asks for a workflow on a ticket of the floor is refused before it is written |
| `infrastructure/http/skill.routes.ts`, `panel.routes.ts` | a skill or a panel launched by its button tells the Factory (`launchedByHand`) |
| web: `work/WorkView.tsx` | an `embedded` prop that leaves out the queue column, for the workbench |
| web: `work/timeline/buildTimeline.ts`, `TimelineGlyph.tsx`, `useTicketTimeline.ts` | a run a station started goes by the station's name on a ticket's timeline, with the Factory's glyph, instead of "Workflow": an optional `stationRuns` source (read by `useFactoryStationRuns`, empty while the Factory is off) and a `factory` glyph |
| web: `work/panel/ContextPanel.tsx`, `work/task/TaskPane.tsx` | one line each: the Factory group of Context, and what the floor asks at the foot of the thread |
| web: `mobile/MobileApp.tsx`, `MobileMore.tsx`, `MobileTicketDetail.tsx`, `MobileConversation.tsx` | the Factory on a phone: its mode in place of the tabs and the bar while it is open, its tile among the "Plus" pages, and on a ticket's screen where it stands, what the floor asks and who drives it. One or two lines each; nothing shows while the Factory is off |
| web: `work/new/newTaskDraft.ts`, `NewTask.tsx`, `NewTaskEntry.tsx`, `SourcePicker.tsx`, `NewTaskCompose.tsx` | the new-task screens read their draft and their Cancel from `useNewTaskDraft` (the Work store's, unless a `NewTaskDraftProvider` gives another), and `NewTask` takes an optional `onCreated` and `onOpenTicket`. Without a provider or those props, the Work view is unchanged; they can stay |

## Removing it

1. Switch the flag off, then run the migrations' `down()` (`cli-migrate.ts rollback`, 051 to 045), or drop the seven tables.
2. Delete this folder, `packages/web/src/factory/`, `packages/cli/src/commands/factory/` (and `factory` in the MCP's `DEFAULT_INCLUDE`), `infrastructure/google/gog-mail.source.ts`, the migration files and the test files
   (`tests/unit/factory-*.test.ts`).
3. Revert the hooks listed above: each is a few lines that mention `factory`. The optional model of a workflow-step
   execution does not; it can stay, since it changes nothing while unset.

## Not covered by tests

Drawing the floor is two things. The scene (`packages/web/src/factory/scene.ts`) says what is shown at each frame and
where, with no paint: every machine with its state, its places and what they hold, its quays, its plates' words, every
ticket where it is drawn, every arm where its cup is. It keeps what moves from one frame to the next (tickets easing
towards where the server says they are, riding the belts, carried by cups, sliding to quays, leaving by exits, jumping
between teleporters), and is tested (`scene.test.ts`). A skin (`skins/`) paints that scene and keeps nothing of the
floor: sizes, colours, fonts, and what is left out from far are its own. The view (`renderer.ts`) holds the camera, says
what is under the pointer, and at each frame builds the scene, gives it to the skin, and paints the pieces the skin
returns in their order (`order` in `skins/skin.ts`: by layer, floor then what stands then what is overhead, by depth on
a layer, and what is carried just after what carries it). See `docs/factory/skins-handover.md`.

The skin is chosen in Settings › Appearance, under the theme (`factorySkin` in the settings, `FactorySkinPicker.tsx`,
shown only while the Factory is on): one card a skin, each with a made-up floor painted live by the real renderer in
that skin and the theme in use. There are two (`skins/index.ts`); a saved skin that is no longer offered falls back
to Fleex (`skinInfo`):

- **Fleex** (`skins/fleex.ts`), the default: the floor as it has always been drawn, following the theme. A flat skin:
  everything on one layer, its depth the order the floor has always been painted in.
- **Neon** (`skins/neon.ts`), chosen on `docs/factory/skin-choice.html`: Fleex's shapes on a night floor whatever the
  theme, every line glowing. It takes the theme's accent, lifted until it shines on the night (the chevrons of the
  belts, the Inbound, what is selected). The glow is one picture: once all is painted, a quarter-size copy is blurred
  and laid back over it, before the words, so it costs the same however large the floor. The page around the floor
  (header, console, minimap, what lies over the floor) takes the skin's colours: the CSS variables of a night theme
  made from the theme in use (`nightTheme`, set on the page's own element through `themeVars`), and a monospace
  font. Popups, which open over the whole app, keep the theme. `neon.test.ts` holds every ink of the floor and of
  the page to 4.5 on every ground it is written on, for every built-in theme.

A skin seen from three quarters (none today) would say how high it paints each machine (`liftOf` on `Skin`). The
view then answers for what is seen: a click hits the top or the front face of a machine, the nearest first (`pick`); a ticket is where
it is drawn, as high as what carries it, for a click, a frame dragged over the floor, the card beside it and the
names over it (`ticketPos`, `ticketPlaces`, `anchorOf`). What is dropped (a ticket let go, a machine placed, a ghost)
stays on its tiles.

A skin may give the steps its zoom rests on (`steps` on `Skin`; none does today). The view then zooms by steps
(`FactoryView.wheel`, `zoomAt`, `glide`): a notch of the wheel, or a click on the zoom buttons, sends it to the next
step, it glides there and lands exactly on it; whatever puts it elsewhere (a jump to a ticket, a paste) glides to
the nearest step; framing picks the closest step that still shows everything. It never rests between two. Fleex and
Neon zoom freely.

How the floor is painted is checked by eye, in a browser against a made-up server: what is tested is the scene and the
geometry and the sorting it draws from (`quays.ts`, `machineArt.ts`, `armRules.ts`, `ticketMotion.ts`).

A change to the renderer that should show nothing is checked picture against picture. `packages/web/src/factory/shots/`
is a made-up floor with one of everything (each kind of station in each state, zones, belts that bend, run fast and
cross, gantry, toll, arms, teleporters, an exit, tickets in every phase, one leaving and one jumping), painted the same
frames each time in eleven situations: dark and light themes, close and far, build mode, a lens, the emergency stop.
From `packages/web`, `node scripts/factory-shots/run.mjs shoot <dir>` saves them, on `main` and on the branch, and
`node scripts/factory-shots/run.mjs compare <a> <b> [diff]` says which differ, by how many pixels, and paints where.

The engine, what the module hears from the rest of Fleex, the stats and the SQLite store are tested
(`factory-engine.test.ts`, `factory-module.test.ts`, `factory-stats.test.ts`, `factory-store-sqlite.bun.test.ts`). The Supabase store and a real agent run through a station are not: they need a
live database and an API key. So the cost figures have only been checked against made-up executions.
