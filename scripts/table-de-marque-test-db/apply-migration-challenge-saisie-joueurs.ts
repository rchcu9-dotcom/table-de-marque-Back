// Rejeu du SQL versionné de la migration « saisie J1 des joueurs » (20261226000000_challenge_saisie_joueurs :
// 2 colonnes nullables sur insc_editions + table challenge_passages) sur la base de TEST uniquement.
// Même garde-fou que apply-migration.ts (ADR-002) : --target obligatoire et égal à la
// base de DATABASE_URL, refus de toute base hors *_test.
// En prod : runner gardé de back/scripts/prod-bascule/ (étape DevOps), validation de Lionel.
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-challenge-saisie-joueurs.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-challenge-saisie-joueurs.ts --target=rchcu11_tournoi_test
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { assertAdditiveStatements, splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const CHALLENGE_SAISIE_JOUEURS_MIGRATION = '20261226000000_challenge_saisie_joueurs';

/** Colonnes attendues de challenge_passages (DATA_TYPE information_schema). */
export const EXPECTED_CHALLENGE_PASSAGES_COLUMNS: { name: string; type: string; nullable: boolean }[] = [
  { name: 'edition_id', type: 'int', nullable: false },
  { name: 'ta_equipe_id', type: 'int', nullable: false },
  { name: 'appelee_at', type: 'datetime', nullable: true },
  { name: 'terminee_at', type: 'datetime', nullable: true },
  { name: 'updated_by', type: 'int', nullable: true },
  { name: 'updated_at', type: 'datetime', nullable: false },
];

/** Colonnes ajoutées à insc_editions (nullables). */
export const EXPECTED_EDITION_COLUMNS = ['challenge_penalite_porte_s', 'challenge_penalite_but_s'];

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
      WHERE table_schema = DATABASE() AND table_name = 'challenge_passages'`,
  );
  const anomalies: string[] = [];
  if (rows.length === 0) return ['table challenge_passages absente'];
  for (const exp of EXPECTED_CHALLENGE_PASSAGES_COLUMNS) {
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
    if (!EXPECTED_CHALLENGE_PASSAGES_COLUMNS.some((e) => e.name === col.column_name)) {
      anomalies.push(`colonne inattendue : ${col.column_name}`);
    }
  }
  const pk = rows.filter((r) => r.column_key === 'PRI').map((r) => r.column_name);
  if (pk.sort().join(',') !== 'edition_id,ta_equipe_id') {
    anomalies.push(`clé primaire : ${pk.join(', ') || '(aucune)'} (attendu edition_id, ta_equipe_id)`);
  }
  const colsEdition = await prisma.$queryRawUnsafe<{ column_name: string; is_nullable: string }[]>(
    `SELECT COLUMN_NAME AS column_name, IS_NULLABLE AS is_nullable FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'insc_editions'
        AND COLUMN_NAME IN (${EXPECTED_EDITION_COLUMNS.map((c) => `'${c}'`).join(', ')})`,
  );
  for (const c of EXPECTED_EDITION_COLUMNS) {
    const col = colsEdition.find((r) => r.column_name === c);
    if (!col) anomalies.push(`insc_editions.${c} absente`);
    else if (col.is_nullable !== 'YES') anomalies.push(`insc_editions.${c} non nullable`);
  }
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, CHALLENGE_SAISIE_JOUEURS_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertAdditiveStatements(statements);

    console.log(`\nMigration : ${CHALLENGE_SAISIE_JOUEURS_MIGRATION} (${statements.length} instruction(s), toutes additives)`);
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
    const inattendues = apparues.filter((t) => t !== 'challenge_passages');

    console.log(`\nTables : ${avant.length} → ${apres.length} (nouvelles : ${apparues.join(', ') || 'aucune'})`);
    for (const t of disparues) console.error(`  ANOMALIE : table disparue ${t}`);
    for (const t of inattendues) console.error(`  ANOMALIE : table inattendue ${t}`);

    const anomaliesTable = await verifierTable(prisma);
    for (const a of anomaliesTable) console.error(`  ANOMALIE : ${a}`);
    if (anomaliesTable.length === 0) console.log('  challenge_passages conforme à la migration.');

    const ok = disparues.length === 0 && inattendues.length === 0 && anomaliesTable.length === 0;
    console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
    return ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
});
