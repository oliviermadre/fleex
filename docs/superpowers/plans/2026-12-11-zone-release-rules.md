# Zones : heures d'ouverture, lots à créneaux, agent au départ — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une zone a des heures d'ouverture hebdomadaires, des lots déclenchés par un seuil et/ou des créneaux, un agent lancé au départ (par lot ou par ticket), et un rendu « piste A » qui montre toutes ces règles.

**Architecture :** tout est porté par `ZoneSpec` (JSON du floor, migration à la lecture). Le calcul des heures et des créneaux vit dans un module pur côté serveur (`zoneHours.ts`), le moteur s'en sert pour filtrer les sorties et former les lots, et expose dans le snapshot ce que le rendu affiche. Les runs « par ticket » réutilisent la table et la mécanique des lots (`factory_lots`, trigger `release`). Côté web, un module pur décide de ce qu'une taille de zone affiche (`zoneLook.ts`) ; le skin le dessine.

**Tech Stack :** TypeScript, Fastify, SQLite / Supabase (migrations maison), `cron-parser`, React + Zustand, canvas 2D, Vitest (+ `bun test` pour les stores SQLite).

**Spec :** `docs/superpowers/specs/2026-12-11-zone-release-rules-design.md` — maquette : https://claude.ai/artifact/FfB8JW6B4kNjRLKkF91hPn (planches « La zone, repensée » et « Piste A, par taille »).

## Global Constraints

