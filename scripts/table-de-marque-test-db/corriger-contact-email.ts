// Base de TEST uniquement (garde-fou ADR-002) : remplace l'adresse de contact
// tournoi@cormorans.net par tournoi@lescormorans.com partout dans la base.
// L'adresse n'est écrite en dur nulle part dans le code : elle vit en données
// (insc_editions.contact_email, saisie dans l'admin). Le script parcourt toutes les
// colonnes texte de la base (information_schema) pour attraper aussi une éventuelle
// mention dans un message ou un article. Idempotent.
//
//   pnpm exec tsx scripts/table-de-marque-test-db/corriger-contact-email.ts --target=rchcu11_tournoi_test [--dry-run]
import { openGuardedClient, runMain } from './guard';

export const ANCIEN_CONTACT = 'tournoi@cormorans.net';
export const NOUVEAU_CONTACT = 'tournoi@lescormorans.com';

const TYPES_TEXTE = ['char', 'varchar', 'tinytext', 'text', 'mediumtext', 'longtext'];

/** Échappe un identifiant MySQL (table ou colonne). */
function ident(nom: string): string {
  return '`' + nom.replace(/`/g, '``') + '`';
}

runMain(async () => {
  const { prisma, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const colonnes = await prisma.$queryRawUnsafe<{ t: string; c: string }[]>(
      `SELECT TABLE_NAME AS t, COLUMN_NAME AS c
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND DATA_TYPE IN (${TYPES_TEXTE.map(() => '?').join(', ')})
        ORDER BY TABLE_NAME, COLUMN_NAME`,
      ...TYPES_TEXTE,
    );
    const motif = `%${ANCIEN_CONTACT}%`;
    let total = 0;
    for (const { t, c } of colonnes) {
      const rows = await prisma.$queryRawUnsafe<{ n: bigint | number }[]>(
        `SELECT COUNT(*) AS n FROM ${ident(t)} WHERE ${ident(c)} LIKE ?`,
        motif,
      );
      const n = Number(rows[0]?.n ?? 0);
      if (n === 0) continue;
      total += n;
      if (args.dryRun) {
        console.log(`[dry-run] ${t}.${c} : ${n} ligne(s) à corriger`);
        continue;
      }
      const maj = await prisma.$executeRawUnsafe(
        `UPDATE ${ident(t)} SET ${ident(c)} = REPLACE(${ident(c)}, ?, ?) WHERE ${ident(c)} LIKE ?`,
        ANCIEN_CONTACT,
        NOUVEAU_CONTACT,
        motif,
      );
      console.log(`${t}.${c} : ${maj} ligne(s) corrigée(s)`);
    }
    console.log(
      total === 0
        ? `Aucune occurrence de ${ANCIEN_CONTACT} : déjà à jour.`
        : `${total} ligne(s) ${args.dryRun ? 'à corriger' : 'corrigée(s)'} → ${NOUVEAU_CONTACT}`,
    );
  } finally {
    await prisma.$disconnect();
  }
});
