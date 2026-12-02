// Rejeu du SQL versionné de la migration « planning — ordonnancement sur la patinoire »
// (20261126000000_planning_ordonnancement_patinoire) sur la base de TEST uniquement.
// Même garde-fou que les autres scripts du dossier (ADR-002) : --target obligatoire et égal
// à la base de DATABASE_URL, refus de toute base hors *_test. Liste blanche propre à cette
// migration : 3 ALTER TABLE insc_editions ADD COLUMN IF NOT EXISTS, rien d'autre.
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-ordonnancement-patinoire.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-ordonnancement-patinoire.ts --target=rchcu11_tournoi_test
//
// Prod : jamais par ce script — runner gardé back/scripts/prod-bascule/, après validation de Lionel.
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const ORDONNANCEMENT_MIGRATION = '20261126000000_planning_ordonnancement_patinoire';

const PATTERNS_ADMIS: RegExp[] = [
  /^ALTER TABLE `insc_editions`\s+ADD COLUMN IF NOT EXISTS `(surfacage_tous_les_n_matchs|surfacage_avant_finale|delai_cloture_classement_min)` /i,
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

type ColonneAttendue = { name: string; type: string; nullable: boolean };

export const COLONNES_ATTENDUES: ColonneAttendue[] = [
  { name: 'surfacage_tous_les_n_matchs', type: 'int', nullable: true },
  { name: 'surfacage_avant_finale', type: 'tinyint', nullable: false },
  { name: 'delai_cloture_classement_min', type: 'int', nullable: true },
];

type ColonneLue = { column_name: string; data_type: string; is_nullable: string };

/** Vérifie le résultat de la migration (lecture seule). BOOLEAN = TINYINT(1) sous MariaDB. */
export async function verifierMigrationOrdonnancement(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<ColonneLue[]>(
    `SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type, IS_NULLABLE AS is_nullable
       FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'insc_editions'`,
  );
  const anomalies: string[] = [];
  for (const exp of COLONNES_ATTENDUES) {
    const col = rows.find((r) => r.column_name === exp.name);
    if (!col) {
      anomalies.push(`insc_editions : colonne manquante ${exp.name}`);
      continue;
    }
    if (col.data_type.toLowerCase() !== exp.type) {
      anomalies.push(`insc_editions.${exp.name} : type ${col.data_type} (attendu ${exp.type})`);
    }
    if ((col.is_nullable === 'YES') !== exp.nullable) {
      anomalies.push(`insc_editions.${exp.name} : nullable=${col.is_nullable}`);
    }
  }
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, ORDONNANCEMENT_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertInstructionsAdmises(statements);

    console.log(`\nMigration : ${ORDONNANCEMENT_MIGRATION} (${statements.length} instruction(s), toutes dans la liste blanche)`);
    statements.forEach((s, i) => console.log(`  ${i + 1}. ${s.replace(/\s+/g, ' ').slice(0, 110)}`));

    if (args.dryRun) {
      const anomalies = await verifierMigrationOrdonnancement(prisma);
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
        const message = redact(error instanceof Error ? error.message : String(error));
        console.error(`  ${i + 1}. ÉCHEC : ${message.split('\n').slice(-3).join(' ')}`);
        return 1;
      }
    }

    const anomalies = await verifierMigrationOrdonnancement(prisma);
    for (const a of anomalies) console.error(`  ANOMALIE : ${a}`);
    const ok = anomalies.length === 0;
    console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
    return ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
});
