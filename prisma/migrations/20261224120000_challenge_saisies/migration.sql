-- Migration: challenge_saisies
-- Created: 2026-12-24
-- Feature: Challenge — saisie J1 des ateliers gardiens (lot « Saisie du challenge », socle)
-- Spec   : docs/specs/challenge-saisie-j1-ateliers-gardiens.md (architecture : .track.md, A1)
--
-- Additive et idempotente : une seule table créée, aucune table existante modifiée.
--   - Trace en ajout seul (jamais d'UPDATE) ; le résultat retenu reste dans ta_joueurs.
--   - Pas de FK vers ta_joueurs (purgé à la bascule de saison).
--   - atelier / nature en VARCHAR : un nouvel atelier ne demande pas de MODIFY.
-- Sans cette table, le back démarre et la saisie challenge répond 503 CHALLENGE_SAISIE_INDISPONIBLE.
-- Prod : à appliquer via le runner gardé back/scripts/prod-bascule/, avec la validation de Lionel.

CREATE TABLE IF NOT EXISTS `challenge_saisies` (
  `id`            INTEGER     NOT NULL AUTO_INCREMENT,
  `edition_id`    INTEGER     NOT NULL,
  `ta_joueur_id`  INTEGER     NOT NULL,
  `ta_equipe_id`  INTEGER     NOT NULL,
  `atelier`       VARCHAR(32) NOT NULL,
  `nature`        VARCHAR(16) NOT NULL,
  `temps_ms`      INTEGER     NULL,
  `details_json`  TEXT        NULL,
  `annule_id`     INTEGER     NULL,
  `saisi_par`     INTEGER     NOT NULL,
  `saisi_le`      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_cs_joueur_atelier` (`edition_id`, `ta_joueur_id`, `atelier`, `id`),
  INDEX `idx_cs_equipe` (`edition_id`, `ta_equipe_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
