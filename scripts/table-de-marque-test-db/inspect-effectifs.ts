// Diagnostic EN LECTURE SEULE : état des effectifs (dossiers d'inscription + ta_joueurs)
// sur la base de TEST. Aucune écriture.
//
// Usage : npx tsx scripts/table-de-marque-test-db/inspect-effectifs.ts --target=rchcu11_tournoi_test
import { openGuardedClient, runMain } from './guard';

const j = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x));

runMain(async () => {
  const { prisma } = await openGuardedClient(process.argv.slice(2));
  const q = <T = Record<string, unknown>>(sql: string, ...p: unknown[]) =>
    prisma.$queryRawUnsafe<T[]>(sql, ...p);
  try {
    console.log('\n== Éditions ==');
    for (const e of await q(`SELECT id, nom, annee, etape FROM insc_editions ORDER BY id`)) console.log('  ' + j(e));
    console.log('\n== Années d\'âge par édition ==');
    console.log('  ' + j(await q(`SELECT edition_id, GROUP_CONCAT(annee ORDER BY annee) annees FROM insc_edition_annees_age GROUP BY edition_id`)));
    console.log('\n== Inscriptions par édition / statut, avec dossier & joueurs ==');
    for (const r of await q(
      `SELECT i.edition_id, i.statut, COUNT(DISTINCT i.id) n, COUNT(DISTINCT d.id) dossiers, COUNT(jd.id) joueurs,
              SUM(i.equipe_ref_id IS NULL) sans_ref
         FROM insc_inscriptions i
         LEFT JOIN insc_dossiers d ON d.inscription_id = i.id
         LEFT JOIN insc_joueurs_dossier jd ON jd.dossier_id = d.id
        GROUP BY i.edition_id, i.statut ORDER BY i.edition_id, i.statut`,
    ))
      console.log('  ' + j(r));
    console.log('\n== ta_equipes ==');
    for (const r of await q(
      `SELECT t.ID, t.EQUIPE, t.EQUIPE_REF_ID,
              (SELECT COUNT(*) FROM ta_joueurs tj WHERE tj.EQUIPE_ID = t.ID) ta_joueurs,
              (SELECT GROUP_CONCAT(CONCAT(i.edition_id,':',i.statut,':',
                 (SELECT COUNT(*) FROM insc_dossiers d JOIN insc_joueurs_dossier jd ON jd.dossier_id=d.id WHERE d.inscription_id=i.id)))
                 FROM insc_inscriptions i WHERE i.equipe_ref_id = t.EQUIPE_REF_ID) inscriptions
         FROM ta_equipes t ORDER BY t.ID`,
    ))
      console.log('  ' + j(r));
    console.log('\n== ta_joueurs : postes ==');
    console.log('  ' + j(await q(`SELECT POSITION, COUNT(*) n FROM ta_joueurs GROUP BY POSITION`)));
    console.log('  exemple : ' + j(await q(`SELECT * FROM ta_joueurs LIMIT 2`)));
    console.log('\n== insc_joueurs_dossier : postes ==');
    console.log('  ' + j(await q(`SELECT poste, COUNT(*) n FROM insc_joueurs_dossier GROUP BY poste`)));
    console.log('  exemple : ' + j(await q(`SELECT * FROM insc_joueurs_dossier LIMIT 2`)));
    console.log('\n== Références FK vers insc_joueurs_dossier ==');
    console.log('  buts : ' + j(await q(`SELECT COUNT(*) n FROM match_buts`)) + ' pénalités : ' + j(await q(`SELECT COUNT(*) n FROM match_penalites`)));
  } finally {
    await prisma.$disconnect();
  }
});
