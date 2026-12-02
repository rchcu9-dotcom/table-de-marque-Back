-- Migration: planning_bascule_saison
-- Created: 2026-11-22
-- Feature: Planning — garde-fou de confirmation et bascule de saison (TA_MATCHS / ta_equipes)
-- Spec   : docs/specs/planning-confirmation-garde-fou-changement-saison.md (architecture : .track.md B5, B6, B12, B15)
--
-- Raw SQL, appliquée à la main (pas de `prisma migrate deploy` sur ce projet).
-- Additive et idempotente (IF NOT EXISTS, MariaDB 10.5+) — aucune table existante modifiée.
--   1. planning_bascule_dumps   : dump JSON gzip des TA_* (+ match_*) conservé côté serveur (B6).
--   2. planning_bascules_saison : journal / état de chaque bascule de saison (B5, B12).
--
-- Base de test : scripts/table-de-marque-test-db/apply-migration-bascule-saison.ts (ADR-002).
-- Prod : uniquement via le runner gardé back/scripts/prod-bascule/, après validation de Lionel.

CREATE TABLE IF NOT EXISTS `planning_bascule_dumps` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `contenu` MEDIUMBLOB NOT NULL,
  `sha256` CHAR(64) NOT NULL,
  `taille` INTEGER NOT NULL,
  `compteurs` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `planning_bascules_saison` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `edition_id` INTEGER NOT NULL,
  `edition_sortante_id` INTEGER NULL,
  `statut` ENUM('DUMP_OK', 'PURGEE', 'EQUIPES_SYNCHRONISEES', 'TERMINEE', 'ABANDONNEE') NOT NULL DEFAULT 'DUMP_OK',
  `utilisateur_id` INTEGER NULL,
  `auteur_email` VARCHAR(255) NULL,
  `dump_id` INTEGER NULL,
  `dump_nom_fichier` VARCHAR(150) NULL,
  `dump_taille_octets` INTEGER NULL,
  `dump_sha256` CHAR(64) NULL,
  `volumes_purges` JSON NULL,
  `volumes_equipes` JSON NULL,
  `nb_slots_resolus` INTEGER NULL,
  `nb_matchs_crees` INTEGER NULL,
  `confirmation_id` INTEGER NULL,
  `dump_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `purge_at` DATETIME(3) NULL,
  `synchro_at` DATETIME(3) NULL,
  `terminee_at` DATETIME(3) NULL,
  `abandonnee_at` DATETIME(3) NULL,
  UNIQUE INDEX `planning_bascules_saison_dump_id_key` (`dump_id`),
  INDEX `planning_bascules_saison_edition_id_statut_idx` (`edition_id`, `statut`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Syntaxe MariaDB : FOREIGN KEY IF NOT EXISTS (comme 20261124000000).
ALTER TABLE `planning_bascules_saison` ADD CONSTRAINT `planning_bascules_saison_edition_id_fkey` FOREIGN KEY IF NOT EXISTS (`edition_id`) REFERENCES `insc_editions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `planning_bascules_saison` ADD CONSTRAINT `planning_bascules_saison_dump_id_fkey` FOREIGN KEY IF NOT EXISTS (`dump_id`) REFERENCES `planning_bascule_dumps`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
