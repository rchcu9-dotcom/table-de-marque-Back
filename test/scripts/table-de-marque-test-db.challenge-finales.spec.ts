import * as fs from 'fs';
import * as path from 'path';
import { assertAdditiveStatements, extractIdentifiers, splitSqlStatements } from '../../scripts/table-de-marque-test-db/lib';
import {
  CHALLENGE_FINALES_MIGRATION,
  EXPECTED_CHALLENGE_FINALES,
} from '../../scripts/table-de-marque-test-db/apply-migration-challenge-finales';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — tirage et arrivées (Arch A1).
const SQL = fs.readFileSync(path.resolve(__dirname, '../../prisma/migrations', CHALLENGE_FINALES_MIGRATION, 'migration.sql'), 'utf8');
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8');
const statements = splitSqlStatements(SQL);
const MODELES = { challenge_finales_tirage: 'ChallengeFinaleTirage', challenge_finales_arrivees: 'ChallengeFinaleArrivee' };

describe('Migration challenge_finales', () => {
  it('2 CREATE TABLE idempotents, admis par le runner gardé, sans suppression ni clé étrangère', () => {
    expect(statements).toHaveLength(2);
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
    for (const s of statements) {
      expect(s).toMatch(/^CREATE TABLE IF NOT EXISTS `challenge_finales_(tirage|arrivees)`/);
      expect(s).not.toMatch(/\b(DROP|DELETE|UPDATE|TRUNCATE|ALTER|REFERENCES|FOREIGN)\b/i);
    }
  });

  it('le runner refuse un nom voisin ou une suppression', () => {
    for (const sql of ['CREATE TABLE IF NOT EXISTS `challenge_finales_autre` (id INT)', 'DROP TABLE `challenge_finales_tirage`']) {
      expect(() => assertAdditiveStatements([sql])).toThrow();
    }
  });

  it.each(Object.entries(MODELES))('%s : colonnes, nullabilité et clé alignées avec le script et Prisma', (table, modele) => {
    const attendu = EXPECTED_CHALLENGE_FINALES[table];
    const sql = statements.find((s) => s.includes(`\`${table}\``))!;
    expect(attendu.columns.map((c) => c.name).sort()).toEqual([...extractIdentifiers(SQL).columns[table]].sort());
    const corps = new RegExp(`model ${modele} \\{([\\s\\S]*?)\\n\\}`).exec(SCHEMA)?.[1] ?? '';
    expect(corps).toContain(`@@map("${table}")`);
    for (const col of attendu.columns) {
      const def = new RegExp(`\`${col.name}\`\\s+[A-Z][^,]*`).exec(sql)![0];
      expect([col.name, /NOT NULL/.test(def)]).toEqual([col.name, !col.nullable]);
      expect(corps).toMatch(new RegExp(`@map\\("${col.name}"\\)|^\\s+${col.name}\\s`, 'm'));
    }
    expect(sql).toContain(`PRIMARY KEY (${attendu.primaryKey.map((c) => `\`${c}\``).join(', ')})`);
  });
});
