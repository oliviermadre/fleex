# Release d'une zone vers un bras choisi — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nommer n'importe quel bras (optionnel), lettrer A, B, C… les bras qui sortent d'une zone, et relâcher un ticket de zone vers un bras choisi (« Release › A / B / C »).

**Architecture:** Le serveur garde le bras visé dans l'état JSON du ticket (`releasedTo`) ; `pickFor` ne laisse que ce bras prendre le ticket, sans regarder ses conditions. Une fonction pure `zoneArmLetters` (serveur, recopiée côté web comme le veut la convention « web mirrors server types ») donne les lettres. Le web ajoute un sous-menu Release, un champ Nom au formulaire de bras et les libellés sur le floor.

**Tech Stack:** TypeScript, Fastify (server), React + canvas (web), vitest, CLI commander (`CommandDef`).

**Spec:** `docs/superpowers/specs/2026-12-09-zone-release-to-arm-design.md`

## Global Constraints

- Pas de migration : `releasedTo` vit dans le JSON `state` de `FactoryTicketRow`, `name` dans le JSON du layout (`MachineBase.name` existe déjà).
- Nom de bras : `trim()`, tronqué à 40 caractères, supprimé s'il est vide (même règle que les téléporteurs, `engine.ts` ~l.457).
- Lettres : A…Z puis `27`, `28`… ; ordre horaire autour de la zone : côté haut gauche→droite, droit haut→bas, bas droite→gauche, gauche bas→haut.
- Libellé d'un bras de zone : `"A · nom"`, ou `"A"` sans nom ; bras hors zone : son nom seul, ou rien.
- Le choix manuel passe outre les conditions du bras visé.
- Sans `armId`, `release` se comporte exactement comme aujourd'hui.
- Les types web (`packages/web/src/factory/types.ts`) restent un miroir à la main des types serveur : ne pas les importer de `packages/server`.
- Typecheck : `npm run lint` (construit d'abord shared). Tests : `npx vitest run <fichier>`.
- QA de bout en bout sur le workspace `qa` (voir CLAUDE.md), jamais `fleex start` sans `--workspace qa`.

## Review Focus

1. Bras visé **supprimé** du layout (ou layout re-sauvé) alors qu'un ticket est relâché vers lui : le ticket doit être pris par le comportement normal, pas rester bloqué. → test Task 2.
2. Ticket relâché vers B puis **déplacé à la main** dans une autre zone : `releasedTo` est effacé, il attend un nouveau Release. → test Task 2.
3. `armId` désignant un bras d'une **autre zone** ou une lettre inconnue : erreur 4xx lisible, l'état ne change pas. → test Task 2.
4. Bras visé dont la **destination est pleine** : le ticket attend ce bras, aucun autre ne le prend. → test Task 2.
5. Sélection multiple répartie sur **plusieurs zones** : pas de sous-menu, Release simple. → test Task 5.

---

### Task 1: Lettres des bras de zone (serveur) + nom de bras normalisé

**Files:**
- Create: `packages/server/src/factory/arm-letters.ts`
- Modify: `packages/server/src/factory/engine.ts` (normalisation des bras, ~l.438-443)
- Test: `packages/server/tests/unit/factory-arm-letters.test.ts`, `packages/server/tests/unit/factory-engine.test.ts`

**Interfaces:**
- Produces: `zoneArmLetters(zone: Pick<MachineSpec,'x'|'y'|'w'|'h'>, arms: ArmSpec[]): Map<string, string>` : ne retient que les bras dont la tuile source `(x - DX[dir], y - DY[dir])` est dans le rectangle de la zone ; renvoie `armId → lettre`.
- Produces: `armLabel(arm: ArmSpec, letter?: string): string` : la règle de libellé des Global Constraints.
- Produces: `resolveArm(zone, arms: ArmSpec[], ref: string): string | null` : `ref` est un id de bras ou une lettre (insensible à la casse) ; renvoie l'id, ou null s'il ne sort pas de cette zone.

- [ ] **Step 1: Write the failing tests** (`factory-arm-letters.test.ts`)
  - zone `{x:1,y:1,w:3,h:2}` ; bras `top` en (2,0) dir 3, `right` en (4,1) dir 0, `bottom` en (1,3) dir 1, `left` en (0,2) dir 2, `stray` en (9,9) dir 0 → `{top:'A', right:'B', bottom:'C', left:'D'}`, `stray` absent.
  - deux bras à droite en (4,1) et (4,2) → la ligne y=1 est A, y=2 est B ; deux en bas en (1,3) et (3,3) → x=3 avant x=1.
  - `armLabel({..., name:' Splitter '} , 'A')` → `'A · Splitter'` après normalisation ; `armLabel(arm, 'B')` sans nom → `'B'` ; sans lettre avec nom → `'Splitter'` ; ni l'un ni l'autre → `''`.
  - `resolveArm(zone, arms, 'b')` → `'right'` ; `resolveArm(zone, arms, 'right')` → `'right'` ; `resolveArm(zone, arms, 'stray')` → `null` ; `'Z'` → `null`.
- [ ] **Step 2:** `npx vitest run packages/server/tests/unit/factory-arm-letters.test.ts` → FAIL (module absent).
- [ ] **Step 3:** Écrire `arm-letters.ts` (tri par `(côté, position)` comme dans les Global Constraints ; le côté se lit à la position du bras par rapport au rectangle).
- [ ] **Step 4:** Dans `engine.ts`, à la normalisation d'un bras : `name` = `trim().slice(0, 40)`, supprimé si vide. Test dans `factory-engine.test.ts` : un layout avec un bras `name: '  ' ` puis relu n'a pas de `name` ; `name: 'x'.repeat(50)` est relu avec 40 caractères.
- [ ] **Step 5:** `npx vitest run packages/server/tests/unit/factory-arm-letters.test.ts packages/server/tests/unit/factory-engine.test.ts` → PASS.
- [ ] **Step 6:** Commit `feat(factory): arms can be named, and arms out of a zone get a letter`.

### Task 2: Release vers un bras (moteur + API + operate)

**Files:**
- Modify: `packages/server/src/factory/types.ts` (`FactoryTicketState`), `packages/server/src/factory/engine.ts` (`pickFor` ~l.1083, `release` ~l.2077, les remises à zéro de `released` ~l.870, 1670, 1839), `packages/server/src/factory/factory.routes.ts:208`, `packages/server/src/factory/operate.ts:97`
- Test: `packages/server/tests/unit/factory-engine.test.ts`, `packages/server/tests/unit/factory-floor-routes.test.ts`, `packages/server/tests/unit/factory-operate.test.ts`

**Interfaces:**
- Consumes: `resolveArm` (Task 1).
- Produces: `FactoryTicketState.releasedTo?: string` (id de bras) ; `engine.release(ticketId: string, arm?: string): Promise<void>` (`arm` = id ou lettre) ; `POST /api/factory/tickets/:ticketId/release` avec corps optionnel `{ arm?: string }`.

- [ ] **Step 1: Write the failing tests** (`factory-engine.test.ts`, à côté de « a manual zone keeps a ticket until it is released »), sur `boot([zone('backlog',1,1), arm('a1',3,1,0), zone('east',4,1), arm('a2',1,3,1), zone('south',1,4)])` :
  - `release('a', 'a2')` → après `run(2)`, `where('a')` = `'south:zone'` ; `release('a', 'B')` donne le même résultat que `'a2'` si `a2` est la lettre B (vérifier avec `zoneArmLetters`, sinon utiliser la bonne lettre).
  - le bras visé a une condition que le ticket ne remplit pas (`arm('a2',1,3,1,'type',['bug'])`, ticket sans type bug) → il le prend quand même.
  - `release('a', 'nope')` et `release('a', <id d'un bras d'une autre zone>)` → rejet `FactoryError`, `released` reste false.
  - bras visé supprimé du layout (`setLayout` sans `a2`) après le release → le ticket sort par `a1`.
  - ticket relâché vers `a2`, puis `transfer('a', { machineId: 'east' })` → `releasedTo` absent, `released` false.
  - destination de `a2` pleine (zone `south` avec `limit: 0` ou occupée selon ce que permet le moteur) → après `run(3)` le ticket est toujours dans `backlog`, pas dans `east`.
  - sans argument → comportement actuel inchangé (le test existant passe toujours).
- [ ] **Step 2:** `npx vitest run packages/server/tests/unit/factory-engine.test.ts` → les nouveaux tests échouent.
- [ ] **Step 3:** Implémenter :
  - `release(ticketId, arm?)` : si `arm` est fourni, le résoudre avec `resolveArm` sur la zone du ticket et ses `takers` ; null → `FactoryError('That arm does not take from this zone')` ; sinon `t.s.releasedTo = id`.
  - `pickFor`, branche zone : si `t.s.releasedTo` désigne l'un des `s.takers`, seul ce bras prend (`arm.spec.id === releasedTo`, sans `wants`) ; sinon, logique actuelle.
  - `delete t.s.releasedTo` partout où `released` est remis à false.
- [ ] **Step 4:** Route : lire `request.body?.arm` (chaîne, sinon ignoré) et appeler `engine.release(id, arm)`. Test dans `factory-floor-routes.test.ts` : POST avec `{ arm: 'zzz' }` → 400 et message ; avec un bras valide → 200 et `releasedTo` dans le snapshot.
- [ ] **Step 5:** `operate.ts:97` : un ticket relâché avec `releasedTo` se décrit « Released, waiting to be taken by arm B » (lettre, plus le nom s'il y en a un, via `armLabel`). Test dans `factory-operate.test.ts`.
- [ ] **Step 6:** `npx vitest run packages/server/tests/unit/factory-engine.test.ts packages/server/tests/unit/factory-floor-routes.test.ts packages/server/tests/unit/factory-operate.test.ts` → PASS ; `npm run lint` → OK.
- [ ] **Step 7:** Commit `feat(factory): release a ticket out of its zone by the arm you pick`.

### Task 3: CLI `--arm`

**Files:**
- Modify: `packages/cli/src/commands/factory/ticket/release/index.ts`
- Test: `packages/cli/tests/unit/factory-floors.test.ts` (ou le test CLI de release existant, s'il y en a un)

**Interfaces:**
- Consumes: le corps `{ arm }` de la route (Task 2).

- [ ] **Step 1:** Test : `release 42 --arm B` poste `{ arm: 'B' }` ; sans option, `{}`.
- [ ] **Step 2:** Lancer le test → FAIL.
- [ ] **Step 3:** Ajouter `--arm <arm>` (« Letter shown on the floor (A, B…) or arm id: only that arm takes it out ») ; la description de la commande mentionne l'option.
- [ ] **Step 4:** Test → PASS. Le MCP est généré depuis la CLI (`packages/mcp/src/generator.ts`) : vérifier que l'outil release expose l'option.
- [ ] **Step 5:** Commit `feat(cli): factory ticket release --arm`.

### Task 4: Web : miroir des types, lettres, libellés, champ Nom

**Files:**
- Modify: `packages/web/src/factory/types.ts` (`FactoryTicketState.releasedTo?`), `packages/web/src/factory/armRules.ts`, `packages/web/src/factory/scene.ts:561`, `packages/web/src/factory/FactoryArmForm.tsx`, les listes « arm · … » de `FactoryMachinePopup.tsx`, `FactoryMachineConsole.tsx`, `FactorySchedulerPopup.tsx`, `FactoryWebhookPopup.tsx`, `FactoryGithubIntakePopup.tsx`
- Create: `packages/web/src/factory/armLetters.ts` (miroir de `arm-letters.ts` : `zoneArmLetters`, `armLabel`)
- Test: `packages/web/src/factory/armLetters.test.ts` (mêmes cas que la Task 1), `packages/web/src/factory/FactoryArmForm.test.tsx`

**Interfaces:**
- Produces: `zoneArmLetters`, `armLabel` (mêmes signatures que la Task 1) ; `armCaption(arm: ArmSpec, takers: ArmSpec[], letter?: string, boardName?): string` dans `armRules.ts` = `[armLabel(arm, letter), armTag(arm, takers, boardName)].filter(Boolean).join(' · ')`.

- [ ] **Step 1:** Tests : les cas de la Task 1 sur la copie web ; `armCaption` avec lettre, nom et condition → `'A · Splitter · type is Bug'` ; `FactoryArmForm` : saisir un nom puis quitter le champ appelle le patch avec `{ name: 'Splitter' }` ; vider le champ envoie `{ name: '' }`.
- [ ] **Step 2:** Lancer les tests → FAIL.
- [ ] **Step 3:** Implémenter ; dans `scene.ts:561`, le `tag` d'un bras devient `armCaption(...)` avec la lettre si sa source est une zone ; les listes « arm · … » des popups utilisent `armCaption`. Le champ Nom du formulaire suit le motif `TextValues` (enregistré en quittant le champ ou sur Entrée), pour tout bras.
- [ ] **Step 4:** Tests → PASS ; `npm run lint` → OK.
- [ ] **Step 5:** Commit `feat(factory): name any arm; zone arms show their letter on the floor`.

### Task 5: Web : sous-menu Release ›, ticket « → B », commandes talk

**Files:**
- Modify: `packages/web/src/factory/factoryMenu.ts` (~l.29, 71, 161, 177, 196), `packages/web/src/factory/FactoryPage.tsx` (~l.1025, 1190, 1235), `packages/web/src/factory/factoryStore.ts:89,357`, `packages/web/src/factory/factoryApi.ts:61`, `packages/web/src/factory/talkCommands.ts`, l'étiquette de nom du ticket dans `scene.ts`
- Test: `packages/web/src/factory/factoryMenu.test.ts`, `packages/web/src/factory/talkCommands.test.ts`, `packages/web/src/factory/scene.test.ts`

**Interfaces:**
- Consumes: `zoneArmLetters`, `armLabel` (Task 4).
- Produces: `MenuContext.ticket.exits?: { id: string; letter: string; label: string; to: string }[]` (`to` = nom de la machine de destination, pour le titre) ; même champ `exits` sur `TicketGroup` ; `act.release(armId?: string)` ; `factoryApi.release(ticketId, arm?)` et `store.release(ticketId, arm?)` (POST `{ arm }`) ; `CommandTicket.exits?: { id: string; letter: string }[]`.

- [ ] **Step 1: Write the failing tests**
  - `factoryMenu.test.ts` : ticket en zone, non relâché, `exits` de longueur 2 → le slot 0 est `Release` avec `menu` ; ses slots 0 et 1 sont `Release A` / `Release B` (titre « …by arm A · Splitter, to Splitter ») et appellent `release('id-A')` / `release('id-B')` ; il y a un slot retour. `exits` de longueur 0 ou 1 → Release simple, sans menu, `release()` sans argument.
  - groupe : `group.exits` posé (tous les tickets relâchables sont dans la même zone) → sous-menu ; `group.exits` absent (plusieurs zones) → Release simple.
  - `talkCommands.test.ts` : avec deux exits, les commandes `release-a` et `release-b` existent et appellent `release(id, armId)` ; avec un seul, `release` seul comme aujourd'hui.
  - `scene.test.ts` : un ticket `released` avec `releasedTo` d'un bras lettré B affiche `→ B` dans son étiquette de nom.
- [ ] **Step 2:** Lancer les trois fichiers de test → FAIL.
- [ ] **Step 3:** Implémenter. Le sous-menu suit le motif `sendTo` (`menu(...)`, `BACK_SLOT`) ; les exits se calculent dans `FactoryPage` depuis le layout affiché (bras dont la source est la zone du ticket) et `zoneArmLetters`. Pour le groupe, `exits` n'est posé que si tous les tickets relâchables sont dans la même zone.
- [ ] **Step 4:** Tests → PASS ; `npm run lint` → OK ; `npx vitest run packages/web/src/factory` → PASS.
- [ ] **Step 5:** Commit `feat(factory): Release › A / B / C picks the arm a ticket leaves its zone by`.

### Task 6: QA de bout en bout + doc

**Files:**
- Modify: `packages/server/src/factory/README.md` (paragraphe « Release by arm » : lettres, nom, le choix passe outre les conditions, effacé quand le ticket change de machine)

- [ ] **Step 1:** QA sur le workspace `qa` selon CLAUDE.md : `start --workspace qa` ; créer un board et un ticket ; via l'API, poser un layout zone + 2 bras + 2 zones ; `ticket release <n> --arm B --workspace qa` ; `curl` le snapshot : le ticket arrive dans la zone du bras B. Puis `--arm Z` → message d'erreur. Release sans `--arm` : même résultat sur `main` et sur la branche (diff normalisé).
- [ ] **Step 2:** Nettoyage complet (stop/remove des deux instances, suppression des DB `qa@…`, suppression du worktree de base) ; consigner commandes, sorties et preuve du nettoyage dans le rapport.
- [ ] **Step 3:** Mettre à jour le README ; commit `docs(factory): release by arm`.
