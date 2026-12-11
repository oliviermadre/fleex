# Zones : heures d'ouverture, lots à créneaux, agent au départ — design

Maquette retenue : canvas « Zone — repensée » (https://claude.ai/artifact/FfB8JW6B4kNjRLKkF91hPn), planche
« La zone, repensée » (8 situations animées) et planche « Piste A, par taille ».

## Intention

Une zone doit pouvoir dire **quand** ses tickets ont le droit de sortir (« bloqués de 22 h à 6 h », « pas du vendredi
18 h au lundi 9 h », « pas le vendredi, pas d'astreinte »), quel que soit son mode de sortie : c'est le *release
train*. Aujourd'hui c'est impossible : un horaire de lot est un **instant** de libération (`daily` ou `cron`), pas une
**fenêtre** ouverte ou fermée.

Et une zone doit **montrer** toutes ses règles sur le floor. Aujourd'hui la couleur dit le statut (ce qui la fait
passer pour une autre sorte de machine), le cadenas dit le mode, et rien ne dit l'horaire, l'agent ni needs you.

Les trois cas d'usage qui fondent ce design (dits par l'utilisateur) :
1. **Release note tous les 10 tickets** : la pipeline dépose les tickets dans la zone ; tous les 10, le lot part,
   un agent écrit la release note sur les 10, tous vont à l'exit.
2. **Release train** : 10 tickets **OU** tous les jours à 18:00 sauf ven/sam/dim **OU** le mercredi à 15:00, le lot
   part vers la station de merge.
