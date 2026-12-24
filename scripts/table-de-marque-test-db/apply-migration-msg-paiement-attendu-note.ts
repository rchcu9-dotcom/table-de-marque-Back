// Rejeu du SQL versionné de la migration « note paiement attendu »
// (20261213000000_edition_msg_paiement_attendu_note) sur la base de TEST uniquement,
// puis pose du texte initial de l'édition 2027 (spec ajouter-dans-mails-paiement-attendu-…, P7).
// Même garde-fou que les autres scripts du dossier (ADR-002) : --target obligatoire et égal
// à la base de DATABASE_URL, refus de toute base hors *_test.
// Liste blanche : 1 ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `msg_paiement_attendu_note`.
// Données : UPDATE de l'édition 2027 uniquement si la colonne est NULL (idempotent, n'écrase
// jamais une saisie manuelle).
//
// Usage :
//   npx tsx scripts/table-de-marque-test-db/apply-migration-msg-paiement-attendu-note.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/apply-migration-msg-paiement-attendu-note.ts --target=rchcu11_tournoi_test
//
// Prod : jamais par ce script — runner gardé back/scripts/prod-bascule/, après validation de Lionel,
// AVANT le déploiement du back.
import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import { openGuardedClient, redact, runMain } from './guard';
import { splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

export const MSG_PAIEMENT_NOTE_MIGRATION = '20261213000000_edition_msg_paiement_attendu_note';

export const ANNEE_EDITION_CIBLE = 2027;

/** Texte initial (spec §2) : deux paragraphes, jeton {{nbEquipes}} interpolé côté front. */
export const TEXTE_NOTE_2027 = [
  "NOTE : merci de confirmer rapidement votre inscription par le virement, car de nombreuses équipes sont sur liste d'attente.",
  "NOTE 2 : tout versement des frais d'inscription est définitif et aucun remboursement ne sera possible, afin de garantir un tableau à {{nbEquipes}} équipes. Merci de votre compréhension.",
].join('\n\n');

const PATTERNS_ADMIS: RegExp[] = [
  /^ALTER TABLE `insc_editions`\s+ADD COLUMN IF NOT EXISTS `msg_paiement_attendu_note` TEXT NULL AFTER `msg_cheque_info_2`$/i,
];

export function assertInstructionsAdmises(statements: string[]): void {
  if (statements.length === 0) throw new Error('Migration vide : rien à appliquer.');
  statements.forEach((statement, index) => {
    const s = statement.trim().replace(/;$/, '');
    if (!PATTERNS_ADMIS.some((p) => p.test(s))) {
      throw new Error(
        `Instruction n°${index + 1} hors liste blanche, refusée : ${s.slice(0, 90).replace(/\s+/g, ' ')}…`,
      );
    }
  });
}

/** Mots qui signalent que la note a peut-être déjà été collée à la main dans un autre message. */
const INDICES_DOUBLON = [/liste d.attente/i, /rembours/i];

type ColonneLue = { data_type: string; is_nullable: string };

export async function verifierColonne(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<ColonneLue[]>(
    `SELECT DATA_TYPE AS data_type, IS_NULLABLE AS is_nullable
       FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'insc_editions'
        AND column_name = 'msg_paiement_attendu_note'`,
  );
  if (rows.length === 0) return ['insc_editions.msg_paiement_attendu_note : colonne absente'];
  const anomalies: string[] = [];
  if (rows[0].data_type.toLowerCase() !== 'text') {
    anomalies.push(`insc_editions.msg_paiement_attendu_note : type ${rows[0].data_type} (attendu text)`);
  }
  if (rows[0].is_nullable !== 'YES') {
    anomalies.push('insc_editions.msg_paiement_attendu_note : NOT NULL (attendu NULL)');
  }
  return anomalies;
}

type EditionLue = {
  id: number;
  etape: string;
  msg_paiement_attendu: string | null;
  msg_cheque_info_1: string | null;
  msg_cheque_info_2: string | null;
};

/** Lecture seule : signale (sans bloquer) un texte déjà présent dans les messages existants. */
async function signalerDoublons(prisma: PrismaClient): Promise<void> {
  const editions = await prisma.$queryRawUnsafe<EditionLue[]>(
    `SELECT id, etape, msg_paiement_attendu, msg_cheque_info_1, msg_cheque_info_2
       FROM insc_editions WHERE annee = ?`,
    ANNEE_EDITION_CIBLE,
  );
  if (editions.length === 0) {
    console.log(`\nAucune édition ${ANNEE_EDITION_CIBLE} : rien à renseigner.`);
    return;
  }
  for (const e of editions) {
    console.log(`\nÉdition ${ANNEE_EDITION_CIBLE} (id ${e.id}, ${e.etape}) — messages paiement actuels :`);
    for (const champ of ['msg_paiement_attendu', 'msg_cheque_info_1', 'msg_cheque_info_2'] as const) {
      const valeur = e[champ];
      console.log(`  ${champ} : ${valeur ? JSON.stringify(valeur) : '(vide)'}`);
      if (valeur && INDICES_DOUBLON.some((r) => r.test(valeur))) {
        console.warn(`  ATTENTION : ${champ} semble déjà contenir la note (doublon possible, à voir avec Lionel).`);
      }
    }
  }
}

// Garde : importable par les tests (constantes) sans lancer le script.
if (require.main === module) runMain(async () => {
  const { prisma, target, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const migrationFile = path.join(MIGRATIONS_DIR, MSG_PAIEMENT_NOTE_MIGRATION, 'migration.sql');
    const statements = splitSqlStatements(fs.readFileSync(migrationFile, 'utf8'));
    assertInstructionsAdmises(statements);

    console.log(`\nMigration : ${MSG_PAIEMENT_NOTE_MIGRATION} (${statements.length} instruction(s), toutes dans la liste blanche)`);
    statements.forEach((s, i) => console.log(`  ${i + 1}. ${s.replace(/\s+/g, ' ').slice(0, 110)}`));

    await signalerDoublons(prisma);

    if (args.dryRun) {
      const anomalies = await verifierColonne(prisma);
      console.log(
        anomalies.length === 0
          ? '\n--dry-run : colonne déjà présente, aucune écriture effectuée.'
          : `\n--dry-run : aucune écriture effectuée. État actuel :\n${anomalies.map((a) => `  - ${a}`).join('\n')}`,
      );
      console.log(`Texte qui serait posé sur ${ANNEE_EDITION_CIBLE} (si NULL) :\n${TEXTE_NOTE_2027}`);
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

    const anomalies = await verifierColonne(prisma);
    for (const a of anomalies) console.error(`  ANOMALIE : ${a}`);
    if (anomalies.length > 0) {
      console.log('Résultat : ÉCHEC');
      return 1;
    }

    const lignes = await prisma.$executeRawUnsafe(
      `UPDATE insc_editions SET msg_paiement_attendu_note = ?
        WHERE annee = ? AND msg_paiement_attendu_note IS NULL`,
      TEXTE_NOTE_2027,
      ANNEE_EDITION_CIBLE,
    );
    console.log(
      lignes > 0
        ? `  Note posée sur ${lignes} édition(s) ${ANNEE_EDITION_CIBLE}.`
        : `  Note ${ANNEE_EDITION_CIBLE} déjà renseignée (ou édition absente) : inchangée.`,
    );
    console.log('Résultat : SUCCÈS');
    return 0;
  } finally {
    await prisma.$disconnect();
  }
});
