-- Migration: table_de_marque_saisie_penalites
-- Created: 2026-11-22
-- Feature: Table de marque — saisie chrono arrêté, pénalités à durée libre, correction d'événement
-- Spec   : docs/specs/tdm-saisie-ergonomique-et-controles.md (architecture : .track.md, A2)
--
-- Additive et idempotente (MariaDB : ADD COLUMN IF NOT EXISTS) :
--   1. match_penalites.duree_secondes : durée exacte (0,5 à 20 min par pas de 30 s).
--      duree_minutes est CONSERVÉE (NOT NULL, écrite arrondie au supérieur) ; les lignes
--      antérieures (duree_secondes NULL) sont lues à duree_minutes × 60 par l'application.
--      Aucun UPDATE de reprise ; le retrait de duree_minutes fera l'objet d'une migration
--      de nettoyage distincte, validée par Lionel.
--   2. match_types_penalite_edition : durée par défaut d'un type de pénalité pour une
--      édition (réglée dans les paramètres sportifs). Ligne absente : défaut du type
--      (match_types_penalite.duree_minutes_defaut × 60). Aucune ligne amorcée.

ALTER TABLE `match_penalites` ADD COLUMN IF NOT EXISTS `duree_secondes` INTEGER NULL;

CREATE TABLE IF NOT EXISTS `match_types_penalite_edition` (
  `edition_id`          INTEGER     NOT NULL,
  `type_penalite_code`  VARCHAR(30) NOT NULL,
  `duree_secondes`      INTEGER     NOT NULL,
  `updated_at`          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`edition_id`, `type_penalite_code`),
  CONSTRAINT `fk_mtpe_edition` FOREIGN KEY (`edition_id`) REFERENCES `insc_editions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_mtpe_type` FOREIGN KEY (`type_penalite_code`) REFERENCES `match_types_penalite`(`code`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
