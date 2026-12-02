-- Migration: table_de_marque_match_preparation
-- Created: 2026-11-21
-- Feature: Table de marque — appel des équipes au vestiaire et liste de préparation
-- Spec   : docs/specs/tdm-appel-equipes-et-preparation.md (architecture : .track.md, A2)
--
-- Additive et idempotente : une seule table créée, aucune table existante modifiée.
-- Pas de FK :
--   - vers match_live : un match se prépare avant son ouverture, donc avant que sa
--     ligne match_live n'existe (créée par « annoncer ») ;
--   - vers TA_MATCHS : table héritée, rechargée par un processus externe ;
--   - vers utilisateur (updated_by) : simple traçabilité, contrôlée côté application.
-- Une ligne absente vaut « rien de fait » : aucune ligne n'est amorcée.

CREATE TABLE IF NOT EXISTS `match_preparation` (
  `num_match`           INTEGER     NOT NULL,
  `equipe1_appelee_at`  DATETIME(3) NULL,
  `equipe2_appelee_at`  DATETIME(3) NULL,
  `feuilles_verifiees`  TINYINT(1)  NOT NULL DEFAULT 0,
  `arbitres_presents`   TINYINT(1)  NOT NULL DEFAULT 0,
  `updated_by`          INTEGER     NULL,
  `created_at`          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at`          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`num_match`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
