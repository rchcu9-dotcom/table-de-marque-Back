// Rejeu du SQL versionné de la migration « table de marque — validation du résultat »
// (20261123000000_table_de_marque_validation_resultat) sur la base de TEST uniquement.
// Même garde-fou que apply-migration-saisie.ts (ADR-002, amendé par ADR-007) : --target
// obligatoire et égal à la base de DATABASE_URL, refus de toute base hors *_test, liste
// blanche (seul MODIFY admis : ajout de VALIDE en fin d'ENUM match_live.etat).
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-validation.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-validation.ts --target=rchcu11_tournoi_test
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { assertAdditiveStatements, splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const VALIDATION_MIGRATION = '20261123000000_table_de_marque_validation_resultat';

type ColonneAttendue = { name: string; type: string; nullable: boolean };

/** Colonnes ajoutées à match_live (DATA_TYPE information_schema). */
export const EXPECTED_MATCH_LIVE_VALIDATION_COLUMNS: ColonneAttendue[] = [
  { name: 'valide_par_initiales', type: 'varchar', nullable: true },
  { name: 'valide_at', type: 'datetime', nullable: true },
  { name: 'vainqueur_tab_equipe_id', type: 'int', nullable: true },
];

/** Valeurs attendues de l'ENUM match_live.etat, dans l'ordre. */
export const EXPECTED_ETAT_ENUM = "enum('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE','VALIDE')";

/** Colonnes attendues de match_live_audit. */
export const EXPECTED_AUDIT_COLUMNS: ColonneAttendue[] = [
  { name: 'id', type: 'int', nullable: false },
  { name: 'num_match', type: 'int', nullable: false },
  { name: 'action', type: 'enum', nullable: false },
  { name: 'utilisateur_id', type: 'int', nullable: true },
  { name: 'initiales', type: 'varchar', nullable: true },
  { name: 'motif', type: 'varchar', nullable: true },
  { name: 'score1', type: 'int', nullable: false },
  { name: 'score2', type: 'int', nullable: false },
  { name: 'vainqueur_tab_equipe_id', type: 'int', nullable: true },
  { name: 'created_at', type: 'datetime', nullable: false },
];

type ColonneLue = {
  column_name: string;
  data_type: string;
  column_type: string;
  is_nullable: string;
  column_key: string;
  column_default: string | null;
};

async function colonnes(prisma: PrismaClient, table: string): Promise<ColonneLue[]> {
  return prisma.$queryRawUnsafe<ColonneLue[]>(
    `SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type, COLUMN_TYPE AS column_type,
            IS_NULLABLE AS is_nullable, COLUMN_KEY AS column_key, COLUMN_DEFAULT AS column_default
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
export async function verifierMigrationValidation(prisma: PrismaClient): Promise<string[]> {
  const anomalies: string[] = [];

  const live = await colonnes(prisma, 'match_live');
  const etat = live.find((c) => c.column_name === 'etat');
  if (!etat) {
    anomalies.push('match_live : colonne manquante etat');
  } else {
    const type = etat.column_type.toLowerCase().replace(/\s+/g, '');
    if (type !== EXPECTED_ETAT_ENUM.toLowerCase()) {
      anomalies.push(`match_live.etat : type ${etat.column_type} (attendu ${EXPECTED_ETAT_ENUM})`);
    }
    if (etat.is_nullable !== 'NO') anomalies.push('match_live.etat : nullable (attendu NOT NULL)');
    if ((etat.column_default ?? '').replace(/'/g, '') !== 'PLANIFIE') {
      anomalies.push(`match_live.etat : défaut ${etat.column_default} (attendu PLANIFIE)`);
    }
  }
  for (const exp of EXPECTED_MATCH_LIVE_VALIDATION_COLUMNS) anomalies.push(...comparer(live, exp, 'match_live'));

  const audit = await colonnes(prisma, 'match_live_audit');
  if (audit.length === 0) return [...anomalies, 'table match_live_audit absente'];
  for (const exp of EXPECTED_AUDIT_COLUMNS) anomalies.push(...comparer(audit, exp, 'match_live_audit'));
  for (const col of audit) {
    if (!EXPECTED_AUDIT_COLUMNS.some((e) => e.name === col.column_name)) {
      anomalies.push(`match_live_audit : colonne inattendue ${col.column_name}`);
    }
  }
  const pk = audit.filter((r) => r.column_key === 'PRI').map((r) => r.column_name);
  if (JSON.stringify(pk) !== JSON.stringify(['id'])) {
    anomalies.push(`match_live_audit : clé primaire ${pk.join(', ') || '(aucune)'} (attendu id)`);
  }
  return anomalies;
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, VALIDATION_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertAdditiveStatements(statements);

    console.log(`\nMigration : ${VALIDATION_MIGRATION} (${statements.length} instruction(s), toutes dans la liste blanche)`);
    statements.forEach((s, i) => console.log(`  ${i + 1}. ${s.replace(/\s+/g, ' ').slice(0, 110)}`));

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
    const inattendues = apparues.filter((t) => t !== 'match_live_audit');

    console.log(`\nTables : ${avant.length} → ${apres.length} (nouvelles : ${apparues.join(', ') || 'aucune'})`);
    for (const t of disparues) console.error(`  ANOMALIE : table disparue ${t}`);
    for (const t of inattendues) console.error(`  ANOMALIE : table inattendue ${t}`);

    const anomalies = await verifierMigrationValidation(prisma);
    for (const a of anomalies) console.error(`  ANOMALIE : ${a}`);
    if (anomalies.length === 0) console.log('  match_live (ENUM + 3 colonnes) et match_live_audit conformes.');

    const ok = disparues.length === 0 && inattendues.length === 0 && anomalies.length === 0;
    console.log(`Résultat : ${ok ? 'SUCCÈS' : 'ÉCHEC'}`);
    return ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
});
