-- Migration: planning_phase_tours_par_jour
-- Created: 2026-11-23
-- Feature: Planning — une phase de poule répartie sur plusieurs jours sans dupliquer ses matchs
-- Spec   : docs/specs/planning-phase-sur-plusieurs-jours.md (architecture : .track.md P9)
--
-- Raw SQL, appliquée à la main (pas de `prisma migrate deploy` sur ce projet).
-- Additive et idempotente (IF NOT EXISTS, MariaDB 10.5+) — aucune donnée existante modifiée :
--   - format_phase_jours.nb_tours NULL = répartition automatique des tours entre les jours.
-- Les valeurs 2027 (Brassage : J1 = 4, J2 = 1) sont saisies par l'organisateur dans le constructeur.
--
-- À appliquer AVANT de déployer le back : le client Prisma régénéré lit cette colonne.
-- Prod : uniquement via le runner gardé back/scripts/prod-bascule/, après validation de Lionel.

ALTER TABLE `format_phase_jours`
  ADD COLUMN IF NOT EXISTS `nb_tours` INTEGER NULL AFTER `edition_jour_id`;
