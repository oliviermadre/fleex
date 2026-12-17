# 1:1 — tranche verticale du « Bureau »

Maquette interactive d'une seconde surface de Fleex, à côté de l'usine : ce qui dure (des personnes, des rituels)
plutôt que ce qui traverse (des tickets). Ouvrir [`prototype.html`](./prototype.html) dans un navigateur. Toutes les
données sont simulées ; rien n'est branché sur un serveur Fleex. « Aujourd'hui » y est le jeudi 17 décembre.

Le but : vérifier qu'un 1:1 se fait sans tordre le ticket ni la Factory, en n'ajoutant au moteur que trois choses.

## Ce que la maquette montre

| Écran | Contenu |
|---|---|
| **1:1** | La liste des personnes, et pour chacune son dossier : prochain 1:1, actions ouvertes (à moi, à elle), note, historique des occurrences, automatismes. |
| **Prep** | Un document écrit avant l'occurrence, à partir de la note, des deux derniers comptes rendus et des actions ouvertes. Écrit par l'automatisme, ou à la demande (« Préparer maintenant », avec consignes). |
| **Suivi** | « Le 1:1 est terminé » simule la fin du meeting : un compte rendu, et des propositions (actions à clore, actions à ouvrir, mise à jour de la note). Rien n'est appliqué avant validation ; chaque proposition se décoche, chaque nouvelle action va dans la liste ou à l'usine. |
| **Ma journée** | Les 1:1 du jour, ce qui reste à relire, les actions de mon côté, toutes personnes confondues. |

Parcours à essayer : ouvrir la prep de Camille → « Le 1:1 est terminé » → valider le suivi → le dossier a changé
(actions, note, historique, prochain 1:1) → « Préparer maintenant » : la nouvelle prep part du dossier à jour.

## Sous le capot

`M` (ou « Sous le capot » dans la barre) pose sur chaque élément ce qu'il est dans le moteur : en bleu ce qui existe,
en orange ce qui est nouveau, en jaune ce qui reste à vérifier.

| Dans la maquette | Dans Fleex | État |
|---|---|---|
| Une personne et son dossier | `Person` : nom, emails, série d'agenda, note | **nouveau** |
| « La veille à 18:00 », « à la fin du meeting » | `RoutineTrigger` de `kind: 'event'` (ancre début ou fin, décalage) ; aujourd'hui `manual`, `once`, `cron` | **nouveau** |
| Les écrans Bureau | Une surface à part, sur le même serveur | **nouveau** |
| Le 1:1 et sa cadence | Série Google lue par l'agenda (`AgendaItem` `external`, `AgendaAttendee`) | existe |
| Lancer une prep ou un suivi | Run sans ticket : `RunSubject` (`brief`, `documentIds`, `heading`), comme une routine ou un item Factory | existe |
| Prep, compte rendu | Deliverable lié à l'occurrence (`calendarEventLinkKey`, `AgendaExternalLink`) | existe |
| La note | Deliverable standalone (migration 044), versionné (058) | existe |
| Valider le suivi, mode Exécution | Run en `needs_review` / `human_gate` | existe |
| Une action | Ticket du board Personal (`assignee`, `dueDate`) | existe, à vérifier |
| Envoyer à l'usine | `POST /api/factory/items`, item fait main | existe |

## À vérifier avant de coder

- **Le transcript.** Le suivi suppose que l'agent lit le transcript du meeting. Un MCP donné à l'agent suffit
  peut-être ; sinon c'est un connecteur de plus, donc une quatrième brique.
- **Les actions en tickets.** Il manque le lien ticket ↔ personne, et l'origine (« 1:1 du 10 déc. »). Côté surface,
  un ticket doit s'afficher comme une ligne à cocher, pas comme une carte.
- **Les propositions.** La maquette les montre structurées (clore, ouvrir, patch de note). Un deliverable est du
  markdown : soit le run rend aussi une sortie structurée, soit la surface lit une liste de tâches dans le document.
- **Qui écrit la note.** Ici l'agent ne la modifie que par proposition acceptée. À tenir côté serveur, pas seulement à l'écran.

## Hors périmètre

Les projets (liste, suivi), l'inbox de tâches hors 1:1, la création d'une personne et le rattachement d'une série
d'agenda, la recherche, le mobile au-delà d'un repli en une colonne.

## Raccourcis

`1` Ma journée · `2` 1:1 · `J`/`K` personne suivante, précédente · `M` sous le capot · `Échap` fermer.
