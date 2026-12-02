// Rejeu du SQL versionné de la migration « planning — affectation des équipes aux poules »
// (20261124000000_planning_affectation_equipes_poules) sur la base de TEST uniquement.
// Même garde-fou que les autres scripts du dossier (ADR-002) : --target obligatoire et égal
// à la base de DATABASE_URL, refus de toute base hors *_test. Liste blanche propre à cette
// migration : uniquement les ajouts de colonnes / index / FK sur format_places et
// insc_equipes_referentiel (aucun DROP, UPDATE, DELETE ni MODIFY).
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-affectation-poules.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-affectation-poules.ts --target=rchcu11_tournoi_test
//
// Prod : jamais par ce script — runner gardé back/scripts/prod-bascule/, après validation de Lionel.
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const AFFECTATION_POULES_MIGRATION =
  '20261124000000_planning_affectation_equipes_poules';

/** Seules formes admises (idempotentes, additives). */
const PATTERNS_ADMIS: RegExp[] = [
  /^ALTER TABLE `format_places`\s+ADD COLUMN IF NOT EXISTS `equipe_(ref_id|libelle)` /i,
  /^CREATE INDEX IF NOT EXISTS `format_places_equipe_ref_id_idx`\s+ON `format_places` /i,
  /^ALTER TABLE `format_places` ADD CONSTRAINT `format_places_equipe_ref_id_fkey` FOREIGN KEY IF NOT EXISTS /i,
  /^ALTER TABLE `insc_equipes_referentiel`\s+ADD COLUMN IF NOT EXISTS `groupe_regional` /i,
];

export function assertInstructionsAdmises(statements: string[]): void {
  statements.forEach((statement, index) => {
    const s = statement.trim();
    if (!PATTERNS_ADMIS.some((p) => p.test(s))) {
      throw new Error(
        `Instruction n°${index + 1} hors liste blanche, refusée : ${s.slice(0, 90).replace(/\s+/g, ' ')}…`,
      );
    }
  });
}

type ColonneAttendue = {
  table: string;
  name: string;
  type: string;
  length: number | null;
};

export const COLONNES_ATTENDUES: ColonneAttendue[] = [
  { table: 'format_places', name: 'equipe_ref_id', type: 'int', length: null },
  {
    table: 'format_places',
    name: 'equipe_libelle',
    type: 'varchar',
    length: 100,
  },
  {
    table: 'insc_equipes_referentiel',
    name: 'groupe_regional',
    type: 'varchar',
    length: 40,
  },
];

type ColonneLue = {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  char_length: number | bigint | null;
};

/** Vérifie le résultat de la migration (lecture seule). */
export async function verifierMigrationAffectation(
  prisma: PrismaClient,
): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<ColonneLue[]>(
    `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
            IS_NULLABLE AS is_nullable, CHARACTER_MAXIMUM_LENGTH AS char_length
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name IN ('format_places', 'insc_equipes_referentiel')`,
  );
  const anomalies: string[] = [];
  for (const exp of COLONNES_ATTENDUES) {
    const col = rows.find(
      (r) => r.table_name === exp.table && r.column_name === exp.name,
    );
    if (!col) {
      anomalies.push(`${exp.table} : colonne manquante ${exp.name}`);
      continue;
    }
    if (col.data_type.toLowerCase() !== exp.type) {
      anomalies.push(
        `${exp.table}.${exp.name} : type ${col.data_type} (attendu ${exp.type})`,
      );
    }
    if (col.is_nullable !== 'YES')
      anomalies.push(`${exp.table}.${exp.name} : NOT NULL (attendu NULL)`);
    if (exp.length != null && Number(col.char_length) !== exp.length) {
      anomalies.push(
        `${exp.table}.${exp.name} : longueur ${col.char_length} (attendu ${exp.length})`,
      );
    }
  }
  const fk = await prisma.$queryRawUnsafe<{ n: number | bigint }[]>(
    `SELECT COUNT(*) AS n FROM information_schema.referential_constraints
      WHERE constraint_schema = DATABASE()
        AND constraint_name = 'format_places_equipe_ref_id_fkey'
        AND referenced_table_name = 'insc_equipes_referentiel'
        AND delete_rule = 'SET NULL'`,
  );
  if (Number(fk[0]?.n ?? 0) !== 1) {
    anomalies.push(
      'format_places_equipe_ref_id_fkey absente ou sans ON DELETE SET NULL',
    );
  }
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module)
  runMain(async () => {
    const { prisma, target, args } = await openGuardedClient(
      process.argv.slice(2),
    );
    try {
      const migrationFile = path.join(
        MIGRATIONS_DIR,
        AFFECTATION_POULES_MIGRATION,
        'migration.sql',
      );
      const statements = splitSqlStatements(
        fs.readFileSync(migrationFile, 'utf8'),
      );
      assertInstructionsAdmises(statements);

      console.log(
        `\nMigration : ${AFFECTATION_POULES_MIGRATION} (${statements.length} instruction(s), toutes dans la liste blanche)`,
      );
      statements.forEach((s, i) =>
        console.log(`  ${i + 1}. ${s.replace(/\s+/g, ' ').slice(0, 110)}`),
      );

      if (args.dryRun) {
        const anomalies = await verifierMigrationAffectation(prisma);
        console.log(
          anomalies.length === 0
            ? '\n--dry-run : schéma déjà conforme, aucune écriture effectuée.'
            : `\n--dry-run : aucune écriture effectuée. État actuel :\n${anomalies.map((a) => `  - ${a}`).join('\n')}`,
        );
        return 0;
      }

      console.log(`\nÉcriture sur « ${target.database} » (${target.host}).`);
      for (const [i, statement] of statements.entries()) {
        try {
          await prisma.$executeRawUnsafe(statement);
          console.log(`  ${i + 1}. exécutée`);
        } catch (error) {
          const message = redact(
            error instanceof Error ? error.message : String(error),
          );
          console.error(
            `  ${i + 1}. ÉCHEC : ${message.split('\n').slice(-3).join(' ')}`,
          );
          return 1;
        }
      }

      const anomalies = await verifierMigrationAffectation(prisma);
      for (const a of anomalies) console.error(`  ANOMALIE : ${a}`);
      const ok = anomalies.length === 0;
      console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
      return ok ? 0 : 1;
    } finally {
      await prisma.$disconnect();
    }
  });
