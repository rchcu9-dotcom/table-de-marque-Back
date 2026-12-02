import * as fs from 'fs';
import * as path from 'path';
import {
  assertInstructionsAdmises,
  ORDONNANCEMENT_MIGRATION,
  verifierMigrationOrdonnancement,
} from '../../scripts/table-de-marque-test-db/apply-migration-ordonnancement-patinoire';
import { splitSqlStatements } from '../../scripts/table-de-marque-test-db/lib';
import { MIGRATIONS_DIR } from '../../scripts/table-de-marque-test-db/verify-schema';

const sql = () =>
  splitSqlStatements(
    fs.readFileSync(path.join(MIGRATIONS_DIR, ORDONNANCEMENT_MIGRATION, 'migration.sql'), 'utf8'),
  );

describe('apply-migration-ordonnancement-patinoire (O13)', () => {
  it('la migration versionnée : 3 ADD COLUMN IF NOT EXISTS sur insc_editions, toutes dans la liste blanche', () => {
    const statements = sql();
    expect(statements).toHaveLength(3);
    expect(() => assertInstructionsAdmises(statements)).not.toThrow();
    for (const s of statements) {
      expect(s.trim()).toMatch(/^ALTER TABLE `insc_editions`\s+ADD COLUMN IF NOT EXISTS /);
    }
  });

  it.each([
    'ALTER TABLE `insc_editions` DROP COLUMN `surfacage_avant_finale`',
    'ALTER TABLE `TA_MATCHS` ADD COLUMN IF NOT EXISTS `patinoire` INT',
    'ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `autre_colonne` INT',
    'UPDATE `insc_editions` SET `surfacage_tous_les_n_matchs` = 4',
  ])('refuse hors liste blanche : %s', (instruction) => {
    expect(() => assertInstructionsAdmises([instruction])).toThrow('hors liste blanche');
  });

  const prismaAvec = (colonnes: [string, string, string][]) => ({
    $queryRawUnsafe: jest.fn().mockResolvedValue(
      colonnes.map(([column_name, data_type, is_nullable]) => ({ column_name, data_type, is_nullable })),
    ),
  });

  it('verifierMigrationOrdonnancement : conforme (BOOLEAN = TINYINT sous MariaDB)', async () => {
    const prisma = prismaAvec([
      ['surfacage_tous_les_n_matchs', 'int', 'YES'],
      ['surfacage_avant_finale', 'tinyint', 'NO'],
      ['delai_cloture_classement_min', 'int', 'YES'],
    ]);
    expect(await verifierMigrationOrdonnancement(prisma as any)).toEqual([]);
  });

  it('verifierMigrationOrdonnancement : colonne manquante, type ou nullabilité inattendus', async () => {
    const prisma = prismaAvec([
      ['surfacage_tous_les_n_matchs', 'varchar', 'YES'],
      ['surfacage_avant_finale', 'tinyint', 'YES'],
    ]);
    expect(await verifierMigrationOrdonnancement(prisma as any)).toEqual([
      'insc_editions.surfacage_tous_les_n_matchs : type varchar (attendu int)',
      'insc_editions.surfacage_avant_finale : nullable=YES',
      'insc_editions : colonne manquante delai_cloture_classement_min',
    ]);
  });
});
