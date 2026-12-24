-- Migration: match_evenements
-- Created: 2026-12-24
-- Feature: Table de marque — journal d'événements de match horodatés et webhook sortant
-- Spec   : docs/specs/-item-de-backlog-titre-ajouter-un-flux-dvnements-horodats-et.md (architecture : .track.md, A4)
-- ADR    : docs/adr/ADR-009-journal-evenements-match-et-webhook.md
--
-- Additive et idempotente : une seule table créée, aucune table existante modifiée.
-- À appliquer AVANT le déploiement du back : sans elle, toute action de la table de marque échoue.
--   - Journal en ajout seul ; seules les colonnes envoi_* et envoye_at sont mises à jour.
--   - Pas de FK vers match_live (comme match_live_audit).
--   - type en VARCHAR : un nouveau type ne demande pas de MODIFY.
--   - id est le curseur de l'API : purge par DELETE, jamais par TRUNCATE.

CREATE TABLE IF NOT EXISTS `match_evenements` (
  `id`                  INTEGER     NOT NULL AUTO_INCREMENT,
  `num_match`           INTEGER     NOT NULL,
  `type`                VARCHAR(30) NOT NULL,
  `survenu_at`          DATETIME(3) NOT NULL,
  `precision_heure`     VARCHAR(10) NOT NULL,
  `enregistre_at`       DATETIME(3) NOT NULL,
  `temps_jeu_secondes`  INTEGER     NULL,
  `score1`              INTEGER     NOT NULL,
  `score2`              INTEGER     NOT NULL,
  `action_json`         TEXT        NULL,
  `envoi_statut`        VARCHAR(12) NULL,
  `envoi_tentatives`    INTEGER     NOT NULL DEFAULT 0,
  `envoi_prochaine_at`  DATETIME(3) NULL,
  `envoye_at`           DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_me_match` (`num_match`, `id`),
  INDEX `idx_me_envoi` (`envoi_statut`, `envoi_prochaine_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
