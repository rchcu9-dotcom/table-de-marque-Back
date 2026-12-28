-- Migration: challenge_finales
-- Created: 2026-12-24
-- Feature: Challenge — J2 finales vitesse joueurs (lot « Saisie du challenge », feature 3)
-- Spec   : docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md (architecture : .track.md, A1)
--
-- Additive et idempotente : deux tables créées, aucune table existante modifiée, sans FK
-- (ta_joueurs est purgé à la bascule de saison).
--   - challenge_finales_tirage   : qualifiés et quart attribué, figés à la 1re course validée ;
--   - challenge_finales_arrivees : place ou abandon par coureur et par course validée.
-- La colonne discipline permet à la feature 4 (gardiens J2) de réutiliser les mêmes tables.
-- Sans elles : la saisie des finales répond 503, la lecture publique se replie sur QF/DF/F/V.
-- Prod : via le runner gardé back/scripts/prod-bascule/, avec la validation de Lionel
-- (avec 20261224120000_challenge_saisies et 20261226000000_challenge_saisie_joueurs).

CREATE TABLE IF NOT EXISTS `challenge_finales_tirage` (
  `edition_id`      INTEGER     NOT NULL,
  `discipline`      VARCHAR(24) NOT NULL,
  `ta_joueur_id`    INTEGER     NOT NULL,
  `ta_equipe_id`    INTEGER     NOT NULL,
  `rang_j1`         INTEGER     NOT NULL,
  `temps_j1_ms`     INTEGER     NOT NULL,
  `course_initiale` INTEGER     NOT NULL,
  `fige_par`        INTEGER     NOT NULL,
  `fige_le`         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`edition_id`, `discipline`, `ta_joueur_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `challenge_finales_arrivees` (
  `edition_id`   INTEGER     NOT NULL,
  `discipline`   VARCHAR(24) NOT NULL,
  `tour`         VARCHAR(4)  NOT NULL,
  `numero`       INTEGER     NOT NULL,
  `ta_joueur_id` INTEGER     NOT NULL,
  `couloir`      INTEGER     NOT NULL,
  `place`        INTEGER     NULL,
  `abandon`      TINYINT(1)  NOT NULL DEFAULT 0,
  `validee_par`  INTEGER     NOT NULL,
  `validee_le`   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`edition_id`, `discipline`, `tour`, `numero`, `ta_joueur_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
