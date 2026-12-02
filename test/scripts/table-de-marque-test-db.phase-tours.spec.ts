import * as fs from 'fs';
import * as path from 'path';
import {
  assertInstructionsAdmises,
  PHASE_TOURS_MIGRATION,
  verifierMigrationPhaseTours,
} from '../../scripts/table-de-marque-test-db/apply-migration-phase-tours';
import { splitSqlStatements } from '../../scripts/table-de-marque-test-db/lib';
import { MIGRATIONS_DIR } from '../../scripts/table-de-marque-test-db/verify-schema';

const sql = () =>
  splitSqlStatements(
    fs.readFileSync(
      path.join(MIGRATIONS_DIR, PHASE_TOURS_MIGRATION, 'migration.sql'),
      'utf8',
    ),
  );

describe('apply-migration-phase-tours (spec planning-phase-sur-plusieurs-jours, P9)', () => {
  it('la migration versionnée : un seul ADD COLUMN IF NOT EXISTS nb_tours INT NULL, dans la liste blanche', () => {
    const statements = sql();
    expect(statements).toHaveLength(1);
    expect(() => assertInstructionsAdmises(statements)).not.toThrow();
    expect(statements[0].trim()).toMatch(
      /^ALTER TABLE `format_phase_jours`\s+ADD COLUMN IF NOT EXISTS `nb_tours` INT(EGER)? NULL/i,
    );
  });

  it('la migration n’écrit aucune donnée (pas d’UPDATE ni d’INSERT)', () => {
    expect(sql().join('\n')).not.toMatch(/\b(UPDATE|INSERT|DELETE)\b/i);
  });

  it.each([
    'ALTER TABLE `format_phase_jours` DROP COLUMN `nb_tours`',
    'ALTER TABLE `format_phases` ADD COLUMN IF NOT EXISTS `nb_tours` INT NULL',
    'ALTER TABLE `format_phase_jours` ADD COLUMN IF NOT EXISTS `autre` INT NULL',
    'UPDATE `format_phase_jours` SET `nb_tours` = 4 WHERE `phase_id` = 5',
  ])('refuse hors liste blanche : %s', (instruction) => {
    expect(() => assertInstructionsAdmises([instruction])).toThrow(
      'hors liste blanche',
    );
  });

  const prismaAvec = (colonnes: [string, string, string][]) => ({
    $queryRawUnsafe: jest
      .fn()
      .mockResolvedValue(
        colonnes.map(([column_name, data_type, is_nullable]) => ({
          column_name,
          data_type,
          is_nullable,
        })),
      ),
  });

  it('verifierMigrationPhaseTours : conforme', async () => {
    const prisma = prismaAvec([
      ['id', 'int', 'NO'],
      ['nb_tours', 'int', 'YES'],
    ]);
    expect(await verifierMigrationPhaseTours(prisma as any)).toEqual([]);
  });

  it('verifierMigrationPhaseTours : colonne manquante', async () => {
    expect(
      await verifierMigrationPhaseTours(
        prismaAvec([['id', 'int', 'NO']]) as any,
      ),
    ).toEqual(['format_phase_jours : colonne manquante nb_tours']);
  });

  it('verifierMigrationPhaseTours : type ou nullabilité inattendus', async () => {
    expect(
      await verifierMigrationPhaseTours(
        prismaAvec([['nb_tours', 'varchar', 'NO']]) as any,
      ),
    ).toEqual([
      'format_phase_jours.nb_tours : type varchar (attendu int)',
      'format_phase_jours.nb_tours : nullable=NO',
    ]);
  });
});
