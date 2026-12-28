// Rejeu du SQL versionné de la migration « finales vitesse J2 » (20261228000000_challenge_finales :
// tables challenge_finales_tirage et challenge_finales_arrivees) sur la base de TEST uniquement.
// Même garde-fou que apply-migration.ts (ADR-002) : --target obligatoire et égal à la
// base de DATABASE_URL, refus de toute base hors *_test.
// En prod : runner gardé de back/scripts/prod-bascule/ (étape DevOps), validation de Lionel.
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-challenge-finales.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-challenge-finales.ts --target=rchcu11_tournoi_test
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { assertAdditiveStatements, splitSqlStatements, type ExpectedColumn } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const CHALLENGE_FINALES_MIGRATION = '20261228000000_challenge_finales';

/** Colonnes (DATA_TYPE information_schema) et clé primaire attendues, par table. */
export const EXPECTED_CHALLENGE_FINALES: Record<string, { columns: ExpectedColumn[]; primaryKey: string[] }> = {
  challenge_finales_tirage: {
    columns: [
      { name: 'edition_id', type: 'int', nullable: false },
      { name: 'discipline', type: 'varchar', nullable: false },
      { name: 'ta_joueur_id', type: 'int', nullable: false },
      { name: 'ta_equipe_id', type: 'int', nullable: false },
      { name: 'rang_j1', type: 'int', nullable: false },
      { name: 'temps_j1_ms', type: 'int', nullable: false },
      { name: 'course_initiale', type: 'int', nullable: false },
      { name: 'fige_par', type: 'int', nullable: false },
      { name: 'fige_le', type: 'datetime', nullable: false },
    ],
    primaryKey: ['edition_id', 'discipline', 'ta_joueur_id'],
  },
  challenge_finales_arrivees: {
    columns: [
      { name: 'edition_id', type: 'int', nullable: false },
      { name: 'discipline', type: 'varchar', nullable: false },
      { name: 'tour', type: 'varchar', nullable: false },
      { name: 'numero', type: 'int', nullable: false },
      { name: 'ta_joueur_id', type: 'int', nullable: false },
      { name: 'couloir', type: 'int', nullable: false },
      { name: 'place', type: 'int', nullable: true },
      { name: 'abandon', type: 'tinyint', nullable: false },
      { name: 'validee_par', type: 'int', nullable: false },
      { name: 'validee_le', type: 'datetime', nullable: false },
    ],
    primaryKey: ['edition_id', 'discipline', 'tour', 'numero', 'ta_joueur_id'],
  },
};

async function tableNames(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT TABLE_NAME AS table_name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`,
  );
  return rows.map((r) => r.table_name);
}

async function verifierTable(prisma: PrismaClient, table: string): Promise<string[]> {
  const attendu = EXPECTED_CHALLENGE_FINALES[table];
  const rows = await prisma.$queryRawUnsafe<
    { column_name: string; data_type: string; is_nullable: string; column_key: string }[]
  >(
    `SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
            IS_NULLABLE AS is_nullable, COLUMN_KEY AS column_key
       FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = ?`,
    table,
  );
  if (rows.length === 0) return [`table ${table} absente`];
  const anomalies: string[] = [];
  for (const exp of attendu.columns) {
    const col = rows.find((r) => r.column_name === exp.name);
    if (!col) {
      anomalies.push(`${table}.${exp.name} manquante`);
      continue;
    }
    if (col.data_type.toLowerCase() !== exp.type) {
      anomalies.push(`${table}.${exp.name} : type ${col.data_type} (attendu ${exp.type})`);
    }
    if ((col.is_nullable === 'YES') !== exp.nullable) {
      anomalies.push(`${table}.${exp.name} : nullable=${col.is_nullable} (attendu ${exp.nullable ? 'YES' : 'NO'})`);
    }
  }
  for (const col of rows) {
    if (!attendu.columns.some((e) => e.name === col.column_name)) {
      anomalies.push(`${table}.${col.column_name} inattendue`);
    }
  }
  const pk = rows.filter((r) => r.column_key === 'PRI').map((r) => r.column_name);
  if (pk.sort().join(',') !== [...attendu.primaryKey].sort().join(',')) {
    anomalies.push(`${table} : clé primaire ${pk.join(', ') || '(aucune)'} (attendu ${attendu.primaryKey.join(', ')})`);
  }
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, CHALLENGE_FINALES_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertAdditiveStatements(statements);

    console.log(`\nMigration : ${CHALLENGE_FINALES_MIGRATION} (${statements.length} instruction(s), toutes additives)`);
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

    const tables = Object.keys(EXPECTED_CHALLENGE_FINALES);
    const apres = await tableNames(prisma);
    const disparues = avant.filter((t) => !apres.includes(t));
    const apparues = apres.filter((t) => !avant.includes(t));
    const inattendues = apparues.filter((t) => !tables.includes(t));

    console.log(`\nTables : ${avant.length} → ${apres.length} (nouvelles : ${apparues.join(', ') || 'aucune'})`);
    for (const t of disparues) console.error(`  ANOMALIE : table disparue ${t}`);
    for (const t of inattendues) console.error(`  ANOMALIE : table inattendue ${t}`);

    const anomalies = (await Promise.all(tables.map((t) => verifierTable(prisma, t)))).flat();
    for (const a of anomalies) console.error(`  ANOMALIE : ${a}`);
    if (anomalies.length === 0) console.log(`  ${tables.join(' et ')} conformes à la migration.`);

    const ok = disparues.length === 0 && inattendues.length === 0 && anomalies.length === 0;
    console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
    return ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
});
