import * as fs from 'fs';
import * as path from 'path';
import {
  assertAdditiveStatements,
  extractIdentifiers,
  splitSqlStatements,
} from '../../scripts/table-de-marque-test-db/lib';
import {
  EXPECTED_PREPARATION_COLUMNS,
  PREPARATION_MIGRATION,
} from '../../scripts/table-de-marque-test-db/apply-migration-preparation';

const SQL = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/migrations', PREPARATION_MIGRATION, 'migration.sql'),
  'utf8',
);
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8');

describe('Migration match_preparation (feature tdm-appel-equipes-et-preparation)', () => {
  const statements = splitSqlStatements(SQL);

  it('une seule instruction, additive et idempotente', () => {
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^CREATE TABLE IF NOT EXISTS `match_preparation`/);
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
  });

  it('ne modifie ni ne supprime rien, et ne pose aucune clé étrangère', () => {
    expect(SQL).not.toMatch(/\b(DROP|DELETE|UPDATE\s+`|TRUNCATE|ALTER)\b/i);
    expect(SQL).not.toMatch(/FOREIGN\s+KEY|REFERENCES/i);
  });

  it('EXPECTED_PREPARATION_COLUMNS reflète exactement les colonnes de la migration', () => {
    const ids = extractIdentifiers(SQL);
    expect(ids.tables).toEqual(['match_preparation']);
    expect(EXPECTED_PREPARATION_COLUMNS.map((c) => c.name).sort()).toEqual(
      [...ids.columns.match_preparation].sort(),
    );
  });

  it('nullabilité conforme au SQL', () => {
    for (const col of EXPECTED_PREPARATION_COLUMNS) {
      const ligne = SQL.split('\n').find((l) => l.trim().startsWith(`\`${col.name}\``))!;
      expect(/\bNOT NULL\b/.test(ligne)).toBe(!col.nullable);
    }
  });

  it('clé primaire num_match', () => {
    expect(SQL).toMatch(/PRIMARY KEY \(`num_match`\)/);
  });

  it('le modèle Prisma pointe sur la même table et les mêmes colonnes', () => {
    const modele = /model MatchPreparation \{([\s\S]*?)\n\}/.exec(SCHEMA)?.[1] ?? '';
    expect(modele).toContain('@@map("match_preparation")');
    for (const col of EXPECTED_PREPARATION_COLUMNS) {
      if (col.name === 'num_match') {
        expect(modele).toMatch(/numMatch\s+Int\s+@id @map\("num_match"\)/);
      } else {
        expect(modele).toContain(`@map("${col.name}")`);
      }
    }
  });
});

describe('Liste blanche additive après ajout de match_preparation', () => {
  it.each([
    'CREATE TABLE IF NOT EXISTS `match_preparation_bis` (`id` INT)',
    'CREATE TABLE IF NOT EXISTS `preparation` (`id` INT)',
    'DROP TABLE `match_preparation`',
    'ALTER TABLE `match_preparation` DROP COLUMN `updated_by`',
    'DELETE FROM `match_preparation`',
  ])('refuse %p', (statement) => {
    expect(() => assertAdditiveStatements([statement])).toThrow(/hors périmètre additif/);
  });
});
