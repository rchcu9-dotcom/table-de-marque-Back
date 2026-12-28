# Saisie du challenge (table de marque)

Lot « Saisie du challenge ». Features livrées :
- **1/4, ateliers joueurs J1** (`docs/specs/challenge-saisie-j1-ateliers-joueurs.md`) ;
- **2/4, ateliers gardiens J1** (`docs/specs/challenge-saisie-j1-ateliers-gardiens.md`) ;
- **3/4, finales vitesse joueurs J2** (`docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md`) : voir la section « Finales vitesse joueurs (J2) » ;
- **4/4, gardiens J2** (`docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md`) : voir la section « Gardiens (J2) ».

L'architecture est dans les `.track.md`.

## Stockage
- **Résultat retenu** : `ta_joueurs`, lu tel quel par les pages publiques.
  - Gardiens :
    - Gammes chronométrées (ex-« Arrêt gardien ») : `GARDIEN_TIME_ATELIER` (ms) et `GARDIEN_TEMPS_ATELIER` (`h:mm:ss:mmm`).
    - Vitesse sur la piste : `GARDIEN_TIME_VITESSE` et `GARDIEN_TEMPS_VITESSE`.
    - `GARDIEN_NB_BUT` : copie des buts de la mitraillette J2. La trace fait foi (voir « Gardiens (J2) »).
    - `GARDIEN_TIME_TOTAL` et `GARDIEN_DF/F/V` ne sont plus écrits, seulement lus pour les éditions passées.
  - Joueurs de champ :
    - Vitesse : `TIME_VITESSE` et `TEMPS_VITESSE`.
    - Tir : `TIR1..3`, chacun valant de 0 à 3, classés sur la somme.
    - Glisse & crosse : `TIME_SLALOM`, `TEMPS_SLALOM` et `NB_PORTES` (portes manquées). Le résultat retenu (temps + portes × pénalité) est calculé à la lecture et jamais stocké.
- **Trace** : `challenge_saisies`, en ajout seul.
  - Natures : `RESULTAT`, `ABSENT`, `PRESENT`, `ANNULATION`. La dernière ligne non annulée donne l'état d'absence.
  - Un repassage écrase la colonne de `ta_joueurs`, et l'ancienne valeur reste dans la trace.
  - Un `RESULTAT` de joueur de champ garde dans `details_json.avant` l'instantané des colonnes écrasées, ce qui sert à l'annulation.
- **Passages** : `challenge_passages` (`edition_id`, `ta_equipe_id`, `appelee_at`, `terminee_at`). Une équipe sans ligne est « à venir ». L'équipe « en cours » est calculée et n'est jamais stockée.
- **Pénalités** : `insc_editions.challenge_penalite_porte_s` et `challenge_penalite_but_s` (NULL = 5 s, de 0 à 30).
  - Elles sont lues en SQL brut et absentes du modèle Prisma `InscEdition`, pour que les lectures d'édition ne cassent pas si la migration manque.
  - Elles ne sont pas soumises au verrou de la formule sportive.
- Migrations :
  - `prisma/migrations/20261224120000_challenge_saisies` (feature 2) ;
  - `prisma/migrations/20261226000000_challenge_saisie_joueurs` (feature 1).
  - Base de test :
    - `pnpm run db:test:challenge-saisies:apply --target=rchcu11_tournoi_test` ;
    - `pnpm run db:test:challenge-saisie-joueurs:apply --target=rchcu11_tournoi_test`.
  - Prod : runner gardé `scripts/prod-bascule/` (étape DevOps), avec la validation de Lionel.
  - Table absente : le back démarre quand même.
    - Sans `challenge_saisies` : 503 `CHALLENGE_SAISIE_INDISPONIBLE`.
    - Sans `challenge_passages` : les routes fil, appeler et terminer répondent 503 `CHALLENGE_PASSAGES_INDISPONIBLE`.
    - Sans les colonnes de pénalité : 5 s par défaut, et `PUT …/parametres` répond 503 `CHALLENGE_PARAMETRES_INDISPONIBLES`.

