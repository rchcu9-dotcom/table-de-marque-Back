import * as fs from 'fs';
import * as path from 'path';
import {
  ANNEE_EDITION_CIBLE,
  assertInstructionsAdmises,
  MSG_PAIEMENT_NOTE_MIGRATION,
  TEXTE_NOTE_2027,
} from '../../scripts/table-de-marque-test-db/apply-migration-msg-paiement-attendu-note';
import { extractIdentifiers, splitSqlStatements } from '../../scripts/table-de-marque-test-db/lib';
import { MIGRATIONS_DIR } from '../../scripts/table-de-marque-test-db/verify-schema';

const brut = () =>
  fs.readFileSync(
    path.join(MIGRATIONS_DIR, MSG_PAIEMENT_NOTE_MIGRATION, 'migration.sql'),
    'utf8',
  );
const sql = () => splitSqlStatements(brut());

describe('apply-migration-msg-paiement-attendu-note (spec ajouter-dans-mails-paiement-attendu-note…, P1/P7)', () => {
  it('la migration versionnée : un seul ADD COLUMN IF NOT EXISTS TEXT NULL sur insc_editions, dans la liste blanche', () => {
    const statements = sql();
    expect(statements).toHaveLength(1);
    expect(() => assertInstructionsAdmises(statements)).not.toThrow();
    expect(statements[0]).toMatch(
      /^ALTER TABLE `insc_editions`\s+ADD COLUMN IF NOT EXISTS `msg_paiement_attendu_note` TEXT NULL AFTER `msg_cheque_info_2`$/,
    );
  });

  it('la migration n’écrit aucune donnée (texte 2027 posé par le script, pas par la migration)', () => {
    expect(sql().join('\n')).not.toMatch(/\b(UPDATE|INSERT|DELETE|DROP)\b/i);
  });

  it('verify-schema (inventaire des migrations) reconnaît la colonne créée', () => {
    expect(extractIdentifiers(brut()).columns).toEqual({
      insc_editions: ['msg_paiement_attendu_note'],
    });
  });

  it.each([
    'ALTER TABLE `insc_editions` DROP COLUMN `msg_paiement_attendu_note`',
    'ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `msg_autre` TEXT NULL AFTER `msg_cheque_info_2`',
    'ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `msg_paiement_attendu_note` TEXT NOT NULL AFTER `msg_cheque_info_2`',
    'ALTER TABLE `ta_edition` ADD COLUMN IF NOT EXISTS `msg_paiement_attendu_note` TEXT NULL AFTER `msg_cheque_info_2`',
    "UPDATE `insc_editions` SET `msg_paiement_attendu_note` = 'x'",
  ])('refuse hors liste blanche : %s', (instruction) => {
    expect(() => assertInstructionsAdmises([instruction])).toThrow('hors liste blanche');
  });

  it('refuse une migration vide', () => {
    expect(() => assertInstructionsAdmises([])).toThrow('vide');
  });

  describe('texte initial 2027 (spec §2)', () => {
    it('cible l’édition 2027', () => {
      expect(ANNEE_EDITION_CIBLE).toBe(2027);
    });

    it('deux paragraphes séparés par une ligne vide', () => {
      const paragraphes = TEXTE_NOTE_2027.split('\n\n');
      expect(paragraphes).toHaveLength(2);
      expect(paragraphes[0]).toMatch(/^NOTE : merci de confirmer rapidement/);
      expect(paragraphes[0]).toContain("liste d'attente");
      expect(paragraphes[1]).toMatch(/^NOTE 2 : tout versement des frais d'inscription est définitif/);
      expect(paragraphes[1]).toContain('aucun remboursement');
    });

    it('utilise le jeton {{nbEquipes}} au lieu de « 12 » codé en dur', () => {
      expect(TEXTE_NOTE_2027).toContain('un tableau à {{nbEquipes}} équipes');
      expect(TEXTE_NOTE_2027).not.toMatch(/\b12\b/);
    });

    it('corrige les coquilles de l’idée brute (pas de « CARXDE », pas de majuscules continues)', () => {
      expect(TEXTE_NOTE_2027).not.toContain('CARXDE');
      expect(TEXTE_NOTE_2027).not.toContain('MERCI DE CONFIRMER');
    });
  });
});
