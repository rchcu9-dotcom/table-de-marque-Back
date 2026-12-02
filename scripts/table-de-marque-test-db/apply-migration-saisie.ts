// Rejeu du SQL versionné de la migration « table de marque — saisie, pénalités à durée libre »
// (20261122000000_table_de_marque_saisie_penalites) sur la base de TEST uniquement.
// Même garde-fou que apply-migration.ts (ADR-002) : --target obligatoire et égal à la
// base de DATABASE_URL, refus de toute base hors *_test, instructions strictement additives.
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-saisie.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-saisie.ts --target=rchcu11_tournoi_test
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { assertAdditiveStatements, splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const SAISIE_MIGRATION = '20261122000000_table_de_marque_saisie_penalites';

type ColonneAttendue = { name: string; type: string; nullable: boolean };

/** Colonne ajoutée à match_penalites. */
export const EXPECTED_DUREE_SECONDES: ColonneAttendue = { name: 'duree_secondes', type: 'int', nullable: true };

/** Colonnes attendues de match_types_penalite_edition (DATA_TYPE information_schema). */
export const EXPECTED_TYPES_PENALITE_EDITION_COLUMNS: ColonneAttendue[] = [
  { name: 'edition_id', type: 'int', nullable: false },
  { name: 'type_penalite_code', type: 'varchar', nullable: false },
  { name: 'duree_secondes', type: 'int', nullable: false },
  { name: 'updated_at', type: 'datetime', nullable: false },
];

type ColonneLue = { column_name: string; data_type: string; is_nullable: string; column_key: string };

async function colonnes(prisma: PrismaClient, table: string): Promise<ColonneLue[]> {
  return prisma.$queryRawUnsafe<ColonneLue[]>(
    `SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
            IS_NULLABLE AS is_nullable, COLUMN_KEY AS column_key
       FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = ?`,
    table,
  );
}

async function tableNames(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT TABLE_NAME AS table_name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`,
  );
  return rows.map((r) => r.table_name);
}

function comparer(rows: ColonneLue[], exp: ColonneAttendue, table: string): string[] {
  const col = rows.find((r) => r.column_name === exp.name);
  if (!col) return [`${table} : colonne manquante ${exp.name}`];
  const anomalies: string[] = [];
  if (col.data_type.toLowerCase() !== exp.type) {
    anomalies.push(`${table}.${exp.name} : type ${col.data_type} (attendu ${exp.type})`);
  }
  if ((col.is_nullable === 'YES') !== exp.nullable) {
    anomalies.push(`${table}.${exp.name} : nullable=${col.is_nullable} (attendu ${exp.nullable ? 'YES' : 'NO'})`);
  }
  return anomalies;
}

/** Vérifie le résultat de la migration (lecture seule). */
export async function verifierMigrationSaisie(prisma: PrismaClient): Promise<string[]> {
  const anomalies: string[] = [];

  anomalies.push(...comparer(await colonnes(prisma, 'match_penalites'), EXPECTED_DUREE_SECONDES, 'match_penalites'));

  const rows = await colonnes(prisma, 'match_types_penalite_edition');
  if (rows.length === 0) return [...anomalies, 'table match_types_penalite_edition absente'];
  for (const exp of EXPECTED_TYPES_PENALITE_EDITION_COLUMNS) {
    anomalies.push(...comparer(rows, exp, 'match_types_penalite_edition'));
  }
  for (const col of rows) {
    if (!EXPECTED_TYPES_PENALITE_EDITION_COLUMNS.some((e) => e.name === col.column_name)) {
      anomalies.push(`match_types_penalite_edition : colonne inattendue ${col.column_name}`);
    }
  }
  const pk = rows.filter((r) => r.column_key === 'PRI').map((r) => r.column_name).sort();
  if (JSON.stringify(pk) !== JSON.stringify(['edition_id', 'type_penalite_code'])) {
    anomalies.push(`match_types_penalite_edition : clé primaire ${pk.join(', ') || '(aucune)'} (attendu edition_id, type_penalite_code)`);
  }
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, SAISIE_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertAdditiveStatements(statements);

    console.log(`\nMigration : ${SAISIE_MIGRATION} (${statements.length} instruction(s), toutes additives)`);
    statements.forEach((s, i) => console.log(`  ${i + 1}. ${s.replace(/\s+/g, ' ').slice(0, 90)}`));

    if (args.dryRun) {
      console.log('\n--dry-run : aucune écriture effectuée.');
      return 0;
    }

    console.log(`\nÉcriture sur « ${target.database} » (${target.host}).`);
    const avant = await tableNames(prisma);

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

    const apres = await tableNames(prisma);
    const disparues = avant.filter((t) => !apres.includes(t));
    const apparues = apres.filter((t) => !avant.includes(t));
    const inattendues = apparues.filter((t) => t !== 'match_types_penalite_edition');

    console.log(`\nTables : ${avant.length} → ${apres.length} (nouvelles : ${apparues.join(', ') || 'aucune'})`);
    for (const t of disparues) console.error(`  ANOMALIE : table disparue ${t}`);
    for (const t of inattendues) console.error(`  ANOMALIE : table inattendue ${t}`);

    const anomalies = await verifierMigrationSaisie(prisma);
    for (const a of anomalies) console.error(`  ANOMALIE : ${a}`);
    if (anomalies.length === 0) console.log('  match_penalites.duree_secondes et match_types_penalite_edition conformes.');

    const ok = disparues.length === 0 && inattendues.length === 0 && anomalies.length === 0;
    console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
    return ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
});