## Routes (privées, `TABLE_DE_MARQUE` et `ORGANISATEUR`)
| Route | Rôle |
|---|---|
| `GET /challenge-saisie/equipes` | Équipes, triées par heure de challenge (`ta_classement.CHALLENGE_SAMEDI`) puis par nom, avec le nombre de gardiens |
| `GET /challenge-saisie/equipes/:taEquipeId/passage` | `{ editionId, saisieOuverte, equipe, gardiens, joueurs, files, atelierSuggere, parametres: { penalitePorteS }, statut, terminable, manquants: { joueurs, gardiens } }` |
| `PUT /challenge-saisie/joueurs/:taJoueurId/ateliers/:atelier` | Gardiens. `atelier` ∈ `gardien_gammes`, `gardien_vitesse`. Corps `{ tempsMs, source: 'CHRONO' \| 'MANUEL' }`. Renvoie la fiche |
| `PUT /challenge-saisie/joueurs/:taJoueurId/presence` | Gardiens. Corps `{ absent, atelier? }`. Sans atelier : tous les ateliers non saisis. Renvoie la fiche |
| `GET /challenge-saisie/fil` | Fil des équipes `{ source: 'CRENEAUX' \| 'ORDRE_EQUIPES', precedente, enCours, suivantes, toutes }`. L'ordre suit les créneaux challenge publiés du J1, sinon l'heure de challenge |
| `POST /challenge-saisie/equipes/:taEquipeId/appeler` | « Appeler au challenge » (la première heure d'appel est conservée). Renvoie le fil |
| `POST /challenge-saisie/equipes/:taEquipeId/terminer` | « Terminer le passage ». Répond 409 `PASSAGE_INCOMPLET` avec `{ joueurs: n°[], gardiens: n°[] }` s'il manque des saisies. Renvoie le fil |
| `PUT /challenge-saisie/joueurs/:taJoueurId/champ/:atelier` | Joueurs de champ. `atelier` ∈ `vitesse`, `tir`, `glisse`. Corps `{ tempsMs, source }`, `{ tirs: [n,n,n] }` ou `{ tempsMs, portes, source }`. Renvoie `{ saisieId, passage }` |
| `PUT /challenge-saisie/joueurs/:taJoueurId/champ/:atelier/presence` | Corps `{ absent }`. Sans effet sur un atelier déjà saisi. Renvoie `{ saisieId \| null, passage }` |
| `POST /challenge-saisie/saisies/:saisieId/annuler` | Annule la dernière saisie `RESULTAT` ou `ABSENT` du couple (joueur, atelier) : 8 s au front, 15 s de tolérance au back. Renvoie `{ passage }` |
| `GET /challenge-saisie/champ/:atelier/classement?limit=5` | Classement provisoire de l'atelier, toutes équipes confondues (`ClassementService`) |
| `GET` / `PUT /challenge-saisie/editions/:editionId/parametres` | `{ penalitePorteS, penaliteButS, modifiable }`. Un changement recalcule le classement public (SSE) |

Refus :
- 409 :
  - `CHALLENGE_NON_DEMARRE` : l'édition active n'est pas `TOURNOI_DEMARRE` (écritures seulement) ;
  - `PASSAGE_INCOMPLET` ;
  - annulation refusée : `ANNULATION_EXPIREE`, `SAISIE_DEPASSEE`, `DEJA_ANNULEE`, `NON_ANNULABLE`.
- 404 : `JOUEUR_INCONNU`, `EQUIPE_INCONNUE`, `SAISIE_INCONNUE`, `EDITION_INCONNUE`.
- 422 :
  - `ATELIER_HORS_POSTE` : un atelier gardien pour un joueur de champ, ou l'inverse ;
  - temps : `TEMPS_HORS_BORNES` et `TEMPS_INVALIDE`. Bornes : gammes 8-90 s, vitesse gardien 8-60 s, vitesse 8-60 s, glisse 8-90 s ;
  - `TIRS_INCOMPLETS`, `PORTES_HORS_BORNES` (de 0 à 10), `PENALITE_INVALIDE`.

Annulation :
- La valeur restaurée est l'instantané `avant` pour un joueur de champ.
- Pour un gardien, c'est le temps du `RESULTAT` précédent, ou une valeur vide. La feature 2 n'écrit pas d'instantané.

Chaque écriture déclenche `ChallengeCacheService.refresh(true)`, qui émet l'événement SSE `challenge` (`GET /challenge/stream`).

Classement public de la glisse :
- `MySqlTentativeAtelierRepository` lit la pénalité de l'édition active.
- Les metrics `glisse_crosse` portent `penaliteMs` seulement si elle diffère de 5 s.
- `ClassementService` et le front (`utils/challengeGlisse.ts`) appliquent `penaliteMs ?? 5000`. Avant, la valeur était codée en dur : 5000 ms côté back, 3000 ms côté front.

## Finales vitesse joueurs (J2)
Règles (domaine pur `src/domain/challenge/services/finales-vitesse/`, partagé par la saisie et la lecture publique) :
- Qualifiés : les 2 meilleurs temps de vitesse du J1 de chaque équipe, classés par temps (à égalité : nom, prénom, id). Moins de 8 qualifiés : 409 `FINALES_IMPOSSIBLES`.
- Quart k = rangs k, 25 − k et `TROISIEME_COUREUR_PAR_QUART[k − 1]` (`format.ts`). C'est la seule constante à changer pour une autre lecture de la règle.
- Demies en serpentin par rang J1 : s1, s4, s5, s8 et s2, s3, s6, s7. Finale : les 2 premiers de chaque demie.
- « Ab. » : sans place, jamais qualifié.

Stockage (migration `prisma/migrations/20261228000000_challenge_finales`) :
- `challenge_finales_tirage` : qualifiés et quart attribué. Calculé en direct depuis le J1, puis figé à la 1re course validée, et supprimé si plus aucune course n'est validée.
- `challenge_finales_arrivees` : une ligne par coureur d'une course validée. Demies et finale se déduisent, elles ne sont pas stockées.
- Trace : `challenge_saisies`, atelier `vitesse_finale`, `RESULTAT` puis `ANNULATION` à la réouverture. Ces lignes ne passent pas par `POST /saisies/:id/annuler` (409 `NON_ANNULABLE`).
- Base de test : `pnpm run db:test:challenge-finales:apply --target=rchcu11_tournoi_test`. Prod : runner gardé, avec la validation de Lionel.
- Sans la migration : 503 `CHALLENGE_SAISIE_INDISPONIBLE` sur ces routes seulement, la saisie du J1 continue.

| Route (privée) | Rôle |
|---|---|
| `GET /challenge-saisie/finales/vitesse` | Tableau complet : qualifiés, tours, prochaine course, classement final, équipes à moins de 2 temps |
| `PUT /challenge-saisie/finales/vitesse/courses/:tour/:numero` | Corps `{ arrivees: [{ taJoueurId, place, abandon }] }`. `tour` ∈ `QF`, `DF`, `F`. Renvoie le tableau |
| `POST /challenge-saisie/finales/vitesse/courses/:tour/:numero/rouvrir` | Efface la course et celles qui en dépendent. Renvoie le tableau |

Refus : 404 `COURSE_INCONNUE` ; 409 `COURSE_EN_ATTENTE`, `COURSE_DEJA_VALIDEE`, `COURSE_NON_VALIDEE` ; 422 `COUREUR_INCONNU`, `PLACE_MANQUANTE`, `PLACE_EN_DOUBLE`, `PLACES_NON_CONSECUTIVES`, `ARRIVANTS_INSUFFISANTS`.

Lecture publique : `GET /challenge/vitesse/j2` (`/vitesse/j3` reste un alias).
- `format: 'J2_2027'` : tables ci-dessus, avec `courses`, `qualifies`, `fige`, et `place` / `abandon` par coureur.
- `format: 'HERITE'` : colonnes `ta_joueurs.QF/DF/F/V`. Utilisé si les tables manquent, s'il n'y a aucun temps J1, ou si rien n'est figé alors que ces colonnes sont remplies (résultats d'une édition passée).
- Horaires des phases : créneaux d'activité du J2 dont le libellé contient « challenge » et « quart », « demi » ou « finale » (hors gardien et mitraillette). Sans créneau, pas d'horaire. Exemple : « Challenge – quarts vitesse ».