3. **Release train à forte cadence** : toutes les 2 h, mais pas en heures non ouvrées (nuit, week-end) ni le
   vendredi (pas d'astreinte, on ne met pas en prod une veille de week-end).

Et : déclencher un agent même pour un ticket unitaire a du sens (ex. notifier un système externe quand un ticket est
libéré).

## Objectifs, non-objectifs, anti-objectifs

- **Objectifs**
  - des heures d'ouverture hebdomadaires par zone, qui filtrent toute sortie automatique ;
  - des déclencheurs de lot : un seuil de taille et/ou plusieurs créneaux ;
  - un agent au départ, en mode lot **et** en mode « un à la fois » ;
  - un rendu de zone qui montre toutes ces règles (piste A) ;
  - corriger le clignotement de la case « Run an agent on the lot » (voir plus bas).
- **Non-objectifs (hors périmètre, assumés)**
  - un **calendrier global** partagé entre zones (astreintes, jours fériés) : envisagé plus tard, pas maintenant ;
  - des paquets **stricts** de N (10 + 10 + 1) : on ajoutera l'option si le besoin vient ;
  - des fenêtres plus fines que l'heure ;
  - l'Inbound : il garde son rendu actuel (parachute), ce design ne touche que les zones « non inbound ».
- **Anti-objectifs**
  - un ticket bloqué sans que la zone dise pourquoi ni jusqu'à quand ;
  - une zone existante qui change de comportement sans qu'on l'ait touchée (voir Migration).

## Approches

1. **Tout sur la zone** — **retenue**. La grille hebdomadaire, les déclencheurs et l'agent sont des champs de la
   zone. Chaque zone porte et montre ses propres règles. Coût : la même grille doit être ressaisie par zone (un
   « copier la grille de… » pourra venir plus tard).
2. **Calendriers partagés** — écartée pour maintenant : une entité « Heures ouvrées » de la factory, référencée par
   les zones. Plus puissante (une astreinte change, toutes les zones suivent), mais un nouvel objet, son écran, ses
   cas de suppression, et la zone ne porte plus ses règles sur le canvas. L'utilisateur garde l'idée pour plus tard :
   le modèle de l'approche 1 doit pouvoir accueillir un jour une référence à un calendrier à la place de la grille.
3. Réutiliser le Scheduler — écartée : un Scheduler déclenche des runs, il ne retient pas des tickets.

## Règles de gestion (décidées avec l'utilisateur)

### Ce qui ne change pas
- **Le statut** est posé **à l'arrivée** dans la zone (`engine.ts`, entrée en zone → `applyStatus`). Seul son
  affichage change (écrit, plus une couleur).
- **Needs you** : inchangé.
- **Trois modes de sortie** : `manual` (parquée), `auto` (un à la fois), `batch` (par lot).
- Un ticket ne sort que quand un bras le prend ; la sortie « un à la fois » reste un ticket à la fois.

### Heures d'ouverture (nouveau)
- Une grille **lundi → dimanche × 0 h → 24 h**, par cases d'une heure, verte (ça peut sortir) ou rouge (ça reste).
  Interprétée dans le **fuseau de la zone**.
- **Pas de grille = toujours ouvert** (comportement d'aujourd'hui).
- **`manual`** : la grille ne s'applique pas. C'est un humain qui libère, quand il veut.
- **`auto`** : en rouge, rien ne sort, même en mode auto ; les tickets restent parqués. Au retour du vert, la sortie
  reprend, un à la fois.
- **`batch`** : voir les déclencheurs ci-dessous.
- **Les gestes humains passent outre la grille** : « Release » sur un ticket, « Form a lot now », « Let it out as
  it is » agissent même en rouge. *(Mon choix : un humain qui clique sait ce qu'il fait ; la grille règle
  l'automatique.)*

### Déclencheurs de lot (refonte de `batch`)
- Un lot a **un seuil de taille** (« à partir de N ») et/ou **une liste de créneaux**. Au moins l'un des deux.
  Le premier déclencheur qui se produit en vert l'emporte (le **OU** du cas 2).
- **Seuil de taille.** Il compte les tickets qui attendent.
  - Atteint **en vert** : le lot se forme à l'instant.
  - Atteint **en rouge** : rien ne se forme ; le lot se forme **dès le retour du vert**.
  - Le lot formé par le seuil prend **tout ce qui attend**, pas exactement N. Exemple : seuil 10, 21 tickets
    accumulés pendant le week-end fermé → un seul lot de 21 lundi à l'ouverture. *(Changement : aujourd'hui
    `dueLot` prend les N premiers.)*
- **Créneaux.** Trois formes, cumulables dans la liste :
  - **une heure, certains jours** : « 18:00 mon–thu », « 15:00 wed » (jours au choix, tous par défaut) ;
  - **toutes les N heures** : « every 2 h », calées sur minuit dans le fuseau de la zone (00:00, 02:00, 04:00…) ;
  - **cron** (avancé, cinq champs), comme aujourd'hui.
  - Un créneau qui tombe **en vert** forme un lot de **tout ce qui attendait** à cet instant (comme aujourd'hui).
  - Un créneau qui tombe **en rouge** est **sauté** : rien ne part, et il n'est pas rattrapé à l'ouverture. Le
    prochain départ est le prochain créneau vert. Exemple (cas 3) : « every 2 h », ouvert mon–thu 9 h–19 h ; jeudi
    20:00 est sauté, le prochain départ est lundi 10:00.
  - Un créneau vert manqué pendant que le serveur était arrêté reste rattrapé : au redémarrage s'il est vert, sinon
    **à l'ouverture suivante** (un seul lot, de tout ce qui attend). Le moteur cherche donc le dernier créneau **vert**
    passé depuis le dernier lot, pas seulement le dernier créneau. *(Mon choix ; aujourd'hui `dueLot` ne regarde que
    le tout dernier créneau, qui peut être rouge, et ce cas se perdrait sans bruit.)*
- Un lot sans seuil (créneaux seuls) part à chaque créneau vert **quelle que soit sa taille** (s'il y a au moins un
  ticket).
- Le reste de la mécanique des lots ne change pas : liste figée à la formation, un seul lot ouvert à la fois, tickets
  arrivés après → lot suivant.

### Agent au départ (élargi)
- L'action « un agent tourne avant que ça sorte » quitte le lot et devient un réglage de la zone : **« Run an agent
  when tickets leave »** (persona, modèle, prompt).
- **`batch`** : un run par lot, avant que le lot sorte (comportement actuel, inchangé : brief = les tickets du lot,
  réponse écrite dans le fil de chacun, 3 essais puis attente d'un humain).
- **`auto`** : **un run par ticket**, au moment où il est libéré, avant que le bras puisse le prendre. Brief = ce
  ticket seul. *(Mon choix : bloquant, comme pour le lot, pour que « l'agent a notifié » soit vrai quand le ticket
  sort.)* Plusieurs runs de tickets peuvent tourner en même temps, dans les limites du floor. *(En `auto`, un ticket à la fois aussi pour les runs : les runs parallèles viennent des Release humains.)*
- **Échec en `auto`** (décidé) : après 3 essais, le ticket est **mis de côté** dans la zone, marqué en échec, avec
  « Relancer » et « Laisser sortir ». **La zone ne se bloque pas** : le ticket suivant est libéré et a son propre run.
- **Release humain** (décidé) : en `manual` et en `auto`, le bouton Release d'un ticket lance un run pour ce ticket ;
  « Release all N » lance N runs (dans les limites du floor). En `batch`, Release sort le ticket **sans** agent, comme
  « Let it out as it is ».
- **Une fois le feu vert donné, ça sort** (décidé) : le feu vert est donné quand le lot se forme ou quand le ticket est
  libéré. Si le run finit (ou réessaie) après la fermeture, le lot ou le ticket sort quand même, sans attendre le vert.
  Un « Relancer » humain en rouge fait de même.
- Stockage des runs par ticket : `factory_lots` ne tient qu'un lot ouvert par zone ; les runs par ticket ont besoin de
  leur propre état persistant (essais, erreur, exécution) — nouvelle table ou extension, au choix du builder, avec sa
  migration et ses policies RLS Supabase.
- Les runs de zone comptent dans les limites de runs du floor, comme les runs de lot aujourd'hui.

## Modèle de données

```ts
interface ZoneSpec {
  kind: 'zone'; status?: TicketStatus | ''; release: 'manual' | 'auto' | 'batch';
  needsYou?: boolean; inbound?: boolean;
  /** Fuseau de la zone : heures d'ouverture et créneaux. Défaut : fuseau local du navigateur à la création. */
  timezone?: string;
  /** Heures d'ouverture : 7 chaînes (mon…sun) de 24 caractères '1' (ouvert) / '0' (fermé). Absent : toujours ouvert. */
  hours?: string[];
  /** Mode batch : seuil et/ou créneaux. */
  batch?: { size?: number; slots?: ZoneSlot[] };
  /** Agent lancé quand des tickets sortent (par lot en batch, par ticket sinon). */
  onRelease?: { persona: string; model?: string; prompt: string };
}
type ZoneSlot =
  | { kind: 'at'; time: 'HH:MM'; days?: Weekday[] }   // days absent = tous les jours
  | { kind: 'every'; hours: number }                    // 1..12, calé sur minuit
  | { kind: 'cron'; cron: string };
type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
```

*(Mon choix pour `hours` : 7 chaînes de 24 caractères, lisibles dans le JSON du floor et triviales à éditer en grille.)*
Le jour où un calendrier global existera, `hours` pourra être remplacé par une référence (`calendar: id`) sans toucher
au reste.

### Migration (à la lecture, pas de migration de base)
Les floors sont du JSON ; la normalisation (`normaliseBatch` et la normalisation des zones) lit l'ancienne forme et
écrit la nouvelle :
- `batch.schedule {mode:'daily', time}` → `batch.slots = [{kind:'at', time}]` ;
- `batch.schedule {mode:'cron', cron}` → `batch.slots = [{kind:'cron', cron}]` ;
- `batch.timezone` → `timezone` de la zone ;
- `batch.run` → `onRelease`.
- Pas de `hours` → toujours ouvert. **Une zone existante se comporte exactement comme avant**, à une exception près,
  voulue : un lot formé par le seuil prend désormais tout ce qui attend (au lieu des N premiers).
- `limit` (règle IN WORK, supprimée le 2026-12-10) : ignoré s'il traîne dans un floor ; l'aide du CLI le mentionne
  encore (`packages/cli/src/commands/factory/machine/_shared.ts`), à retirer.

### Le clignotement de « Run an agent on the lot »
Cause : cocher la case envoie `run: { persona: '', prompt: '' }` ; `normaliseBatch` (`lots.ts`) ne garde `run` que
si `persona || prompt.trim()`, donc le jette ; le snapshot revient sans `run` et la case se décoche aussitôt.
Correctif : la normalisation garde un agent à moitié saisi (c'est déjà l'intention écrite au-dessus de la fonction :
« an action half written is kept, and said as a gap ») ; c'est `batchGap` qui dit ce qui manque. Avec ce design, le
même principe s'applique à `onRelease`.

## Moteur

- `isOpen(zone, at)` : vrai sans grille ; sinon la case (jour, heure) de `at` dans le fuseau de la zone.
- **`auto`** (`updateZone`) : si `!isOpen(now)`, rien n'est libéré. Avec `onRelease`, le ticket libéré passe d'abord
  par un run (état visible : « agent en cours » sur le ticket) ; il n'est pris par un bras qu'après le succès.
- **`batch`** (`updateBatch` / `dueLot`) :
  - pas de lot si `!isOpen(now)` ;
  - seuil : `waiting.length >= size` → lot de tout ce qui attend ;
  - créneaux : le dernier créneau passé ne compte que s'il était **vert à son instant** ; un créneau rouge n'ouvre
    rien et ne sera pas rattrapé ;
  - `nextAt` (déjà exposé) devient le **prochain créneau vert**.
- **Snapshot** : pour chaque zone avec grille, `open: boolean` et `nextChange` (ISO, quand elle ouvre ou ferme) ;
  pour un lot, `nextAt` = prochain départ. Le rendu en a besoin pour `OPEN · CLOSES 19:00`, `CLOSED · OPENS MON
  09:00`, `NEXT DEPARTURE THU 18:00`, `SKIPPED · CLOSED`, `LEFT · 6 TICKETS`.

## Console de la zone (build mode)

- **Setup** : nom, needs you, inbound (inchangés).
- **Tickets leave** : statut posé, mode (inchangés).
- **Heures d'ouverture** (auto et batch) : une grille 7 × 24 qu'on peint au glisser (vert/rouge), des préréglages
  (« Always open », « Office hours mon–fri 9–18 », « Closed at night ») et le fuseau. Une phrase dit l'effet : « In
  red, nothing leaves by itself; a slot in red is skipped. »
- **Un lot se forme** (batch) : le seuil (« from N tickets », vide = pas de seuil) et la liste des créneaux (ajouter
  « at time, on days » / « every N hours » / « cron »). Le bloc d'état du lot actuel reste.
- **Run an agent when tickets leave** (tous modes) : la carte actuelle « On each lot », déplacée et renommée ; son
  texte d'aide dit « one run per lot » ou « one run per ticket » selon le mode.

## Rendu sur le floor (piste A)

Référence : les deux planches du canvas. En résumé :
- **Zone neutre** : plus de couleur de statut sur la peinture de la zone (pointillés, coins, fond).
- **Coin haut droit, toujours aux mêmes places** : agent, needs you, mode de sortie (cadenas fermé rouge ; cadenas
  ouvert vert + chevrons ; pile de lot ambre). Agent et needs you absents : leur icône reste, pâle.
- **Ligne 2** : à gauche `SET <STATUS>` (pastille avec le point de couleur du statut, ou `STATUS UNCHANGED`) ; à
  droite la règle du lot (`LOT ≥ 10` / `OR 18:00 MON–THU · WED 15:00`, ou `LOT ON SLOTS` + créneaux).
- **Stock** : de haut gauche à bas droite, rangée après rangée, comme l'étagère de l'Exit ; `+N` quand ça déborde.
- **Bas gauche** : le gros compteur, toujours.
- **Bas droite** : la semaine en 7 barres (vert/rouge), un curseur sur l'heure courante, l'état écrit au-dessus.
- **Entre les deux** (lot à créneaux) : un bloc de deux lignes, étiquette grise + valeur colorée :
  `NEXT DEPARTURE` / `THU 18:00` (ambre), `LEFT · 6 TICKETS` / `THU 18:00` (vert, quelques secondes après un
  départ), `SKIPPED · CLOSED` / `THU 20:00` (rouge, au passage d'un créneau sauté).
- **Textes en anglais**, jours en trigrammes (`MON`, `TUE`…).
- **Par taille** (planche « par taille ») :
  - toujours : nom (tronqué), compteur, icône du mode ;
  - dès 4 de large : agent et needs you ;
  - dès 3 de haut : la ligne 2 ; sous 5 de large, `SET` devient un point + statut et la règle s'abrège
    (`≥10 +2 SLOTS`) ; sous 3 de haut, le statut est un point devant le nom ;
  - dès 4 × 3 : la grille, son état écrit au-dessus dès 5 de large ; plus petit : un point vert/rouge à côté du
    compteur (+ `OPEN`/`CLOSED` dès 3 de large) ;
  - lot à créneaux, dès 3 de haut : le prochain départ, qui passe avant l'état écrit de la grille (la grille se
    compacte sous 6 de large) ;
  - le stock remplit ce qui reste.
- **Animations** : l'arrivée et la sortie des tickets restent celles d'aujourd'hui ; le cadre d'un lot qui se forme
  (pointillés ambre autour des tickets du lot) ; l'icône de l'agent qui s'agite pendant son run ; le bloc du départ
  qui bascule. Rien pour qui a demandé moins de mouvement.

## CLI, MCP, API
- L'aide du CLI (`factory machine`) décrit la nouvelle forme (`timezone`, `hours`, `batch.slots`, `onRelease`) et
  n'écrit plus `limit`.
- L'API de patch de machine accepte la nouvelle forme ; l'ancienne reste lue (migration à la lecture).
- `fleex factory` / talk : rien de nouveau à exposer au-delà des champs.

## Tests attendus
- `isOpen` : grille absente, case verte/rouge, fuseau, changement d'heure.
- `dueLot` : seuil en vert / en rouge puis ouverture (lot de tout ce qui attend) ; créneau vert ; créneau rouge
  sauté et non rattrapé ; créneau vert manqué serveur arrêté → rattrapé ; `every N h` calé sur minuit ; jours.
- `updateZone` auto : rien ne sort en rouge ; avec `onRelease`, le bras n'attrape qu'après le run.
- `auto` + `onRelease` : un ticket en échec après 3 essais est mis de côté et le suivant sort ; Release humain lance
  un run (pas en `batch`) ; un run qui finit en rouge laisse sortir.
- Créneau vert manqué serveur arrêté, redémarrage en rouge → lot à l'ouverture suivante.
- Normalisation : ancienne forme → nouvelle ; agent à moitié saisi gardé (le clignotement).
- Rendu : un test par palier de la planche « par taille » sur la fonction de mise en page (ce qui est montré pour une
  taille donnée).

## Laissé au builder
- Le détail visuel de l'éditeur de grille (préréglages exacts, peinture au glisser) tant qu'il tient dans la console.
- Comment le ticket montre « agent en cours » en mode `auto` (réutiliser ce qui existe pour les runs de station).
- Le découpage en commits.
