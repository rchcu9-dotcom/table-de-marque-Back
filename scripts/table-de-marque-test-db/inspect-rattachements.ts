// Diagnostic LECTURE SEULE (base de TEST) : rattachements match ↔ groupe (planning_match_groupes, ADR-008).
import { openGuardedClient, runMain } from './guard';
runMain(async () => {
  const { prisma } = await openGuardedClient(process.argv.slice(2));
  const q = (sql: string) => prisma.$queryRawUnsafe<any[]>(sql);
  const j = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x));
  try {
    console.log('par édition :', j(await q('SELECT edition_id, COUNT(*) n, MIN(created_at) d FROM planning_match_groupes GROUP BY edition_id')));
    console.log('dernière confirmation :', j(await q('SELECT id, edition_id, confirmed_at FROM planning_confirmations ORDER BY confirmed_at DESC, id DESC LIMIT 1')));
    console.log('jointure lecteur :', j(await q(`SELECT COUNT(*) n FROM planning_match_groupes pmg JOIN format_groupes g ON g.id = pmg.groupe_id JOIN format_phases p ON p.id = pmg.phase_id
      WHERE pmg.edition_id = (SELECT pc.edition_id FROM planning_confirmations pc ORDER BY pc.confirmed_at DESC, pc.id DESC LIMIT 1)`)));
  } finally { await prisma.$disconnect(); }
});
