-- Migration: challenge_saisie_joueurs
-- Created: 2026-12-24
-- Feature: Challenge — saisie J1 des ateliers joueurs (lot « Saisie du challenge », feature 1)
-- Spec   : docs/specs/challenge-saisie-j1-ateliers-joueurs.md (architecture : .track.md, A1)
--
-- Additive et idempotente :
--   - deux colonnes NULLABLES sur insc_editions (NULL = 5 s, défaut de la spec) ;
--   - une table challenge_passages (état de passage d'une équipe), sans FK.
-- Sans elle : la saisie challenge répond 503 CHALLENGE_SAISIE_INDISPONIBLE, les pages publiques
-- appliquent 5 s par porte.
-- Prod : via le runner gardé back/scripts/prod-bascule/, avec la validation de Lionel
-- (avec 20261224120000_challenge_saisies).

ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `challenge_penalite_porte_s` INTEGER NULL;

ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `challenge_penalite_but_s` INTEGER NULL;

CREATE TABLE IF NOT EXISTS `challenge_passages` (
  `edition_id`   INTEGER     NOT NULL,
  `ta_equipe_id` INTEGER     NOT NULL,
  `appelee_at`   DATETIME(3) NULL,
  `terminee_at`  DATETIME(3) NULL,
  `updated_by`   INTEGER     NULL,
  `updated_at`   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`edition_id`, `ta_equipe_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
