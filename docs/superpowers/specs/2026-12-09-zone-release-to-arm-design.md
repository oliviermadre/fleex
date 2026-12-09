# Release d'une zone vers un bras choisi — design court

## Intention
Dans une zone à release manuelle qui a plusieurs bras de sortie, choisir **par ticket, au moment du Release**,
le bras qui le sort. Aujourd'hui `release()` ne fait que `released = true` et le premier bras dont les conditions
tiennent (ordre interne du moteur) le prend : ni l'humain ni la config ne décident. Seuls contournements : drag & drop
sur le convoyeur, ou modifier la zone/les bras à chaque fois.

## Objectifs / non-objectifs
- Objectif : un repère visible par bras de sortie de zone, et « Release A / B / C » dans le HUD.
- Zéro configuration requise : ça marche dès qu'une zone a deux bras.
- Non-objectif : outcomes sur les zones (approche 2, écartée), changement du release auto/batch.
- Anti-objectif : un ticket relâché qui reste bloqué sans explication.

## Approches
1. **Release vers un bras** — retenue. `release(ticketId, armId?)`, le ticket retient le bras visé, lui seul le prend.
2. Outcomes sur la zone (comme une gate) + bras filtrés sur l'outcome — écartée : configuration par zone et par bras,
   exactement la friction à éviter.

## Design
- **Nom des bras.** Tout bras, quelle que soit sa source, peut recevoir un nom optionnel (`ArmSpec.name?`), saisi
  dans sa config en build mode. Un bras nommé affiche son nom sur le floor (petite étiquette près de sa base) et dans
  ses tooltips / sa fiche.
- **Repère des bras de zone.** En plus, chaque bras dont la source est une zone reçoit une lettre A, B, C… calculée à
  partir de la géométrie (ordre horaire autour de la zone, en partant du haut-gauche), donc stable tant que les bras ne
  bougent pas. Le libellé affiché est « A · nom » ou « A ». *(Mon choix : ajouter un bras peut décaler les lettres ;
  acceptable, elles sont visibles.)*
- **État.** `FactoryTicketState.releasedTo?: string` (id du bras). Stocké dans le JSON d'état existant, pas de migration.
  Remis à vide quand le ticket entre dans une machine (comme `released`).
- **Moteur.** `pickFor` pour une source zone : si `releasedTo` est posé, seul ce bras peut prendre le ticket, **et son
  choix passe outre les conditions du bras** (décision manuelle). Les autres bras l'ignorent. Si le bras visé n'existe
  plus dans le layout, `releasedTo` est effacé et le comportement actuel reprend.
- **API.** `POST /api/factory/tickets/:id/release` accepte un corps optionnel `{ armId }` ; refus si ce bras ne sort
  pas de la zone du ticket. Sans corps : comportement actuel.
- **HUD.** Zone avec un seul bras de sortie : Release inchangé. Avec plusieurs : « Release › » ouvre un sous-menu
  (comme Send to ›), un bouton par bras, libellé « Release A » + nom / destination en sous-titre. Sélection multiple :
  même sous-menu, appliqué à tous ceux qui sont dans une même zone (sinon release simple).
- **Snapshot.** Expose, pour chaque zone, ses bras de sortie avec lettre et nom, et pour le ticket son `releasedTo`
  (affiché sur la puce : « → B »).
- **CLI / talk.** `fleex factory ticket release <ref> --arm <lettre|id>` ; commande talk `release` idem en argument.
- **Build mode.** Champ « Nom » dans la config de n'importe quel bras (un seul bras à la fois : un nom est propre à chaque bras).

## Laissé au builder
Placement exact de la lettre sur le dessin du bras ; écrans mobiles (au minimum : release simple inchangé).

## Changé après livraison (retour utilisateur)
- Un bras nommé s'appelle par son nom seul, partout (floor, HUD, talk, `--arm` accepte le nom) ; la lettre ne sert qu'aux bras sans nom.
- Une zone sélectionnée avec deux bras ou plus : Release › bras relâche tous les tickets qui y attendent par ce bras ; « Any arm » laisse décider les conditions.
- Le corps de l'API est `{ arm }` (id, lettre ou nom), pas `{ armId }`.
