// Rejeu du SQL versionné de la migration « journal des événements de match »
// (20261224000000_match_evenements) sur la base de TEST uniquement.
// Même garde-fou que apply-migration.ts (ADR-002) : --target obligatoire et égal à la
// base de DATABASE_URL, refus de toute base hors *_test.
//
// Script distinct de apply-migration.ts : celui-ci et EXPECTED_SCHEMA sont, par
// construction (tests de dérive), le miroir exact de la migration du 04/09.
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-evenements.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-evenements.ts --target=rchcu11_tournoi_test
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { assertAdditiveStatements, splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const EVENEMENTS_MIGRATION = '20261224000000_match_evenements';

/** Colonnes attendues de match_evenements (DATA_TYPE information_schema). */
export const EXPECTED_EVENEMENTS_COLUMNS: { name: string; type: string; nullable: boolean }[] = [
  { name: 'id', type: 'int', nullable: false },
  { name: 'num_match', type: 'int', nullable: false },
  { name: 'type', type: 'varchar', nullable: false },
  { name: 'survenu_at', type: 'datetime', nullable: false },
  { name: 'precision_heure', type: 'varchar', nullable: false },
  { name: 'enregistre_at', type: 'datetime', nullable: false },
  { name: 'temps_jeu_secondes', type: 'int', nullable: true },
  { name: 'score1', type: 'int', nullable: false },
  { name: 'score2', type: 'int', nullable: false },
  { name: 'action_json', type: 'text', nullable: true },
  { name: 'envoi_statut', type: 'varchar', nullable: true },
  { name: 'envoi_tentatives', type: 'int', nullable: false },
  { name: 'envoi_prochaine_at', type: 'datetime', nullable: true },
  { name: 'envoye_at', type: 'datetime', nullable: true },
];

async function tableNames(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT TABLE_NAME AS table_name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`,
  );
  return rows.map((r) => r.table_name);
}

async function verifierTable(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<
    { column_name: string; data_type: string; is_nullable: string; column_key: string }[]
  >(
    `SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
            IS_NULLABLE AS is_nullable, COLUMN_KEY AS column_key
       FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'match_evenements'`,
  );
  const anomalies: string[] = [];
  if (rows.length === 0) return ['table match_evenements absente'];
  for (const exp of EXPECTED_EVENEMENTS_COLUMNS) {
    const col = rows.find((r) => r.column_name === exp.name);
    if (!col) {
      anomalies.push(`colonne manquante : ${exp.name}`);
      continue;
    }
    if (col.data_type.toLowerCase() !== exp.type) {
      anomalies.push(`${exp.name} : type ${col.data_type} (attendu ${exp.type})`);
    }
    if ((col.is_nullable === 'YES') !== exp.nullable) {
      anomalies.push(`${exp.name} : nullable=${col.is_nullable} (attendu ${exp.nullable ? 'YES' : 'NO'})`);
    }
  }
  for (const col of rows) {
    if (!EXPECTED_EVENEMENTS_COLUMNS.some((e) => e.name === col.column_name)) {
      anomalies.push(`colonne inattendue : ${col.column_name}`);
    }
  }
  const pk = rows.filter((r) => r.column_key === 'PRI').map((r) => r.column_name);
  if (pk.length !== 1 || pk[0] !== 'id') {
    anomalies.push(`clé primaire : ${pk.join(', ') || '(aucune)'} (attendu id)`);
  }
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, EVENEMENTS_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertAdditiveStatements(statements);

    console.log(`\nMigration : ${EVENEMENTS_MIGRATION} (${statements.length} instruction(s), toutes additives)`);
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
    const inattendues = apparues.filter((t) => t !== 'match_evenements');

    console.log(`\nTables : ${avant.length} → ${apres.length} (nouvelles : ${apparues.join(', ') || 'aucune'})`);
    for (const t of disparues) console.error(`  ANOMALIE : table disparue ${t}`);
    for (const t of inattendues) console.error(`  ANOMALIE : table inattendue ${t}`);

    const anomaliesTable = await verifierTable(prisma);
    for (const a of anomaliesTable) console.error(`  ANOMALIE : ${a}`);
    if (anomaliesTable.length === 0) console.log('  match_evenements conforme à la migration.');

    const ok = disparues.length === 0 && inattendues.length === 0 && anomaliesTable.length === 0;
    console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
    return ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
});
