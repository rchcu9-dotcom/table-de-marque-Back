-- Migration: planning_affectation_equipes_poules
-- Created: 2026-11-22
-- Feature: Planning — affectation des vraies équipes aux poules de la phase 1
-- Spec   : docs/specs/planning-affectation-equipes-aux-poules.md (architecture : .track.md A1, A13)
--
-- Raw SQL, appliquée à la main (pas de `prisma migrate deploy` sur ce projet).
-- Additive et idempotente (IF NOT EXISTS, MariaDB 10.5+) — aucune donnée existante modifiée.
--   1. format_places.equipe_ref_id (FK insc_equipes_referentiel, ON DELETE SET NULL)
--      et format_places.equipe_libelle — exclusives (contrôle applicatif, pas de CHECK).
--   2. insc_equipes_referentiel.groupe_regional (critère d'équilibrage du tirage).
--
-- À appliquer AVANT de déployer le back : le client Prisma régénéré lit ces colonnes.
-- Prod : uniquement via le runner gardé back/scripts/prod-bascule/, après validation de Lionel.

ALTER TABLE `format_places`
  ADD COLUMN IF NOT EXISTS `equipe_ref_id` INTEGER NULL AFTER `alias_label`;

ALTER TABLE `format_places`
  ADD COLUMN IF NOT EXISTS `equipe_libelle` VARCHAR(100) NULL AFTER `equipe_ref_id`;

CREATE INDEX IF NOT EXISTS `format_places_equipe_ref_id_idx`
  ON `format_places` (`equipe_ref_id`);

-- Syntaxe MariaDB (10.11 sur AlwaysData) : FOREIGN KEY IF NOT EXISTS, comme 20261018000000.
ALTER TABLE `format_places` ADD CONSTRAINT `format_places_equipe_ref_id_fkey` FOREIGN KEY IF NOT EXISTS (`equipe_ref_id`) REFERENCES `insc_equipes_referentiel`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `insc_equipes_referentiel`
  ADD COLUMN IF NOT EXISTS `groupe_regional` VARCHAR(40) NULL AFTER `logo_url`;
