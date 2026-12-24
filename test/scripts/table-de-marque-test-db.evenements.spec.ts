import * as fs from 'fs';
import * as path from 'path';
import {
  assertAdditiveStatements,
  extractIdentifiers,
  splitSqlStatements,
} from '../../scripts/table-de-marque-test-db/lib';
import {
  EVENEMENTS_MIGRATION,
  EXPECTED_EVENEMENTS_COLUMNS,
} from '../../scripts/table-de-marque-test-db/apply-migration-evenements';

const SQL = fs.readFileSync(
  path.resolve(
    __dirname,
    '../../prisma/migrations',
    EVENEMENTS_MIGRATION,
    'migration.sql',
  ),
  'utf8',
);
const SCHEMA = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/schema.prisma'),
  'utf8',
);

describe('Migration match_evenements (ADR-009)', () => {
  const statements = splitSqlStatements(SQL);

  it('une seule instruction, additive et idempotente', () => {
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(
      /^CREATE TABLE IF NOT EXISTS `match_evenements`/,
    );
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
  });

  it('ne modifie rien d’existant et ne pose aucune clé étrangère', () => {
    expect(statements[0]).not.toMatch(
      /\b(DROP|DELETE|UPDATE|TRUNCATE|ALTER|REFERENCES|FOREIGN)\b/i,
    );
  });

  it('EXPECTED_EVENEMENTS_COLUMNS : mêmes colonnes et même nullabilité que le SQL', () => {
    const ids = extractIdentifiers(SQL);
    expect(ids.tables).toEqual(['match_evenements']);
    expect(EXPECTED_EVENEMENTS_COLUMNS.map((c) => c.name).sort()).toEqual(
      [...ids.columns.match_evenements].sort(),
    );
    for (const col of EXPECTED_EVENEMENTS_COLUMNS) {
      const ligne = SQL.split('\n').find((l) =>
        l.trim().startsWith(`\`${col.name}\``),
      )!;
      expect([col.name, /\bNOT NULL\b/.test(ligne)]).toEqual([
        col.name,
        !col.nullable,
      ]);
    }
  });

  it('id auto-incrémenté (curseur) et index de lecture et d’envoi', () => {
    expect(SQL).toMatch(/`id`\s+INTEGER\s+NOT NULL AUTO_INCREMENT/);
    expect(SQL).toContain('PRIMARY KEY (`id`)');
    expect(SQL).toContain('`idx_me_match` (`num_match`, `id`)');
    expect(SQL).toContain(
      '`idx_me_envoi` (`envoi_statut`, `envoi_prochaine_at`)',
    );
  });

  it('le modèle Prisma correspond : table, colonnes et index', () => {
    const modele =
      /model MatchEvenement \{([\s\S]*?)\n\}/.exec(SCHEMA)?.[1] ?? '';
    expect(modele).toContain('@@map("match_evenements")');
    expect(modele).toContain('map: "idx_me_match"');
    expect(modele).toContain('map: "idx_me_envoi"');
    for (const { name } of EXPECTED_EVENEMENTS_COLUMNS) {
      if (name.includes('_')) expect(modele).toContain(`@map("${name}")`);
      else expect(modele).toMatch(new RegExp(`^\\s*${name}\\s`, 'm'));
    }
  });

  it.each([
    'CREATE TABLE IF NOT EXISTS `match_evenements_bis` (`id` INT)',
    'DROP TABLE `match_evenements`',
    'TRUNCATE TABLE `match_evenements`',
    'DELETE FROM `match_evenements`',
    'ALTER TABLE `match_evenements` DROP COLUMN `type`',
  ])('la liste blanche refuse %p', (statement) => {
    expect(() => assertAdditiveStatements([statement])).toThrow(
      /hors périmètre additif/,
    );
  });
});