## Gardiens (J2)
### Finale vitesse
Même moteur que les joueurs, décrit par `FINALES_GARDIENS` (`finales-vitesse/format.ts`) :
- le meilleur temps de vitesse du J1 de chaque équipe, au moins 4 qualifiés ;
- 4 demies de 3 (1-8-9, 2-7-10, 3-6-11, 4-5-12), le 1er passe, puis une finale à 4 ;
- `discipline = 'vitesse_gardiens'`, trace `vitesse_finale_gardiens`. `quart` désigne ici le numéro de la demie.

Routes privées : les mêmes que les joueurs, sous `/challenge-saisie/finales/vitesse-gardiens`. `tour` ∈ `DF`, `F` (`QF` : 404).
Lecture publique : `GET /challenge/gardien/j2` (`/gardien/j3` reste un alias), formats `J2_2027` et `HERITE` (`GARDIEN_DF/F/V`).

### Mitraillette
Règles (domaine pur `src/domain/challenge/services/mitraillette.ts`) :
- tous les gardiens passent, du dernier au premier des gammes du J1 ; sans temps aux gammes, ils passent en premier ;
- résultat = buts × pénalité par but, calculé à la lecture ; à égalité, le meilleur temps aux gammes passe devant ;
- le dernier résultat est retenu.