- Ne jamais modifier une migration commitée ; nouvelle migration `057_…` avec policies RLS Supabase si table créée (`CLAUDE.md`).
- Typecheck : `npm run lint` à la racine (construit `shared` d'abord).
- Tests web : `cd packages/web && npx vitest run src/factory` ; serveur : `cd packages/server && npx vitest run tests/unit/factory` ; stores SQLite : `bun test` sur les fichiers `*.bun.test.ts`.
- Une zone existante se comporte comme avant, sauf : un lot déclenché par le seuil prend **tout ce qui attend**.
- Textes de la zone sur le canvas **en anglais**, jours en trigrammes `MON TUE WED THU FRI SAT SUN`.
- `hours` : 7 chaînes (lundi → dimanche) de 24 caractères `'1'`/`'0'` ; absent = toujours ouvert ; une grille toute à `'1'` est enregistrée comme absente.
- « every N h » : N ∈ 1..12, calé sur minuit dans le fuseau de la zone (cron `0 */N * * *`).
- Agent au départ : 3 essais, délais `LOT_RETRY_MS` existants ; un geste humain passe outre la grille ; ce qui a reçu le feu vert sort même si la zone a fermé entre-temps.
- L'Inbound garde son rendu (parachute) ; le skin 3D (`skins/three`) n'est pas touché.
- Ne pas mettre à jour le bestiaire (`docs/factory/…`) : le code fait foi (mémoire utilisateur).

## Review Focus

1. **Fuseau et changement d'heure** : une zone `Europe/Paris` ouverte 9–19 doit ouvrir à 9 h locales le dimanche du passage à l'heure d'été comme d'hiver → test dans Task 2.
2. **Grille toute rouge** : la zone ne s'ouvre jamais ; `nextChange` est `null`, rien ne plante, rien ne sort, la zone affiche `CLOSED` sans « opens » → tests Task 2 et Task 3.
3. **« Release all 15 » avec agent et limite de runs du floor à 3** : 3 runs démarrent, les 12 autres attendent leur tour (statut `open`), aucun ne passe en échec → test Task 6.
4. **Ticket sorti à la main (drag) ou zone changée de mode pendant son run par ticket** : la ligne est close sans libérer quoi que ce soit, aucun run orphelin ne relâche un ticket ailleurs → test Task 6.
5. **Créneau vert manqué serveur arrêté, redémarrage en rouge** : le lot se forme à l'ouverture suivante, une seule fois → test Task 3.

---

### Task 1 : Modèle de zone et migration à la lecture (serveur)

**Files :**
- Modify : `packages/server/src/factory/types.ts` (ZoneSpec, ZoneBatch, `SchedulerSchedule` inchangé)
- Modify : `packages/server/src/factory/lots.ts` (`normaliseBatch`, `batchGap` → `zoneGap`)
- Modify : `packages/server/src/factory/engine.ts:500-506` (branche zone de `normaliseLayout`)
- Test : `packages/server/tests/unit/factory-lean.test.ts` (describe « a zone that lets out by lots »)

**Interfaces :**
- Produces :
  - `type Weekday = 'mon'|'tue'|'wed'|'thu'|'fri'|'sat'|'sun'`
  - `type ZoneSlot = { kind: 'at'; time: string; days?: Weekday[] } | { kind: 'every'; hours: number } | { kind: 'cron'; cron: string }`
  - `interface ZoneBatch { size?: number; slots?: ZoneSlot[] }`
  - `ZoneSpec` gagne `timezone?: string; hours?: string[]; onRelease?: { persona: string; model?: string; prompt: string }`
  - `normaliseBatch(raw: unknown): { batch: ZoneBatch; legacy: { timezone?: string; run?: ZoneSpec['onRelease'] } }`
  - `normaliseHours(raw: unknown): string[] | undefined`
  - `normaliseOnRelease(raw: unknown): ZoneSpec['onRelease'] | undefined` — garde un agent à moitié saisi (persona ou prompt vides) dès que `raw` est un objet
  - `zoneGap(spec: Pick<ZoneSpec, 'release'|'batch'|'timezone'|'onRelease'>): string | null` (remplace `batchGap` ; mêmes phrases + `'no threshold and no slot'`)

- [ ] **Step 1 : tests qui échouent**

```ts
it('reads the old lot settings as the new ones', () => {
  const z = normaliseLayout(layoutWith(zone('z', 0, 0, { release: 'batch', batch: { size: 5, schedule: { mode: 'daily', time: '18:00' }, timezone: 'Europe/Paris', run: { persona: 'writer', prompt: 'Sum up' } } }))).machines[0] as ZoneSpec;
  expect(z).toMatchObject({ timezone: 'Europe/Paris', batch: { size: 5, slots: [{ kind: 'at', time: '18:00' }] }, onRelease: { persona: 'writer', prompt: 'Sum up' } });
  expect((z.batch as Record<string, unknown>).schedule).toBeUndefined();
});
it('reads a cron schedule as a cron slot', () => { /* schedule {mode:'cron', cron:'0 9 * * 1'} → slots [{kind:'cron', cron:'0 9 * * 1'}] */ });
it('keeps an agent half written, and says what it lacks', () => {
  const z = normaliseLayout(layoutWith(zone('z', 0, 0, { release: 'auto', onRelease: { persona: '', prompt: '' } }))).machines[0] as ZoneSpec;
  expect(z.onRelease).toEqual({ persona: '', prompt: '' });
  expect(zoneGap(z)).toBe('no persona for its action');
});
it('keeps opening hours as seven days of 24 hours, and none when always open', () => {
  expect(normaliseHours(['1'.repeat(24), ...Array(6).fill('0'.repeat(24))])).toHaveLength(7);
  expect(normaliseHours(Array(7).fill('1'.repeat(24)))).toBeUndefined();
  expect(normaliseHours(['10x'])).toBeUndefined();
});
it('keeps slots it can use', () => {
  expect(normaliseBatch({ slots: [{ kind: 'at', time: '18:00', days: ['mon', 'thu', 'xyz'] }, { kind: 'every', hours: 30 }, { kind: 'cron', cron: '' }] }).batch.slots)
    .toEqual([{ kind: 'at', time: '18:00', days: ['mon', 'thu'] }]);
});
it('keeps the agent of a zone whatever its release, and its lots only in batch', () => { /* auto + onRelease → gardé ; auto + batch → batch supprimé */ });
```

Mettre à jour le test existant ligne ~258 (`normaliseBatch({ size: 10.7, schedule…})`) vers la nouvelle forme de retour.

- [ ] **Step 2 : `npx vitest run tests/unit/factory-lean.test.ts`** → FAIL (exports manquants).
- [ ] **Step 3 : implémenter.** Dans `normaliseLayout`, branche zone : `const { batch, legacy } = normaliseBatch(m.batch)` ; `m.timezone = str(m.timezone) || legacy.timezone || (m.hours || batch.slots?.length ? 'UTC' : undefined)` ; `m.onRelease = normaliseOnRelease(m.onRelease ?? legacy.run)` (supprimé s'il est `undefined`) ; `m.hours = normaliseHours(m.hours)` ; `m.batch` gardé seulement si `release === 'batch'`. Slots : `at` exige `HH:MM`, jours filtrés et dédupliqués, `days` vide ⇒ absent ; `every` exige un entier 1..12 ; `cron` non vide ≤ 120 caractères. Remplacer chaque appel à `batchGap` par `zoneGap` (engine, `lotViews`, `formLot`).
- [ ] **Step 4 : tests serveur factory** → PASS (`npx vitest run tests/unit/factory`).
- [ ] **Step 5 : commit** `feat(factory): a zone keeps its hours, slots and agent; old lot settings read as new`

---

### Task 2 : Heures d'ouverture et créneaux (module pur)

**Files :**
- Create : `packages/server/src/factory/zoneHours.ts`
- Test : `packages/server/tests/unit/factory-zone-hours.test.ts`

**Interfaces :**
- Consumes : `ZoneSlot`, `ZoneSpec` (Task 1) ; `CronExpressionParser` de `cron-parser` (comme `lots.ts`).
- Produces :
  - `isOpen(hours: string[] | undefined, tz: string, at: number): boolean`
  - `nextChange(hours: string[] | undefined, tz: string, at: number): number | null` — prochain instant où l'état change (null : jamais, ou pas de grille)
  - `slotCron(slot: ZoneSlot): string` — `at` → `${m} ${h} * * ${dows|*}` (dimanche = 0), `every` → `0 */N * * *`, `cron` → tel quel
  - `lastGreenSlot(slots: ZoneSlot[] | undefined, hours: string[] | undefined, tz: string, at: number): number | null` — le créneau passé le plus récent qui tombait en vert (balayage arrière, 8 jours au plus)
  - `lastRedSlot(…same…): number | null` — le créneau passé le plus récent, s'il était rouge et plus récent que `lastGreenSlot`
  - `nextGreenSlot(…same…): number | null` — le prochain créneau qui tombera en vert (balayage avant, 8 jours au plus)
  - `slotError(slot: ZoneSlot, tz: string): string | null`

- [ ] **Step 1 : tests qui échouent** (dates en UTC explicites ; une grille `office = mon–thu 09–19`) :

```ts
const office = ['mon', 'tue', 'wed', 'thu'].map(() => '0'.repeat(9) + '1'.repeat(10) + '0'.repeat(5)).concat(['0'.repeat(24), '0'.repeat(24), '0'.repeat(24)]);
it('is open where the grid is green, in the zone’s time zone', () => {
  expect(isOpen(office, 'Europe/Paris', Date.parse('2026-12-10T08:30:00Z'))).toBe(true);  // jeu 09:30 Paris
  expect(isOpen(office, 'Europe/Paris', Date.parse('2026-12-10T07:30:00Z'))).toBe(false); // jeu 08:30
  expect(isOpen(undefined, 'UTC', 0)).toBe(true);
});
it('opens at 9 local on both sides of a clock change', () => {
  expect(isOpen(office, 'Europe/Paris', Date.parse('2027-03-29T07:00:00Z'))).toBe(true);  // lun 09:00 CEST
  expect(isOpen(office, 'Europe/Paris', Date.parse('2026-10-26T08:00:00Z'))).toBe(true);  // lun 09:00 CET
});
it('says when the zone changes next, and never for a grid all red', () => {
  expect(nextChange(office, 'UTC', Date.parse('2026-12-10T18:30:00Z'))).toBe(Date.parse('2026-12-10T19:00:00Z'));
  expect(nextChange(office, 'UTC', Date.parse('2026-12-10T20:00:00Z'))).toBe(Date.parse('2026-12-14T09:00:00Z')); // ven fermé → lun
  expect(nextChange(Array(7).fill('0'.repeat(24)), 'UTC', 0)).toBeNull();
});
it('skips a slot in red and finds the next green one', () => {
  const every2: ZoneSlot[] = [{ kind: 'every', hours: 2 }];
  const thu20 = Date.parse('2026-12-10T20:00:30Z');
  expect(lastGreenSlot(every2, office, 'UTC', thu20)).toBe(Date.parse('2026-12-10T18:00:00Z'));
  expect(lastRedSlot(every2, office, 'UTC', thu20)).toBe(Date.parse('2026-12-10T20:00:00Z'));
  expect(nextGreenSlot(every2, office, 'UTC', thu20)).toBe(Date.parse('2026-12-14T10:00:00Z'));
});
it('reads a time on some days', () => {
  const slots: ZoneSlot[] = [{ kind: 'at', time: '18:00', days: ['mon', 'tue', 'wed', 'thu'] }, { kind: 'at', time: '15:00', days: ['wed'] }];
  expect(nextGreenSlot(slots, undefined, 'UTC', Date.parse('2026-12-09T12:00:00Z'))).toBe(Date.parse('2026-12-09T15:00:00Z')); // mer
  expect(nextGreenSlot(slots, undefined, 'UTC', Date.parse('2026-12-11T12:00:00Z'))).toBe(Date.parse('2026-12-14T18:00:00Z')); // ven → lun
});
```

- [ ] **Step 2 : run** → FAIL (module absent).
- [ ] **Step 3 : implémenter** `zoneHours.ts`. Jour/heure locaux via `Intl.DateTimeFormat(…, { timeZone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' })`. Balayages de créneaux via `CronExpressionParser.parse(cron, { currentDate, tz })` `.prev()`/`.next()` jusqu'à un vert ou 8 jours. `nextChange` : avancer d'heure pleine en heure pleine (≤ 7×24 pas).
- [ ] **Step 4 : run** → PASS.
- [ ] **Step 5 : commit** `feat(factory): opening hours and slots of a zone`

---

### Task 3 : Les lots respectent la grille

**Files :**
- Modify : `packages/server/src/factory/lots.ts` (`dueLot`, retire `batchSlots`/`triggerOf`/`batchScheduleError` au profit de `zoneHours.ts`)
- Modify : `packages/server/src/factory/engine.ts` (`slotsOf`, `updateBatch`, `lotViews`, snapshot)
- Modify : `packages/server/src/factory/types.ts` (`ZoneLotView`, nouveau `ZoneHoursView`)
- Test : `packages/server/tests/unit/factory-lean.test.ts`, `packages/server/tests/unit/factory-zone-hours.test.ts`

**Interfaces :**
- Consumes : Task 2.
- Produces :
  - `dueLot(batch: ZoneBatch | undefined, waiting: readonly { ticketId: string; since: string }[], open: boolean, lastGreen: number | null): { trigger: LotTrigger; ticketIds: string[]; dueAt: string | null } | null` — rien si `!open` ; seuil atteint ⇒ **tous** les `waiting` ; créneau ⇒ ceux arrivés avant `lastGreen`.
  - `ZoneLotView` gagne `skippedAt: string | null` (dernier créneau rouge, s'il est plus récent que le dernier vert) et `last: { at: string; tickets: number } | null` (dernier lot sorti) ; `nextAt` = `nextGreenSlot`.
  - `interface ZoneHoursView { open: boolean; nextChange: string | null }` ; snapshot : `zones?: Record<string, ZoneHoursView>` pour chaque zone qui a une grille.

- [ ] **Step 1 : tests qui échouent** — dans `factory-lean.test.ts` :
  - `dueLot({ size: 2 }, w3, true, null)` → `ticketIds` = les 3 (et non les 2 premiers) ;
  - `dueLot({ size: 2 }, w3, false, null)` → `null` ;
  - `dueLot({ slots }, w, true, lastGreen)` → ceux arrivés avant `lastGreen` ;
  - moteur (horloge injectée comme les tests existants ~l.388) : zone `batch` `size: 2` + grille `office`, 3 tickets un vendredi 12:00 → aucun lot ; on avance au lundi 09:00 → un lot de 3 ;
  - moteur : `every 2 h`, grille `office`, serveur « redémarré » (nouvel engine sur le même store) un jeudi 20:00 avec un ticket arrivé le jeudi 17:00 et aucun lot formé à 18:00 → rien en rouge, puis au lundi 09:00 un lot ; puis rien de plus à 09:00 suivant (Review Focus 5) ;
  - snapshot : `zones.z` = `{ open: false, nextChange: '…' }` ; grille toute rouge ⇒ `nextChange: null` (Review Focus 2) ; `lots.z.nextAt` = prochain créneau vert, `skippedAt` posé à jeudi 20:00.
- [ ] **Step 2 : run** → FAIL.
- [ ] **Step 3 : implémenter.** Les tests qui importent `batchSlots` (`factory-lean.test.ts:9`) passent sur les fonctions de `zoneHours.ts`. `slotsOf(spec)` retourne `{ lastGreen, lastRed, nextGreen }` (cache par clé `[slots, hours, timezone]`, relu quand `nextGreen` est passé). `updateBatch` : `dueLot(spec.batch, waiting, isOpen(spec.hours, tz, now), lastGreen)`. Le lot fermé met à jour `last` (garder en mémoire par zone le `{at, tickets}` du dernier `closeLot(…, true)`).
- [ ] **Step 4 : run** les tests factory serveur → PASS.
- [ ] **Step 5 : commit** `feat(factory): lots form in open hours, from every ticket waiting; a slot in red is skipped`

---

### Task 4 : « Un à la fois » respecte la grille

**Files :**
- Modify : `packages/server/src/factory/engine.ts` (`updateZone`)
- Test : `packages/server/tests/unit/factory-engine.test.ts`

**Interfaces :** Consumes `isOpen` (Task 2).

- [ ] **Step 1 : test qui échoue** — zone `auto` avec grille `office` + bras + zone de sortie : à jeudi 23:00 rien n'est relâché après plusieurs ticks ; à vendredi… (fermé) toujours rien ; lundi 09:00 le premier ticket est relâché. Zone `manual` avec grille : `engine.release(id)` à 23:00 relâche (geste humain).
- [ ] **Step 2 : run** → FAIL.
- [ ] **Step 3 : implémenter** : `if (spec.hours && !isOpen(spec.hours, tz, now)) return;` en tête de la partie auto de `updateZone` (après le cas batch).
- [ ] **Step 4 : run** → PASS.
- [ ] **Step 5 : commit** `feat(factory): a zone that lets out one at a time keeps its tickets while closed`

---

### Task 5 : Stockage des runs par ticket

**Files :**
- Create : `packages/server/src/infrastructure/migrations/migrations/057_factory_release_runs.ts` (+ l'enregistrer dans `migrations/index.ts`)
- Modify : `packages/server/src/factory/types.ts` (`LotTrigger` gagne `'release'`)
- Modify : `packages/server/src/factory/engine.ts:708-711` (chargement des lignes ouvertes)
- Test : `packages/server/tests/unit/factory-store-sqlite.bun.test.ts`

**Interfaces :**
- Produces : une ligne `factory_lots` de `trigger: 'release'` = le run d'**un** ticket (`ticketIds: [id]`). Plusieurs peuvent être ouvertes par zone ; un seul lot (autre trigger) reste ouvert par zone. Côté moteur : `private releaseRuns = new Map<string /* ticketId */, FactoryLotRow>()`.

- [ ] **Step 1 : test qui échoue** (bun) : deux `saveLot` de trigger `release` ouverts sur la même zone passent ; un deuxième lot `size` ouvert sur la même zone est toujours refusé ; `listOpenLots` les rend tous.
- [ ] **Step 2 : `bun test packages/server/tests/unit/factory-store-sqlite.bun.test.ts`** → FAIL (index unique).
- [ ] **Step 3 : migration 057** : `DROP INDEX IF EXISTS idx_factory_lots_open` puis `CREATE UNIQUE INDEX IF NOT EXISTS idx_factory_lots_open ON factory_lots(machine_id) WHERE status <> 'done' AND trigger <> 'release'` (SQLite et Postgres acceptent l'index partiel ; pas de nouvelle table, donc pas de nouvelle policy RLS). `down` remet l'ancien index. Au chargement du moteur : `trigger === 'release'` → `releaseRuns.set(ticketIds[0], row)`, sinon `lots`.
- [ ] **Step 4 : run** → PASS ; `npm run lint`.
- [ ] **Step 5 : commit** `feat(factory): a zone can hold one run per ticket alongside its lot`

---

### Task 6 : L'agent au départ, par ticket

**Files :**
- Modify : `packages/server/src/factory/engine.ts` (`updateZone`, `release`, nouveau `updateReleaseRuns`, `retryReleaseRun`, `skipReleaseRun`, snapshot des tickets)
- Modify : `packages/server/src/factory/lots.ts` (nouveau `releaseBrief`)
- Modify : `packages/server/src/factory/factory.module.ts:351-384` (`runLot` lit `zone.onRelease`, brief selon le trigger)
- Modify : `packages/server/src/factory/factory.routes.ts` (2 routes)
- Test : `packages/server/tests/unit/factory-lean.test.ts` (moteur avec `runLot` simulé, comme les tests de lots existants)

**Interfaces :**
- Consumes : Task 5 (`releaseRuns`, trigger `release`), Task 1 (`onRelease`).
- Produces :
  - `releaseBrief(zone: Pick<ZoneSpec, 'name'>, member: LotMember, timezone?: string): string` — même ton que `lotBrief`, « this ticket is being let out of the zone ».
  - snapshot ticket : `releaseRun?: { status: 'open' | 'running' | 'failed'; attempts: number; error: string | null }`
  - `engine.retryReleaseRun(ticketId: string): Promise<void>`, `engine.skipReleaseRun(ticketId: string): Promise<void>` (laisse sortir sans agent)
  - routes `POST /api/factory/tickets/:ticketId/release-run/retry` et `…/release-run/skip`

Règles (spec, décidées) :
- Une libération (auto **ou** humaine en `manual`/`auto`) d'une zone qui a `onRelease` ouvre une ligne `release` au lieu de poser `released` ; `releasedTo` (bras choisi) est gardé et posé à la sortie.
- `updateReleaseRuns` (appelé à chaque tick) : démarre les lignes `open` quand `roomForRun()` le permet ; succès ⇒ `released = true`, ligne `done` ; échec ⇒ mêmes retries que les lots, puis `failed`. **Pas de contrôle de la grille à la sortie.**
- `auto` : n'ouvre pas de nouvelle ligne tant qu'un ticket de la zone a une ligne `open`/`running` ou est relâché-non-pris ; les tickets en `failed` sont ignorés (mis de côté) et ne bloquent pas.
- `batch` : `release()` humain reste sans agent (comme aujourd'hui).
- Ticket qui quitte la zone (drag, `takeBack`) ou zone qui change de mode / perd `onRelease` pendant une ligne : la ligne est close sans libérer (`cancelExecution` si elle tourne).

- [ ] **Step 1 : tests qui échouent :**
  - zone `auto` + `onRelease` : le bras ne prend le ticket qu'après le succès du run simulé ; le run reçoit `ticketIds = [id]` ;
  - échec ×3 ⇒ `releaseRun.status === 'failed'`, le ticket suivant ouvre sa propre ligne et sort ;
  - `skipReleaseRun` ⇒ le ticket en échec sort sans run ; `retryReleaseRun` ⇒ `attempts` remis à 0, relancé ;
  - zone `manual` + `onRelease`, 15 tickets, `maxConcurrentRuns: 3`, `release()` sur chacun ⇒ 3 `running`, 12 `open`, aucun `failed` (Review Focus 3) ;
  - zone `batch` + `onRelease` : `release(id)` humain ⇒ `released` direct, aucune ligne `release` ;
  - run qui finit pendant que la grille est rouge ⇒ le ticket est relâché ;
  - ticket retiré de la zone pendant son run ⇒ ligne `done`, rien n'est relâché ailleurs (Review Focus 4).
- [ ] **Step 2 : run** → FAIL.
- [ ] **Step 3 : implémenter.** Dans le module, `runLot` : `const run = zone.onRelease`, fuseau `zone.timezone || 'UTC'` (plus `zone.batch.timezone`) ; brief `lot.trigger === 'release' ? releaseBrief(…) : lotBrief(…)` ; heading `${name}: ticket #${n}` pour un ticket. Commentaire de réponse : même écriture que pour un lot.
- [ ] **Step 4 : run** les tests factory serveur → PASS ; `npm run lint`.
- [ ] **Step 5 : commit** `feat(factory): a zone runs its agent on each ticket it lets out`

---

### Task 7 : Types, API et store web

**Files :**
- Modify : `packages/web/src/factory/types.ts` (miroir de Tasks 1, 3, 6 : `Weekday`, `ZoneSlot`, `ZoneBatch`, `ZoneSpec`, `ZoneLotView`, `ZoneHoursView`, `FactorySnapshot.zones`, `FactoryTicket.releaseRun`)
- Modify : `packages/web/src/factory/factoryApi.ts`, `packages/web/src/factory/factoryStore.ts`
- Test : `npm run lint` (types) — pas de logique nouvelle.

**Interfaces :**
- Produces : `factoryApi.releaseRun(ticketId: string, what: 'retry' | 'skip')`, `store.releaseRun(ticketId, what): Promise<void>` (même forme que `lot`).

- [ ] **Step 1 : modifier les types ; `npm run lint`** → erreurs aux usages de `batch.schedule`/`batch.run` côté web : les lister.
- [ ] **Step 2 : API + store.**
- [ ] **Step 3 : `npm run lint`** → seules restent les erreurs de la console (corrigées en Task 8). Pas de commit séparé : Task 7 et Task 8 partent ensemble.

---

### Task 8 : La console de la zone

**Files :**
- Create : `packages/web/src/factory/ZoneHoursField.tsx` (grille 7 × 24 peinte au glisser + préréglages + fuseau)
- Create : `packages/web/src/factory/ZoneSlotsField.tsx` (seuil + liste de créneaux)
- Modify : `packages/web/src/factory/FactoryMachineConsole.tsx` (`SetupZone`, `ZoneLots`, `ZoneLotAction` → `ZoneReleaseAgent`, onglet Inside)
- Test : `packages/web/src/factory/ZoneHoursField.test.tsx`, `packages/web/src/factory/FactoryPopups.test.tsx`

**Interfaces :**
- Consumes : Task 7.
- Produces : `ZoneHoursField({ hours, timezone, onChange }: { hours?: string[]; timezone: string; onChange: (next: { hours?: string[]; timezone?: string }) => void })`, `ZoneSlotsField({ batch, onChange }: { batch: ZoneBatch; onChange: (b: ZoneBatch) => void })`. Préréglages : `Always open` (⇒ `hours` absent), `Office hours mon–fri 9–18`, `Closed at night` (22–6 rouge, 7 jours).

- [ ] **Step 1 : tests qui échouent :**
  - `ZoneHoursField` : cliquer-glisser de lun 09 à lun 11 en mode « peindre rouge » appelle `onChange` avec `hours[0]` = `'1'×9 + '000' + '1'×12` ; « Always open » ⇒ `hours: undefined` ;
  - console : cocher « Run an agent when tickets leave » laisse la carte ouverte (régression du clignotement) — le store renvoie le layout normalisé par le serveur simulé avec `{ persona: '', prompt: '' }` ;
  - console : en `auto`, la carte agent dit « one run per ticket » ; en `batch` « one run per lot » ; en `manual` elle est présente aussi ;
  - Inside : un ticket `releaseRun.status === 'failed'` montre `Retry` et `Let it out` qui appellent `store.releaseRun(id, 'retry'|'skip')`.
- [ ] **Step 2 : run** `npx vitest run src/factory` → FAIL.
- [ ] **Step 3 : implémenter.** Cartes, dans l'ordre : Setup · Tickets leave (statut, mode) · Opening hours (auto et batch ; phrase : « In red, nothing leaves by itself; a slot in red is skipped. ») · A lot forms (batch) · Run an agent when tickets leave (tous modes). Primitives existantes uniquement (`Select`, `CommitInput`, `Hint`, `Card`…), couleurs via les variables de thème / `lib/tints.ts`.
- [ ] **Step 4 : run** → PASS ; `npm run lint` → PASS.
- [ ] **Step 5 : commit** (Tasks 7 + 8) `feat(factory): set a zone's hours, slots and agent in its console`

---

### Task 9 : Le rendu « piste A »

**Files :**
- Create : `packages/web/src/factory/zoneLook.ts` (ce qu'une zone montre selon sa taille et ses règles, et où)
- Modify : `packages/web/src/factory/scene.ts` (`ZoneView`, placement du stock des zones non-inbound)
- Modify : `packages/web/src/factory/skins/fleex.ts` (`zone()` pour les zones non-inbound)
- Test : `packages/web/src/factory/zoneLook.test.ts`

**Interfaces :**
- Consumes : snapshot (`zones`, `lots`), `ZoneSpec` (Task 7).
- Produces :
  - `zoneLook(w: number, h: number, z: Pick<ZoneSpec, 'release'|'status'|'needsYou'|'onRelease'|'batch'|'hours'>): ZoneLook`
  - `interface ZoneLook { marks: { agent: boolean; needs: boolean }; line2: 'full' | 'compact' | null; statusDot: boolean; rule: 'full' | 'short' | null; week: 'grid' | 'gridCompact' | 'dot' | null; weekCaption: boolean; departure: boolean; stockTop: number /* tiles from the zone's top */ }`
  - `ruleText(batch: ZoneBatch, short: boolean): { head: string; slots: string | null }` — `LOT ≥ 10` / `OR 18:00 MON–THU · WED 15:00` ; `LOT ON SLOTS` ; court : `≥10 +2 SLOTS`
  - `ZoneView` gagne `hoursView?: ZoneHoursView`, `lotView?: ZoneLotView`, `nowCell?: { day: number; hour: number }` (jour/heure courants dans le fuseau de la zone, calculés côté web avec `Intl`).

Paliers (planche « Piste A, par taille ») — chaque ligne est un test de `zoneLook` :
- toujours : nom, compteur, icône du mode ;
- `marks` (agent + needs you) dès `w >= 4` ;
- `line2` dès `h >= 3` : `'full'` dès `w >= 5`, sinon `'compact'` ; `statusDot` quand `h < 3` et un statut est posé ;
- `rule` : `'full'` dès `w >= 5`, `'short'` sinon (et seulement si `line2`) ;
- `week` : `'grid'` si `w >= 6`, ou `w >= 5` sans départ ; `'gridCompact'` si `w >= 4 && h >= 3` sinon ; `'dot'` en dessous ; `null` sans grille ou en `manual` ;
- `weekCaption` quand `week === 'grid'` ; `departure` pour un lot à créneaux quand `h >= 3` et qu'il tient (`w >= 5`) ;
- `stockTop` : 1.45 sans règle sur deux lignes, 1.6 avec.

Rendu (zones non-inbound) :
- peinture neutre (`pal.text3` / encre du thème), plus de `ZONE_PAINT[status]` ;
- coin haut droit : robot (agent), cloche (needs you), mode (cadenas fermé `pal.danger` / ouvert `pal.ok` + chevrons / pile de lot `pal.amber`) ; absents : même icône, alpha 0.2 ;
- ligne 2 : pastille `SET <STATUS>` (point de `STATUS_COLORS` existant) ou `STATUS UNCHANGED` ; règle à droite en ambre / gris ;
- stock (scene) : rangées de haut gauche à bas droite à partir de `stockTop`, pas de 0.5, jusqu'au haut de la bande du bas, puis `+N` ;
- bas gauche : compteur (`stencil` existant) ;
- bas droite : 7 barres, vert = `pal.ok`, rouge = `pal.danger` alpha 0.38, curseur `nowCell` ; légende `OPEN · CLOSES 19:00` / `CLOSED · OPENS MON 09:00` / `CLOSED` (nextChange null) au-dessus si `weekCaption` ; `dot` : point vert/rouge à côté du compteur + `OPEN`/`CLOSED` dès 3 de large ;
- départ : étiquette grise + valeur — `NEXT DEPARTURE` / `THU 18:00` (ambre), `LEFT · N TICKETS` (vert, 8 s après `lotView.last.at`), `SKIPPED · CLOSED` (rouge, 60 s après `lotView.skippedAt`) ;
- lot en formation : cadre ambre en pointillés autour du stock tant que `lotView.lot` est ouvert/en cours ; robot qui s'agite pendant un run (lot ou ticket) ; rien de tout cela si `stillMotion()`.

- [ ] **Step 1 : tests qui échouent** (`zoneLook.test.ts`) : un `it` par palier ci-dessus, aux tailles 6×4, 5×3, 4×3, 3×2, 2×2, avec les trois zones de la planche (train complet, auto fermé, parquée) ; `ruleText` sur les 3 formes.
- [ ] **Step 2 : run** → FAIL.
- [ ] **Step 3 : implémenter** `zoneLook.ts`, puis `scene.ts`, puis le skin.
- [ ] **Step 4 : `npx vitest run src/factory` + `npm run lint`** → PASS.
- [ ] **Step 5 : contrôle visuel** sur le stack de l'utilisateur (port via `fleex status`) : une zone par situation de la maquette, en light et en dark, comparée aux deux planches. Noter les écarts.
- [ ] **Step 6 : commit** `feat(factory): a zone shows its rules: status set, agent, needs you, release, lot, hours, next departure`

---

### Task 10 : CLI, README, QA de bout en bout

**Files :**
- Modify : `packages/cli/src/commands/factory/machine/_shared.ts:79-82` (aide zone : `timezone`, `hours`, `batch.slots`, `onRelease` ; retirer `"limit": 5`)
- Modify : `packages/server/src/factory/README.md` (section zone)
- Modify : `docs/superpowers/specs/2026-12-11-zone-release-rules-design.md` (une ligne : en `auto`, un ticket à la fois aussi pour les runs ; les runs parallèles viennent des Release humains)

- [ ] **Step 1 : textes** CLI + README.
- [ ] **Step 2 : QA `qa` workspace** (procédure `CLAUDE.md`) : créer un floor avec une zone `batch` (`size: 2`, `slots: [{kind:'every',hours:1}]`, grille fermée maintenant), y déposer 3 tickets par la CLI, vérifier par l'API `GET /api/factory/…snapshot` : aucun lot, `zones.<id>.open === false`, `lots.<id>.nextAt` posé ; repasser la grille ouverte : un lot de 3. Une zone avec l'ancienne forme (`batch.schedule`) relue en nouvelle forme. Comparer avec `main` pour la zone ancienne forme (même comportement hors « lot de tout ce qui attend »). Nettoyage complet.
- [ ] **Step 3 : `npm run lint` + tests factory serveur et web** → PASS.
- [ ] **Step 4 : commit** `docs(factory): zones' hours, slots and agent in the CLI help and README`
