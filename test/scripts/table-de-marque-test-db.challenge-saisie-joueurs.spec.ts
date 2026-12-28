import * as fs from 'fs';
import * as path from 'path';
import {
  assertAdditiveStatements,
  extractIdentifiers,
  splitSqlStatements,
} from '../../scripts/table-de-marque-test-db/lib';
import {
  CHALLENGE_SAISIE_JOUEURS_MIGRATION,
  EXPECTED_CHALLENGE_PASSAGES_COLUMNS,
  EXPECTED_EDITION_COLUMNS,
} from '../../scripts/table-de-marque-test-db/apply-migration-challenge-saisie-joueurs';

// docs/specs/challenge-saisie-j1-ateliers-joueurs.md — pénalités de l'édition et passages (Arch A1).
const SQL = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/migrations', CHALLENGE_SAISIE_JOUEURS_MIGRATION, 'migration.sql'),
  'utf8',
);
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8');

describe('Migration challenge_saisie_joueurs', () => {
  const statements = splitSqlStatements(SQL);

  it('3 instructions additives et idempotentes, admises par le runner gardé', () => {
    expect(statements).toHaveLength(3);
    expect(statements[0]).toBe('ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `challenge_penalite_porte_s` INTEGER NULL');
    expect(statements[1]).toBe('ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `challenge_penalite_but_s` INTEGER NULL');
    expect(statements[2]).toMatch(/^CREATE TABLE IF NOT EXISTS `challenge_passages`/);
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
  });

  it('le runner refuse toujours un ALTER non prévu (autre colonne, NOT NULL, autre table, DROP)', () => {
    for (const sql of [
      'ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `autre` INTEGER NULL',
      'ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `challenge_penalite_porte_s` INTEGER NOT NULL',
      'ALTER TABLE `ta_joueurs` ADD COLUMN IF NOT EXISTS `challenge_penalite_porte_s` INTEGER NULL',
      'ALTER TABLE `insc_editions` DROP COLUMN `challenge_penalite_porte_s`',
      'CREATE TABLE IF NOT EXISTS `challenge_autre` (id INT)',
    ]) {
      expect(() => assertAdditiveStatements([sql])).toThrow();
    }
  });

  it('aucune suppression, mise à jour ni clé étrangère', () => {
    for (const s of statements) {
      expect(s).not.toMatch(/\b(DROP|DELETE|UPDATE\s+`|TRUNCATE|REFERENCES|FOREIGN)\b/i);
    }
  });

  it('identifiants : colonnes attendues des 2 tables, nullabilité alignée', () => {
    const ids = extractIdentifiers(SQL);
    expect(ids.tables).toEqual(['challenge_passages']);
    expect([...ids.columns.insc_editions].sort()).toEqual([...EXPECTED_EDITION_COLUMNS].sort());
    expect(EXPECTED_CHALLENGE_PASSAGES_COLUMNS.map((c) => c.name).sort()).toEqual([...ids.columns.challenge_passages].sort());
    for (const col of EXPECTED_CHALLENGE_PASSAGES_COLUMNS) {
      const ligne = SQL.split('\n').find((l) => l.trim().startsWith(`\`${col.name}\``))!;
      expect([col.name, /\bNOT NULL\b/.test(ligne)]).toEqual([col.name, !col.nullable]);
    }
  });

  it('clé primaire composite (édition, équipe)', () => {
    expect(SQL).toContain('PRIMARY KEY (`edition_id`, `ta_equipe_id`)');
  });

  it('modèle Prisma : ChallengePassage aligné ; pénalités volontairement absentes d’InscEdition', () => {
    const modele = /model ChallengePassage \{([\s\S]*?)\n\}/.exec(SCHEMA)?.[1] ?? '';
    expect(modele).toContain('@@map("challenge_passages")');
    expect(modele).toContain('@@id([editionId, taEquipeId])');
    for (const { name } of EXPECTED_CHALLENGE_PASSAGES_COLUMNS) expect(modele).toContain(`@map("${name}")`);
    const edition = /model InscEdition \{([\s\S]*?)\n\}/.exec(SCHEMA)?.[1] ?? '';
    for (const c of EXPECTED_EDITION_COLUMNS) expect(edition).not.toContain(`@map("${c}")`);
  });
});
