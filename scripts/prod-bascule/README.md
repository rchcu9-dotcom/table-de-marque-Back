# Bascule de staging sur la base de PRODUCTION + mode « Préparation tournoi »

Migration : `prisma/migrations/20261018000000_prod_rattrapage_preparation_tournoi/migration.sql`.

## Ce que fait la migration (sur `rchcu11_tournoi`)

1. Crée les 20 tables absentes de la prod (`insc_*`, `planning_*`, `format_*`,
   `presentation_articles`) et leurs clés étrangères — `CREATE TABLE IF NOT EXISTS`,
   `FOREIGN KEY IF NOT EXISTS` (MariaDB). Aucune table ni colonne existante modifiée :
   le back de prod (`main`, Cloud Run) continue de fonctionner.
2. Amorce les données, lues dans `rchcu11_tournoi_test` :
   - le compte Google ORGANISATEUR (accès à l'admin) ;
   - les 27 articles de la page Présentation ;
   - l'édition **2026 à `TOURNOI_DEMARRE`** (dates réelles 23–25 mai 2026) → c'est l'édition
     publique : le site affiche toujours les résultats 2026 (TA_* inchangées) ;
   - l'édition **2027 à `CREATION_NOUVEAU_TOURNOI`** (paramètres d'inscription de l'édition
     2027 préparée sur staging) + ses années d'âge → invisible du public, pilotable dans l'admin.
3. Idempotente : sans effet sur une base déjà à jour (vérifié sur la base de test).

Non repris (données de test) : candidatures, dossiers, référentiel d'équipes, format sportif,
jours, activités et créneaux.

## Ordre d'exécution (depuis `back/`)

```bash
# 1. Essai à blanc (lecture seule)
PROD_DATABASE_URL='mysql://…/rchcu11_tournoi?ssl=true' pnpm run db:prod:bascule --target=rchcu11_tournoi

# 2. Exécution : dump JSON des TA_* + ta_partenaires dans out/, puis migration, puis contrôles
PROD_DATABASE_URL='mysql://…/rchcu11_tournoi?ssl=true' pnpm run db:prod:bascule --target=rchcu11_tournoi --apply
```

```bash
# 3. Staging → base prod, avec une ligne de cache distincte de celle du back de prod
az containerapp secret set -n table-de-marque-back -g rg-table-de-marque --secrets mysql-db=rchcu11_tournoi
az containerapp update   -n table-de-marque-back -g rg-table-de-marque --set-env-vars CACHE_SNAPSHOT_KEY=staging
```

Retour arrière de l'étape 3 : `mysql-db=rchcu11_tournoi_test` puis nouvelle révision.
Les tables créées à l'étape 2 peuvent rester en place (le back de prod ne les lit pas).

## Attention une fois staging branché sur la prod

Toute écriture faite sur staging est une écriture en prod, et le site de prod actuel
(Firebase + Cloud Run) lit les mêmes tables `TA_*` : en particulier, **confirmer un planning
depuis staging écrase les résultats 2026** affichés en prod. Faire le dump TA_* depuis l'admin
(« Préparer la nouvelle saison ») avant toute confirmation de planning.

## Retour arrière d'une bascule de saison

Spec `planning-confirmation-garde-fou-changement-saison` (critère 4). L'assistant « Préparer la
nouvelle saison » (`/admin/nouvelle-saison`) stocke avant la purge un dump gzip en base
(`planning_bascule_dumps`, rattaché à la ligne `planning_bascules_saison`). Il contient les 5
tables `TA_*` et les tables vidées en plus par la purge (`planning_match_slots`, `match_live`,
`match_but`, `match_penalite`, `match_preparation`, `match_evenements`). L'assistant propose aussi de télécharger ce
même fichier.

La restauration vide ces tables puis les réinsère depuis le dump, en une seule transaction. Elle
relit ensuite les comptes et annule tout en cas d'écart. Elle vide aussi `ta_cache_snapshots`,
puis passe la bascule à `ABANDONNEE` si elle est donnée par `--bascule`. Elle est refusée, sauf
avec `--forcer`, quand un planning a été confirmé après le dump, puisqu'elle écraserait ces
matchs. Un `EQUIPE_REF_ID` qui ne pointe plus vers le référentiel est remis à NULL.

Logique commune : `scripts/lib/restauration-ta.ts`.

```bash
# Base de test (ADR-002 : --target obligatoire, base *_test uniquement)
pnpm run db:test:restaurer-dump-ta --target=rchcu11_tournoi_test --bascule=<id> --dry-run
pnpm run db:test:restaurer-dump-ta --target=rchcu11_tournoi_test --bascule=<id>
pnpm run db:test:restaurer-dump-ta --target=rchcu11_tournoi_test --fichier=chemin/dump.json

# Prod : essai à blanc par défaut ; --apply après validation de Lionel.
# Sauvegarde préalable de l'état courant dans out/, puis rapport sans secret dans out/.
PROD_DATABASE_URL='mysql://…/rchcu11_tournoi?ssl=true' pnpm run db:prod:restaurer-dump-ta --target=rchcu11_tournoi --bascule=<id>
PROD_DATABASE_URL='mysql://…/rchcu11_tournoi?ssl=true' pnpm run db:prod:restaurer-dump-ta --target=rchcu11_tournoi --bascule=<id> --apply
```

Un dump antérieur au journal des événements (`match_evenements`, ADR-009) reste restaurable : la table
n'est alors pas touchée. Les envois au webhook encore en attente dans le dump passent en `ECHEC`.

Après une restauration :
- le site public relit les `TA_*` restaurées dès l'expiration du cache mémoire du back
  (`CACHE_TTL_MS`). Redémarrer la révision pour un effet immédiat ;
- la confirmation du planning de la nouvelle édition est de nouveau refusée par le garde-fou
  (409 `SAISON_TA_MATCHS_HORS_SAISON`) : relancer l'assistant le moment venu.

Migration `20261224000000_match_evenements` en prod : **avant** le déploiement du back, par un runner gardé
de ce dossier à écrire (étape DevOps), après validation de Lionel. `bascule-prod.ts` ne convient pas tel quel.

Migration des tables de bascule en prod (`20261125000000_planning_bascule_saison`) : à passer par
un runner gardé de ce dossier, sur le modèle de `bascule-prod.ts`, après validation de Lionel.
`bascule-prod.ts` cible une autre migration et ne convient pas tel quel : le runner reste à écrire
(étape DevOps). Sur la base de test :
`pnpm run db:test:migration-bascule-saison --target=rchcu11_tournoi_test`.
