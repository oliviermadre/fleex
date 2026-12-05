# Jev station

A station that asks Jev (TypeSafe's System One model) closed questions about a ticket or an item, and sends it to a
lane from the answers. Jev never names an arm: it answers, the station's own table turns the answers into a lane, and
a lane is an outcome that arms take, as for a Dispatch.

```
ticket or item ─► what Jev reads (template) ─► questions ─► verdict ─► rules, in order ─► lane ─► arm
```

Prototypes (visual intent, not code): the console and the floor drawing were settled on two artifacts, "Console de la
station Jev" and "Station Jev sur le floor" (proposal C, with places and a set-aside bay).

## What Jev is asked

`POST https://api.typesafe.ai/v1/systemone` with `model`, `state` (the content) and `questions` (a map, id → question).
Three question types are used:

| Type | Sent | Answer | What a rule reads |
|---|---|---|---|
| `choice` | `instructions`, `criteria`: option name → explanation | `choice`, `probabilities`, `confidence` | `answer`, `prob` (probability of the answer), `confidence`, `margin` (over the next option) |
| `noul` | `instructions`, optional `criteria: { true, false }` | `noul` (probability of yes) | `p` |
| `score` | `instructions`, `criteria`: ordered level explanations | `score` (0 to last level number), `probabilities`, `confidence` | `score` (brought to 0–1), `confidence` |

A score's levels carry a name (Fleex's own, Jev reads the explanations only) and, optionally, a lane each.

Out of the first version: `box`, images, structured criteria (objects with examples), options built from the ticket,
the probability of one given option in a rule.

## The station's spec

`StationSpec.exec = 'jev'`, with `jev: JevSpec`:

```ts
interface JevSpec {
  slug: string;                 // unique on the floor, set once, prefixes every tag: `tri.kind:bug`
  model: string;                // 'jev-latest', or a pinned id such as 'jev-1.14.0'
  long?: boolean;               // long context (262k tokens) instead of 32k
  state: { ticket: string; item: string };   // templates, `{{ticket.title}}` …
  sources: { thread: { last: number; who: 'all' | 'human' | 'agent' }; deliverables: { last: number; type: string; status: 'any' | 'draft' | 'final' } };
  questions: JevQuestion[];     // key, type, instructions, options | levels | yes/no
  rules: JevRule[];             // { when: JevCond[]; any?: boolean; to: lane }
  fallback: string;             // lane of what no rule takes: 'unsure' by default
  stamp: { answers: boolean; confidence: boolean; lane: boolean };
}
```

`outcomes` follow from it: the lanes of the rules, then the lanes of score levels, then the fallback.

### Routing

1. The rules, in order: the first whose conditions hold (all of them, or any when `any`) names the lane.
2. Else, for each score question that gives lanes to its levels: under its `minConfidence` (0.30 by default) the
   fallback; otherwise the lane of the nearest level.
3. Else the fallback.

Low confidence is not a failure: the ticket leaves by a lane (`unsure`), which an arm leads to a zone for a human.

### What it writes

On a ticket, as `key:value` tags a later arm or Dispatch reads with the existing "Tag value" condition:
`<slug>.<question>:<answer>` (a choice's option, a yes/no or a score as a whole number of hundredths),
`<slug>.<question>-conf:<0–100>` for a choice or a score, `<slug>.lane:<lane>`. Each only when its box is ticked.
One line in the ticket's thread per visit: the lane, the rule, the answers. The verdict (answers, probabilities, the
model version that answered, tokens) is kept with the run (`verdict` column).

On an item: the tags go on the item, the line is the visit's reply.

### Variables of the templates

`ticket.number`, `ticket.title`, `ticket.description`, `ticket.type`, `ticket.priority`, `ticket.complexity`,
`ticket.status`, `ticket.tags`, `ticket.repos`, `ticket.thread` (comments, filtered by `sources.thread`),
`ticket.deliverables` (filtered by `sources.deliverables`).
`item.source`, `item.title`, `item.author`, `item.excerpt`, `item.to`, `item.cc`, `item.labels`, `item.tags`,
`item.attachments` ("yes" or "none"), `item.body`, `item.conversation`.

The mail intake keeps neither Bcc nor the names and sizes of attachments today: those variables wait for it.

Past the context limit the oldest thread messages are left out first, then the text is cut; the line in the thread
says so.

## Behaviour on the floor

A Jev station is a station that runs something (`RUNS`): it has places (`cap`), a switch, and the bay of what is set
aside. So, with nothing new:

| Case | What happens | Where it shows |
|---|---|---|
| Jev answers | the run completes, the ticket is `out` with its lane | at the quay of the arm that takes the lane |
| A lane no arm takes | as any outcome without an arm | the red "NO ARM" tray |
| Low confidence, no rule holds | fallback lane | the arm of `unsure` |
| `429` | the call is tried again after `retry-after` (five times at most, two minutes in all) | the ticket stays in its place, running |
| Another error, or still `429` | the run fails | set aside, amber lamp, the error on the ticket |
| No Jev key | the station starts nothing | tickets held, with a note; the console says where the key goes |
| No question, or neither rule nor level lane | not set up | held, "Unset" |

On the floor it has an agent's round shoulders in its own hue, its places (ASKING, HELD, FREE) in under half its
width (a visit lasts about a second), the bay of what is set aside, and a board of its lanes over the last 7 days: a
light per lane (red when no arm takes it), a bar against the busiest lane and the count. The board stops short of the
right edge, where the arms that take the lanes pick from. A ticket that left is counted at once, before the stats
(asked every minute) count it. A new Jev station is 7 tiles wide.

In Setup, a button writes one rule per option of a choice ("kind is people" → people), optionally only above a
confidence of 0.30, and another the yes and no lanes of a yes/no: rules no one wrote yet, to change afterwards.

In the console, Activity shows what Jev answered on each visit, and says so when today's table would send the same
answers to another lane: a threshold can be tuned against past visits without asking Jev again.

Not in this version: a test bench that asks Jev from the console.

## The key

One key per Fleex instance, in Settings › Connectors, next to Slack: checked with `GET /v1/models` before it is saved,
kept in `~/.fleex/connectors/jev.json` (owner only), never returned (its last four characters only), never in a
layout: an exported floor carries none.

`GET|PUT|DELETE /api/connectors/jev`.

## Code

| Where | What |
|---|---|
| `factory/jev.ts` | pure: normalise the spec, outcomes, render the state, build the request, read the answers, route, tags, the thread line |
| `application/ports/jev.port.ts`, `infrastructure/adapters/typesafe-api.client.ts` | the HTTP calls |
| `application/use-cases/manage-jev-connector.ts`, `infrastructure/adapters/file-jev-connection.store.ts`, `connectors.routes.ts` | the key |
| `factory/station-runner.ts`, `factory/factory.module.ts` | a `jev` runner, as `script` has one |
| `factory/engine.ts` | `jev` among the executors, its set-up gap, the tags a run asks to write, the verdict on the run |
| migration `055_factory_run_verdicts` | `verdict` on `factory_runs` and `factory_item_runs` |
| `web/src/factory` | the kind on the floor (shape, hue, lanes board), the console's Setup, the verdicts in Activity |
| `web/src/components/settings/ConnectorsTab.tsx` | the Jev card |

## Cost

Input tokens only, $0.042 per million (Jev 1.14): a ticket of 1,500 tokens is about $0.00006. A Jev run counts in the
floor's limits (runs per hour, runs in flight) as any run does.
