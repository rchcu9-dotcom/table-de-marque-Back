// Diagnostic EN LECTURE SEULE : pré-conditions de la synchronisation dossiers → ta_joueurs
// (SynchroniserEquipesUseCase.executerRejouable). Aucune écriture.
//
// Usage : npx tsx scripts/table-de-marque-test-db/inspect-synchro-joueurs.ts --target=rchcu11_tournoi_test
import { openGuardedClient, runMain } from './guard';

const j = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x));

runMain(async () => {
  const { prisma } = await openGuardedClient(process.argv.slice(2));
  const q = <T = Record<string, unknown>>(sql: string, ...p: unknown[]) =>
    prisma.$queryRawUnsafe<T[]>(sql, ...p);
  try {
    console.log('éditions : ' + j(await q(`SELECT id, annee, etape, est_active FROM insc_editions ORDER BY id`).catch(() => q(`SELECT id, annee, etape FROM insc_editions ORDER BY id`))));
    console.log('bascules : ' + j(await q(`SELECT id, edition_id, edition_sortante_id, statut, terminee_at, abandonnee_at FROM planning_bascules_saison ORDER BY id`)));
    console.log('ta_joueurs : ' + j(await q(`SELECT COUNT(*) n FROM ta_joueurs`)));
  } finally {
    await prisma.$disconnect();
  }
});
