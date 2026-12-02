-- Migration: table_de_marque_validation_resultat
-- Created: 2026-11-22
-- Feature: Table de marque — validation du résultat (arbitre, tirs au but), impact, réouverture contrôlée
-- Spec   : docs/specs/tdm-validation-resultat-et-impact.md (architecture : .track.md A2, ADR-007)
--
-- Idempotente et sans reprise de données :
--   1. ENUM match_live.etat élargi : VALIDE ajouté EN DERNIÈRE POSITION, NOT NULL et défaut
--      inchangés (aucune ligne existante réécrite). Seul MODIFY admis par la liste blanche (ADR-007).
--   2. Validation courante sur match_live (effacée à la réouverture).
--   3. Journal d'audit des validations et réouvertures, jamais purgé (pas de FK vers match_live).
-- Les matchs déjà TERMINE restent TERMINE : ils sont à valider depuis l'écran.

ALTER TABLE `match_live` MODIFY COLUMN `etat` ENUM('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE','VALIDE') NOT NULL DEFAULT 'PLANIFIE';

ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `valide_par_initiales` VARCHAR(4) NULL;

ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `valide_at` DATETIME(3) NULL;

ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `vainqueur_tab_equipe_id` INTEGER NULL;

CREATE TABLE IF NOT EXISTS `match_live_audit` (
  `id`                      INTEGER      NOT NULL AUTO_INCREMENT,
  `num_match`               INTEGER      NOT NULL,
  `action`                  ENUM('VALIDER','ROUVRIR') NOT NULL,
  `utilisateur_id`          INTEGER      NULL,
  `initiales`               VARCHAR(4)   NULL,
  `motif`                   VARCHAR(500) NULL,
  `score1`                  INTEGER      NOT NULL,
  `score2`                  INTEGER      NOT NULL,
  `vainqueur_tab_equipe_id` INTEGER      NULL,
  `created_at`              DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_mla_num_match` (`num_match`, `created_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
