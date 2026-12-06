-- Migration: planning_match_groupes
-- Created: 2026-12-05
-- Feature: Tournoi 5v5 — page pilotée par la formule sportive
-- Spec   : docs/specs/tournoi-5v5-selon-formule-sportive.md (ADR-008)
--
-- Raw SQL, appliquée à la main (pas de `prisma migrate deploy` sur ce projet).
-- Additive et idempotente : rattachement de chaque match confirmé à son groupe
-- du format de compétition. TA_MATCHS n'est pas modifiée. Pas de clé étrangère
-- vers format_groupes / format_phases (un preset régénère le graphe).
--
-- Base de test : scripts/table-de-marque-test-db/apply-migration-match-groupes.ts.
-- Prod : uniquement via le runner gardé back/scripts/prod-bascule/, après validation de Lionel.
-- Les lectures du back tolèrent l'absence de la table (repli legacy).

CREATE TABLE IF NOT EXISTS `planning_match_groupes` (
  `id`          INTEGER     NOT NULL AUTO_INCREMENT,
  `edition_id`  INTEGER     NOT NULL,
  `num_match`   INTEGER     NOT NULL,
  `groupe_id`   INTEGER     NOT NULL,
  `phase_id`    INTEGER     NOT NULL,
  `code_poule`  VARCHAR(4)  NULL,
  `created_at`  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `planning_match_groupes_edition_id_num_match_key` (`edition_id`, `num_match`),
  KEY `planning_match_groupes_groupe_id_idx` (`groupe_id`),
  CONSTRAINT `planning_match_groupes_edition_id_fkey`
    FOREIGN KEY (`edition_id`) REFERENCES `insc_editions`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
