// Rejeu du SQL versionné de la migration « planning — bascule de saison »
// (20261125000000_planning_bascule_saison) sur la base de TEST uniquement.
// Même garde-fou que les autres scripts du dossier (ADR-002) : --target obligatoire et égal
// à la base de DATABASE_URL, refus de toute base hors *_test. Liste blanche propre à cette
// migration : 2 CREATE TABLE IF NOT EXISTS et 2 FOREIGN KEY IF NOT EXISTS, rien d'autre.
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-bascule-saison.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-bascule-saison.ts --target=rchcu11_tournoi_test
//
// Prod : jamais par ce script — runner gardé back/scripts/prod-bascule/, après validation de Lionel.
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const BASCULE_SAISON_MIGRATION = '20261125000000_planning_bascule_saison';

const PATTERNS_ADMIS: RegExp[] = [
  /^CREATE TABLE IF NOT EXISTS `planning_bascule_dumps` \(/i,
  /^CREATE TABLE IF NOT EXISTS `planning_bascules_saison` \(/i,
  /^ALTER TABLE `planning_bascules_saison` ADD CONSTRAINT `planning_bascules_saison_(edition_id|dump_id)_fkey` FOREIGN KEY IF NOT EXISTS /i,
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

type ColonneAttendue = { table: string; name: string; type: string; nullable: boolean };

export const COLONNES_ATTENDUES: ColonneAttendue[] = [
  { table: 'planning_bascule_dumps', name: 'contenu', type: 'mediumblob', nullable: false },
  { table: 'planning_bascule_dumps', name: 'sha256', type: 'char', nullable: false },
  { table: 'planning_bascule_dumps', name: 'compteurs', type: 'longtext', nullable: false },
  { table: 'planning_bascules_saison', name: 'edition_id', type: 'int', nullable: false },
  { table: 'planning_bascules_saison', name: 'statut', type: 'enum', nullable: false },
  { table: 'planning_bascules_saison', name: 'dump_id', type: 'int', nullable: true },
  { table: 'planning_bascules_saison', name: 'volumes_purges', type: 'longtext', nullable: true },
  { table: 'planning_bascules_saison', name: 'terminee_at', type: 'datetime', nullable: true },
];

type ColonneLue = { table_name: string; column_name: string; data_type: string; is_nullable: string };

/** Vérifie le résultat de la migration (lecture seule). JSON = LONGTEXT sous MariaDB. */
export async function verifierMigrationBascule(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<ColonneLue[]>(
    `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
            IS_NULLABLE AS is_nullable
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name IN ('planning_bascule_dumps', 'planning_bascules_saison')`,
  );
  const anomalies: string[] = [];
  for (const exp of COLONNES_ATTENDUES) {
    const col = rows.find((r) => r.table_name === exp.table && r.column_name === exp.name);
    if (!col) {
      anomalies.push(`${exp.table} : colonne manquante ${exp.name}`);
      continue;
    }
    const type = col.data_type.toLowerCase();
    const typeOk = exp.type === 'longtext' ? ['longtext', 'json'].includes(type) : type === exp.type;
    if (!typeOk) anomalies.push(`${exp.table}.${exp.name} : type ${col.data_type} (attendu ${exp.type})`);
    if ((col.is_nullable === 'YES') !== exp.nullable) {
      anomalies.push(`${exp.table}.${exp.name} : nullable=${col.is_nullable}`);
    }
  }
  const fk = await prisma.$queryRawUnsafe<{ n: number | bigint }[]>(
    `SELECT COUNT(*) AS n FROM information_schema.referential_constraints
      WHERE constraint_schema = DATABASE()
        AND constraint_name IN ('planning_bascules_saison_edition_id_fkey', 'planning_bascules_saison_dump_id_fkey')`,
  );
  if (Number(fk[0]?.n ?? 0) !== 2) anomalies.push('clés étrangères de planning_bascules_saison absentes');
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, BASCULE_SAISON_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertInstructionsAdmises(statements);

    console.log(`\nMigration : ${BASCULE_SAISON_MIGRATION} (${statements.length} instruction(s), toutes dans la liste blanche)`);
    statements.forEach((s, i) => console.log(`  ${i + 1}. ${s.replace(/\s+/g, ' ').slice(0, 110)}`));

    if (args.dryRun) {
      const anomalies = await verifierMigrationBascule(prisma);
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

    const anomalies = await verifierMigrationBascule(prisma);
    for (const a of anomalies) console.error(`  ANOMALIE : ${a}`);
    const ok = anomalies.length === 0;
    console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
    return ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
});
