-- Migration: edition_msg_paiement_attendu_note
-- Created: 2026-12-13
-- Feature: ajout du champ Edition.msgPaiementAttenduNote (note « merci de confirmer
-- rapidement / aucun remboursement »), affiché sous msgChequeInfo2 pour les statuts
-- RESERVEE / PAIEMENT_ATTENDU et repris dans le mail de l'organisateur
-- (cf. docs/specs/ajouter-dans-mails-paiement-attendu-note-merci-de-confirmer-.md).
--
-- Raw SQL, appliquée à la main (pas de `prisma migrate deploy` sur ce projet).
-- Additive et idempotente (IF NOT EXISTS, MariaDB) — aucune donnée existante modifiée.
-- Le texte initial de l'édition 2027 n'est PAS posé ici : voir le script de test.
--
-- Base de test : scripts/table-de-marque-test-db/apply-migration-msg-paiement-attendu-note.ts.
-- Prod : uniquement via le runner gardé back/scripts/prod-bascule/, après validation de Lionel,
-- et AVANT le déploiement du back (Prisma lit toutes les colonnes de insc_editions).

ALTER TABLE `insc_editions`
  ADD COLUMN IF NOT EXISTS `msg_paiement_attendu_note` TEXT NULL AFTER `msg_cheque_info_2`;
