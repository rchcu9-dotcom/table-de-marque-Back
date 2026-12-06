// Diagnostic LECTURE SEULE (base de TEST) : ce que la page Tournoi 5v5 recevra une fois le
// planning publié (spec tournoi-5v5-selon-formule-sportive). Construit la structure publique
// comme si affichagePlanningPublic=true (sans rien écrire), lit les matchs comme GET /matches
// (sans cache) et applique le prédicat front estModeGraphe (front/src/utils/tableau5v5.ts).
//
// Usage (depuis back/, après `pnpm run build`) :
//   npx tsx scripts/table-de-marque-test-db/diagnostic-page-5v5.ts --target=rchcu11_tournoi_test
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { openGuardedClient, runMain } from './guard';

runMain(async () => {
  const { prisma: garde } = await openGuardedClient(process.argv.slice(2));
  await garde.$disconnect();
  process.env.CACHE_WARMUP_ENABLED = 'false';
  const { AppModule } = await import('../../dist/app.module');
  const { EditionResolverService } = await import('../../dist/inscription/application/shared/edition-resolver.service');
  const { TOURNOI_PUBLIC_READER } = await import('../../dist/planning/domain/repositories/tournoi-public.reader');
  const { construireStructure } = await import('../../dist/planning/domain/structure/structure-tournoi');
  const { MATCH_REPOSITORY } = await import('../../dist/domain/match/repositories/match.repository');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const edition = await app.get(EditionResolverService).getEditionActive();
    console.log(`Édition active publique : ${edition.id} (${edition.etape}, publié=${edition.affichagePlanningPublic})`);
    const donnees = await app.get(TOURNOI_PUBLIC_READER).lireStructure(edition.id);
    const s = construireStructure({
      edition: {
        id: edition.id,
        etape: edition.etape,
        affichagePlanningPublic: true, // simulation de la publication
        dureeMatchPouleMin: edition.dureeMatchPouleMin,
        dureeMatchFinalMin: edition.dureeMatchFinalMin,
      },
      ...donnees,
    });
    console.log(`Jours : ${s.jours.map((j: any) => `${j.code} ${j.libelle}`).join(', ')}`);
    console.log(`Compétitions : ${JSON.stringify(s.competitions)}`);
    const groupes = new Set<number>();
    for (const p of s.phases as any[]) {
      console.log(`Phase « ${p.nom} » (id ${p.id}) jours=${JSON.stringify(p.jours)}`);
      for (const g of p.groupes) {
        groupes.add(g.id);
        console.log(`   groupe ${g.id} « ${g.nom} » nature=${g.nature} formule=${g.formule} places=${g.nbPlaces} ${g.placeMin ?? '-'}–${g.placeMax ?? '-'} code=${g.code}`);
      }
    }

    const matches = (await app.get(MATCH_REPOSITORY).findAll()) as any[];
    const m5 = matches.filter((m) => m.competitionType !== '3v3' && m.competitionType !== 'challenge');
    const rattaches = m5.filter((m) => m.groupeId != null && groupes.has(m.groupeId));
    console.log(`Matchs : ${matches.length} au total, ${m5.length} hors 3v3/challenge, ${rattaches.length} rattachés à un groupe de la structure`);
    const sansGroupe = m5.filter((m) => m.groupeId == null);
    if (sansGroupe.length) console.log(`   sans groupe : ${sansGroupe.map((m) => `${m.numMatch ?? m.id}:${m.team1?.name ?? m.equipe1 ?? '?'}`).join(', ')}`);
    const parGroupe: Record<string, number> = {};
    for (const m of rattaches) parGroupe[m.groupeNom ?? m.groupeId] = (parGroupe[m.groupeNom ?? m.groupeId] ?? 0) + 1;
    console.log(`   par groupe : ${JSON.stringify(parGroupe)}`);
    console.log(`   surface(s) : ${JSON.stringify([...new Set(m5.map((m) => m.surface ?? m.rink))])}, types : ${JSON.stringify([...new Set(m5.map((m) => m.competitionType))])}`);
    const graphe = groupes.size > 0 && rattaches.length > 0;
    console.log(`=> Mode de la page 5v5 après publication : ${graphe ? 'GRAPHE (formule sportive)' : 'REPLI legacy 2026'}`);
  } finally {
    await app.close();
  }
  return 0;
});
