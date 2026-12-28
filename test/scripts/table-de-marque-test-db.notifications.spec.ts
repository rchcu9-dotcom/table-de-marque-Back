import * as fs from 'fs';
import * as path from 'path';
import {
  assertAdditiveStatements,
  extractIdentifiers,
  splitSqlStatements,
} from '../../scripts/table-de-marque-test-db/lib';
import {
  EXPECTED_NOTIFICATIONS,
  NOTIFICATIONS_MIGRATION,
} from '../../scripts/table-de-marque-test-db/apply-migration-notifications';

// ADR-010, Arch A3 : tables push_abonnements et push_envois.
const SQL = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/migrations', NOTIFICATIONS_MIGRATION, 'migration.sql'),
  'utf8',
);
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8');
const MODELES: Record<string, string> = { push_abonnements: 'PushAbonnement', push_envois: 'PushEnvoi' };

describe('Migration notifications push', () => {
  const statements = splitSqlStatements(SQL);

  it('deux créations additives et idempotentes, admises par le runner gardé', () => {
    expect(statements.map((s) => /^CREATE TABLE IF NOT EXISTS `(\w+)`/.exec(s)?.[1])).toEqual([
      'push_abonnements',
      'push_envois',
    ]);
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
    expect(() => assertAdditiveStatements(['CREATE TABLE IF NOT EXISTS `push_autre` (id INT)'])).toThrow(
      /hors périmètre additif/,
    );
  });

  it('ne modifie rien d’existant et ne pose aucune clé étrangère', () => {
    for (const s of statements) {
      expect(s.replace(/ON UPDATE CURRENT_TIMESTAMP\(3\)/, '')).not.toMatch(
        /\b(DROP|DELETE|UPDATE|TRUNCATE|ALTER|REFERENCES|FOREIGN)\b/i,
      );
    }
  });

  it.each(Object.keys(EXPECTED_NOTIFICATIONS))('%s : colonnes vérifiées, SQL et modèle Prisma concordent', (table) => {
    const { columns } = EXPECTED_NOTIFICATIONS[table];
    const create = statements.find((s) => s.includes(`\`${table}\` (`))!;
    expect(columns.map((c) => c.name).sort()).toEqual([...extractIdentifiers(SQL).columns[table]].sort());
    const modele = new RegExp(`model ${MODELES[table]} \\{([\\s\\S]*?)\\n\\}`).exec(SCHEMA)?.[1] ?? '';
    expect(modele).toContain(`@@map("${table}")`);
    for (const col of columns) {
      const ligne = create.split('\n').find((l) => l.trim().startsWith(`\`${col.name}\``))!;
      expect([col.name, /\bNOT NULL\b/.test(ligne)]).toEqual([col.name, !col.nullable]);
      expect(modele).toMatch(col.name.includes('_') ? new RegExp(`@map\\("${col.name}"\\)`) : new RegExp(`^\\s*${col.name}\\s`, 'm'));
    }
  });

  it('unicité d’un envoi : appareil, édition, équipe, type et activité', () => {
    expect(SQL).toMatch(
      /UNIQUE INDEX `uq_pe_unicite` \(`empreinte`, `edition_id`, `ta_equipe_id`, `type`, `activite`\)/,
    );
    expect(SQL).toMatch(/PRIMARY KEY \(`empreinte`\)/);
  });
});
