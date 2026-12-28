import * as fs from 'fs';
import * as path from 'path';
import {
  assertAdditiveStatements,
  extractIdentifiers,
  splitSqlStatements,
} from '../../scripts/table-de-marque-test-db/lib';
import {
  CHALLENGE_SAISIES_MIGRATION,
  EXPECTED_CHALLENGE_SAISIES_COLUMNS,
} from '../../scripts/table-de-marque-test-db/apply-migration-challenge-saisies';

// docs/specs/challenge-saisie-j1-ateliers-gardiens.md — trace des saisies du challenge (Arch A1).
const SQL = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/migrations', CHALLENGE_SAISIES_MIGRATION, 'migration.sql'),
  'utf8',
);
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8');

describe('Migration challenge_saisies', () => {
  const statements = splitSqlStatements(SQL);

  it('une seule instruction, additive et idempotente, admise par le runner gardé', () => {
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^CREATE TABLE IF NOT EXISTS `challenge_saisies`/);
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
  });

  it('le runner refuse toujours une autre table', () => {
    expect(() => assertAdditiveStatements(['CREATE TABLE IF NOT EXISTS `challenge_autre` (id INT)'])).toThrow(
      /hors périmètre additif/,
    );
  });

  it('ne modifie rien d’existant (ta_joueurs compris) et ne pose aucune clé étrangère', () => {
    expect(statements[0]).not.toMatch(/\b(DROP|DELETE|UPDATE|TRUNCATE|ALTER|REFERENCES|FOREIGN)\b/i);
  });

  it('EXPECTED_CHALLENGE_SAISIES_COLUMNS : mêmes colonnes et même nullabilité que le SQL', () => {
    const ids = extractIdentifiers(SQL);
    expect(ids.tables).toEqual(['challenge_saisies']);
    expect(EXPECTED_CHALLENGE_SAISIES_COLUMNS.map((c) => c.name).sort()).toEqual(
      [...ids.columns.challenge_saisies].sort(),
    );
    for (const col of EXPECTED_CHALLENGE_SAISIES_COLUMNS) {
      const ligne = SQL.split('\n').find((l) => l.trim().startsWith(`\`${col.name}\``))!;
      expect([col.name, /\bNOT NULL\b/.test(ligne)]).toEqual([col.name, !col.nullable]);
    }
  });

  it('id auto-incrémenté et index de lecture de l’état courant', () => {
    expect(SQL).toMatch(/`id`\s+INTEGER\s+NOT NULL AUTO_INCREMENT/);
    expect(SQL).toContain('PRIMARY KEY (`id`)');
    expect(SQL).toContain('`idx_cs_joueur_atelier` (`edition_id`, `ta_joueur_id`, `atelier`, `id`)');
    expect(SQL).toContain('`idx_cs_equipe` (`edition_id`, `ta_equipe_id`)');
  });

  it('le modèle Prisma correspond : table, colonnes et index', () => {
    const modele = /model ChallengeSaisie \{([\s\S]*?)\n\}/.exec(SCHEMA)?.[1] ?? '';
    expect(modele).toContain('@@map("challenge_saisies")');
    expect(modele).toContain('map: "idx_cs_joueur_atelier"');
    expect(modele).toContain('map: "idx_cs_equipe"');
    for (const { name } of EXPECTED_CHALLENGE_SAISIES_COLUMNS) {
      if (name.includes('_')) expect(modele).toContain(`@map("${name}")`);
      else expect(modele).toMatch(new RegExp(`^\\s*${name}\\s`, 'm'));
    }
  });
});
