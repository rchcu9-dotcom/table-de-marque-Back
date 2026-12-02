-- Migration: planning_ordonnancement_patinoire
-- Created: 2026-11-23
-- Feature: Planning — ordonnancement réel sur la patinoire (enchaînement des groupes, surfaçage tous les N matchs, repos)
-- Spec   : docs/specs/planning-ordonnancement-patinoire-et-surfacage.md (architecture : .track.md O13)
--
-- Raw SQL, appliquée à la main (pas de `prisma migrate deploy` sur ce projet).
-- Additive et idempotente (IF NOT EXISTS, MariaDB 10.5+) — aucune donnée existante modifiée :
--   - surfacage_tous_les_n_matchs  NULL  = surfaçage après chaque match (comportement actuel) ;
--   - surfacage_avant_finale       0     = pas de surfaçage forcé avant la finale ;
--   - delai_cloture_classement_min NULL  = 0 min.
-- Les valeurs 2027 (4, 1, 43) sont saisies par l'organisateur dans les paramètres sportifs.
--
-- À appliquer AVANT de déployer le back : le client Prisma régénéré lit ces colonnes.
-- Prod : uniquement via le runner gardé back/scripts/prod-bascule/, après validation de Lionel.

ALTER TABLE `insc_editions`
  ADD COLUMN IF NOT EXISTS `surfacage_tous_les_n_matchs` INTEGER NULL AFTER `regles_tie_break`;

ALTER TABLE `insc_editions`
  ADD COLUMN IF NOT EXISTS `surfacage_avant_finale` BOOLEAN NOT NULL DEFAULT false AFTER `surfacage_tous_les_n_matchs`;

ALTER TABLE `insc_editions`
  ADD COLUMN IF NOT EXISTS `delai_cloture_classement_min` INTEGER NULL AFTER `surfacage_avant_finale`;
