// Simulation de planning À BLANC sur la base de TEST : même use case que
// POST /planning/:editionId/simuler, câblé à la main, sans HTTP ni écriture
// (le résultat reste en mémoire). Option --tours=4,1 : nb de tours saisis par
// jour pour la Phase 1, appliqué EN MÉMOIRE seulement (aperçu avant UPDATE).
//
// Usage : npx tsx scripts/table-de-marque-test-db/dry-run-simulateur-planning.ts \
//           --target=rchcu11_tournoi_test --edition=2 [--tours=4,1] \
//           [--set=surfacageTousLesNMatchs:4,surfacageAvantFinale:true,delaiClotureClassementMin:43]
import 'reflect-metadata';
import { openGuardedClient, runMain } from './guard';
import { SimulerPlanningUseCase } from '../../src/planning/application/use-cases/simuler-planning.usecase';
import { GetParametresSportifsUseCase } from '../../src/planning/application/use-cases/get-parametres-sportifs.usecase';
import { GetActivitesCatalogueUseCase } from '../../src/planning/application/use-cases/activite-catalogue/get-activites-catalogue.usecase';
import { GetFormatGrapheUseCase } from '../../src/planning/application/use-cases/format-graphe/get-format-graphe.usecase';
import { EquipesSimulationService } from '../../src/planning/application/services/equipes-simulation.service';
import { GenerationMatchsService } from '../../src/planning/application/services/generation-matchs.service';
import { GenerationMatchsGrapheService } from '../../src/planning/application/services/generation-matchs-graphe.service';
import { FormatGrapheValidationService } from '../../src/planning/application/services/format-graphe-validation.service';
import { FormatPresetGeneratorService } from '../../src/planning/application/services/format-preset-generator.service';
import { PlacementActivitesService } from '../../src/planning/application/services/placement-activites.service';
import { VerificationPlanningService } from '../../src/planning/application/services/verification-planning.service';
import { PlanningSimulationCacheService } from '../../src/planning/application/services/planning-simulation-cache.service';
import { PrismaInscriptionEditionJourRepository } from '../../src/planning/infrastructure/persistence/prisma-inscription-edition-jour.repository';
import { PrismaCreneauActiviteRepository } from '../../src/planning/infrastructure/persistence/prisma-creneau-activite.repository';
import { PrismaFormatGrapheRepository } from '../../src/planning/infrastructure/persistence/prisma-format-graphe.repository';
import { PrismaActiviteCatalogueRepository } from '../../src/planning/infrastructure/persistence/prisma-activite-catalogue.repository';

const hm = (d: Date) =>
  d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

runMain(async () => {
  const argv = process.argv.slice(2);
  const { prisma } = await openGuardedClient(argv.filter((a) => a.startsWith('--target=')));
  const editionId = Number(argv.find((a) => a.startsWith('--edition='))?.split('=')[1] ?? 2);
  const tours = argv
    .find((a) => a.startsWith('--tours='))
    ?.split('=')[1]
    .split(',')
    .map(Number);
  try {
    // Les services Prisma sont des sous-classes de PrismaClient : le client gardé les remplace.
    const p = prisma as never;
    const params = new GetParametresSportifsUseCase(p);
    // --set=cle:valeur,... : surcharge EN MÉMOIRE des paramètres sportifs (aperçu avant UPDATE).
    const surcharges = Object.fromEntries(
      (argv.find((a) => a.startsWith('--set='))?.slice(6).split(',') ?? [])
        .filter(Boolean)
        .map((kv) => kv.split(':'))
        .map(([k, v]) => [k, v === 'true' ? true : v === 'false' ? false : v === 'null' ? null : Number(v)]),
    );
    if (Object.keys(surcharges).length) {
      console.log('(aperçu en mémoire) paramètres : ' + JSON.stringify(surcharges));
      const lire = params.execute.bind(params);
      params.execute = async (id: number) => Object.assign(await lire(id), surcharges);
    }
    const repoGraphe = new PrismaFormatGrapheRepository(p);
    const getGraphe = new GetFormatGrapheUseCase(repoGraphe, params, new FormatPresetGeneratorService());
    // Garde-fou : jamais de génération de preset (écriture) depuis ce script.
    const getGrapheLectureSeule = {
      execute: async (id: number) => {
        const g = await repoGraphe.getGraphe(id);
        if (g.phases.length === 0) throw new Error(`Édition ${id} sans format : GetFormatGraphe écrirait un preset, arrêt.`);
        if (tours) {
          const phase1 = [...g.phases].sort((a, b) => a.ordre - b.ordre)[0];
          phase1.jours.forEach((jr, i) => ((jr as { nbTours: number | null }).nbTours = tours[i] ?? null));
          console.log(`(aperçu en mémoire) Phase « ${phase1.nom} » : tours par jour = ${tours.join(' + ')}`);
        }
        return g;
      },
    } as unknown as GetFormatGrapheUseCase;
    void getGraphe;
    const repoCatalogue = new PrismaActiviteCatalogueRepository(p);
    if ((await repoCatalogue.findByEdition(editionId)).length === 0)
      throw new Error(`Édition ${editionId} sans catalogue d'activités : le use case l'amorcerait (écriture), arrêt.`);

    const usecase = new SimulerPlanningUseCase(
      p,
      new PrismaInscriptionEditionJourRepository(p),
      new PrismaCreneauActiviteRepository(p),
      params,
      new GetActivitesCatalogueUseCase(repoCatalogue),
      new EquipesSimulationService(p),
      new GenerationMatchsService(),
      new PlacementActivitesService(),
      new VerificationPlanningService(),
      new PlanningSimulationCacheService(),
      getGrapheLectureSeule,
      new GenerationMatchsGrapheService(),
      new FormatGrapheValidationService(),
    );
    const r = await usecase.execute(editionId, {});
    console.log(`\nÉdition ${editionId} : ${r.matches.length} matchs, ${r.surfacages.length} surfaçages, ${r.activites.length} activités`);
    console.log('mode : ' + JSON.stringify(r.mode));
    console.log(`score : ${JSON.stringify(r.score)}`);
    console.log('équipes : ' + r.equipes.map((e) => `${e.nom} [${e.ref}]`).join(', '));
    const parJour = new Map<number, typeof r.matches>();
    for (const m of r.matches) parJour.set(m.jour, [...(parJour.get(m.jour) ?? []), m]);
    for (const [jour, ms] of [...parJour].sort((a, b) => a[0] - b[0])) {
      const tri = [...ms].sort((a, b) => +a.dateHeure - +b.dateHeure);
      const fin = new Date(+tri[tri.length - 1].dateHeure + tri[tri.length - 1].dureeMin * 60000);
      console.log(`  J${jour} : ${ms.length} matchs, ${hm(tri[0].dateHeure)} → ${hm(fin)}`);
      for (const m of tri)
        console.log(`     #${m.numMatch} ${hm(m.dateHeure)} ${m.phase} ${m.poule ?? ''} ${m.equipe1Nom} – ${m.equipe2Nom}`);
    }
    console.log(`\nviolations (${r.violations.length}) :`);
    for (const v of r.violations) console.log('  - ' + v);
  } finally {
    await prisma.$disconnect();
  }
});