Stockage : `challenge_saisies`, atelier `gardien_mitraillette`, `details_json = { buts, avant }`. **Seule la trace dit si un gardien est passé** : `GARDIEN_NB_BUT` vaut 0 par défaut en prod.

| Route | Rôle |
|---|---|
| `GET /challenge-saisie/mitraillette` | Gardiens dans l'ordre de passage, file, classement, pénalité |
| `PUT /challenge-saisie/mitraillette/gardiens/:taJoueurId/resultat` | Corps `{ buts }` (0 à 50, sinon 422 `BUTS_INVALIDES`). Renvoie `{ saisieId, mitraillette }`. « Repasser » = même appel |
| `PUT /challenge-saisie/mitraillette/gardiens/:taJoueurId/presence` | Corps `{ absent }`. Sans effet sur un gardien déjà passé |
| `GET /challenge/gardien/mitraillette` (publique) | `{ disponible, penaliteButS, scheduledAt, passes, total, classement }` |

`POST /challenge-saisie/saisies/:saisieId/annuler` vaut aussi pour la mitraillette.

Horaires : créneaux d'activité du J2 nommés par exemple « Challenge – demies vitesse gardiens », « Challenge – finale vitesse gardiens » et « Challenge – mitraillette ».

## Front
- Onglet **Challenge** de `/table-de-marque` (`?onglet=challenge`) : `components/tableDeMarque/challenge/EcranChallenge.tsx`.
  - Fil des équipes : `challenge/fil/FilEquipes.tsx`.
  - Joueurs : `challenge/joueurs/`, avec les étapes, le joueur en piste, la saisie vitesse, tir et glisse, la liste de passage, le classement provisoire et le bandeau « Annuler » de 8 s.
  - Gardiens : `challenge/gardiens/`.
  - Finales vitesse J2 : `challenge/finales/EcranFinalesVitesse.tsx`, ouvert par `&vue=finales-vitesse`. Contrôles en miroir du back : `utils/challengeSaisie/controlesCourse.ts`. Le même écran sert aux gardiens (`&vue=finales-vitesse-gardiens`) ; les différences sont dans `configFinales.ts`.
  - Mitraillette J2 : `challenge/mitraillette/EcranMitraillette.tsx`, ouvert par `&vue=mitraillette`.
  - Pénalités : `challenge/ParametresChallengeDialog.tsx`, ouvert par le bouton ⚙ et repris en ligne dans les Paramètres sportifs.
- Avancement automatique : la réponse `passage` d'une saisie remplace le cache, et `files[atelier].enPiste` désigne le joueur suivant.
- Chronos :
  - `utils/chrono/chronoStore.ts` : un store de module avec plusieurs chronos en parallèle, des instants pris au clic et une persistance `sessionStorage` `tdm-chronos`. Hook : `hooks/useChrono.ts`.
  - Le champ temps et chrono est commun aux joueurs et aux gardiens : `challenge/joueurs/ChampTempsChrono.tsx`.
