import * as fs from 'fs';
import * as path from 'path';
import {
  assertInstructionsAdmises,
  BASCULE_SAISON_MIGRATION,
  verifierMigrationBascule,
} from '../../scripts/table-de-marque-test-db/apply-migration-bascule-saison';
import { splitSqlStatements } from '../../scripts/table-de-marque-test-db/lib';
import { MIGRATIONS_DIR } from '../../scripts/table-de-marque-test-db/verify-schema';

const sql = () =>
  splitSqlStatements(
    fs.readFileSync(
      path.join(MIGRATIONS_DIR, BASCULE_SAISON_MIGRATION, 'migration.sql'),
      'utf8',
    ),
  );

describe('apply-migration-bascule-saison (B15)', () => {
  it('la migration versionnée est additive et entièrement dans la liste blanche', () => {
    const statements = sql();
    expect(statements.length).toBeGreaterThanOrEqual(4);
    expect(() => assertInstructionsAdmises(statements)).not.toThrow();
    // Aucune instruction destructrice (les clauses ON DELETE / ON UPDATE des FK sont admises).
    for (const s of statements) {
      expect(s.trim()).not.toMatch(
        /^(DROP|TRUNCATE|DELETE|UPDATE|ALTER TABLE `?(TA_|ta_))/i,
      );
    }
  });

  it.each([
    'DROP TABLE `TA_MATCHS`',
    'ALTER TABLE `ta_equipes` ADD COLUMN `edition_id` INT',
    'CREATE TABLE `planning_bascules_saison` (id INT)',
    'DELETE FROM `TA_MATCHS`',
  ])('refuse hors liste blanche : %s', (instruction) => {
    expect(() => assertInstructionsAdmises([instruction])).toThrow(
      'hors liste blanche',
    );
  });

  it('verifierMigrationBascule : conforme quand colonnes et FK sont présentes (JSON = LONGTEXT MariaDB)', async () => {
    const colonnes = [
      ['planning_bascule_dumps', 'contenu', 'mediumblob', 'NO'],
      ['planning_bascule_dumps', 'sha256', 'char', 'NO'],
      ['planning_bascule_dumps', 'compteurs', 'longtext', 'NO'],
      ['planning_bascules_saison', 'edition_id', 'int', 'NO'],
      ['planning_bascules_saison', 'statut', 'enum', 'NO'],
      ['planning_bascules_saison', 'dump_id', 'int', 'YES'],
      ['planning_bascules_saison', 'volumes_purges', 'json', 'YES'],
      ['planning_bascules_saison', 'terminee_at', 'datetime', 'YES'],
    ].map(([table_name, column_name, data_type, is_nullable]) => ({
      table_name,
      column_name,
      data_type,
      is_nullable,
    }));
    const prisma = {
      $queryRawUnsafe: jest
        .fn()
        .mockResolvedValueOnce(colonnes)
        .mockResolvedValueOnce([{ n: BigInt(2) }]),
    };
    expect(await verifierMigrationBascule(prisma as any)).toEqual([]);
  });

  it('verifierMigrationBascule : signale colonne manquante, mauvais type et FK absentes', async () => {
    const prisma = {
      $queryRawUnsafe: jest
        .fn()
        .mockResolvedValueOnce([
          {
            table_name: 'planning_bascule_dumps',
            column_name: 'contenu',
            data_type: 'blob',
            is_nullable: 'NO',
          },
        ])
        .mockResolvedValueOnce([{ n: 0 }]),
    };
    const anomalies = await verifierMigrationBascule(prisma as any);
    expect(anomalies).toContain(
      'planning_bascule_dumps.contenu : type blob (attendu mediumblob)',
    );
    expect(anomalies).toContain(
      'planning_bascules_saison : colonne manquante edition_id',
    );
    expect(anomalies).toContain(
      'clés étrangères de planning_bascules_saison absentes',
    );
  });
});
