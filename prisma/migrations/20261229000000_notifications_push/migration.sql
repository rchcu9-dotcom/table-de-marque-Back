-- Migration: notifications_push
-- Created: 2026-12-27
-- Feature: Notifications push — appel d'une équipe au vestiaire ou au challenge J1 (lot 1)
-- Spec   : docs/specs/-backend-du-lot-1-contexte-le-lot-1-implique-la-cration-dune.md
-- Arch   : docs/specs/-rsum-des-objectifs-contexte-le-projet-vise-amliorer-lexprie.track.md (A3)
-- ADR    : docs/adr/ADR-010-notifications-push.md
--
-- Additive et idempotente : deux tables créées, aucune table existante modifiée. Sans FK.
-- Sans elles : la fonction est inactive et les appels d'équipes fonctionnent normalement.
--   - push_abonnements : une ligne par appareil (empreinte = sha256 de l'adresse push) ;
--   - push_envois : file d'envoi ET preuve d'unicité (uq_pe_unicite).
-- Prod : via le runner gardé back/scripts/prod-bascule/, avec la validation de Lionel.
-- Ne jamais copier ces deux tables d'un environnement vers un autre.

CREATE TABLE IF NOT EXISTS `push_abonnements` (
  `empreinte`    CHAR(64)     NOT NULL,
  `endpoint`     TEXT         NOT NULL,
  `p256dh`       VARCHAR(120) NOT NULL,
  `auth`         VARCHAR(40)  NOT NULL,
  `edition_id`   INTEGER      NOT NULL,
  `ta_equipe_id` INTEGER      NOT NULL,
  `langue`       CHAR(2)      NOT NULL,
  `cree_le`      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `maj_le`       DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`empreinte`),
  INDEX `idx_pa_equipe` (`edition_id`, `ta_equipe_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `push_envois` (
  `id`           INTEGER     NOT NULL AUTO_INCREMENT,
  `empreinte`    CHAR(64)    NOT NULL,
  `edition_id`   INTEGER     NOT NULL,
  `ta_equipe_id` INTEGER     NOT NULL,
  `type`         VARCHAR(20) NOT NULL,
  `activite`     INTEGER     NOT NULL,
  `appel_at`     DATETIME(3) NOT NULL,
  `statut`       VARCHAR(12) NOT NULL,
  `tentatives`   INTEGER     NOT NULL DEFAULT 0,
  `prochaine_at` DATETIME(3) NULL,
  `reserve_par`  CHAR(36)    NULL,
  `dernier_code` VARCHAR(20) NULL,
  `envoye_at`    DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_pe_unicite` (`empreinte`, `edition_id`, `ta_equipe_id`, `type`, `activite`),
  INDEX `idx_pe_file` (`statut`, `prochaine_at`),
  INDEX `idx_pe_reserve` (`reserve_par`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
