/**
 * SimulerPlanningUseCase × ordonnancement sur la patinoire (spec planning-
 * ordonnancement-patinoire-et-surfacage, O13 et §3) : paramètres transmis au
 * moteur graphe, surfaçages dans le résultat, entrées de la vérification.
 */
import { SimulerPlanningUseCase } from './simuler-planning.usecase';
import { GetActivitesCatalogueUseCase } from './activite-catalogue/get-activites-catalogue.usecase';
import { GenerationMatchsService } from '../services/generation-matchs.service';
import { GenerationMatchsGrapheService } from '../services/generation-matchs-graphe.service';
import { PlacementActivitesService } from '../services/placement-activites.service';
import { VerificationPlanningService } from '../services/verification-planning.service';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import { FormatGroupe } from '../../domain/entities/format/format-groupe.entity';
import { FormatPhase } from '../../domain/entities/format/format-phase.entity';
import { FormatPlace } from '../../domain/entities/format/format-place.entity';
import { FormatLien } from '../../domain/entities/format/format-lien.entity';
import {
  makeActiviteCatalogue,
  makeEquipesReelles,
  makeJour,
  makeParametresSportifs,
} from '../services/__fixtures__/planning.fixtures';

const JOUR = makeJour({ id: 1, numeroJour: 1 });

/** Poule de 4 (groupe 10) puis finale à 2 places (groupe 20) alimentée par ses 2 premiers. */
function graphe(): FormatGraphe {
  return new FormatGraphe(
    1,
    [new FormatPhase(1, 1, 'Poule', 1, [1]), new FormatPhase(2, 1, 'Finale', 2, [1])],
    [
      new FormatGroupe(10, 1, 'Poule A', 1, [1, 2, 3, 4].map((p) => new FormatPlace(p, 10, p, 'ALIAS', `P${p}`, null))),
      new FormatGroupe(20, 2, 'Finale', 1, [
        new FormatPlace(21, 20, 1, 'LIEE', null, 101),
        new FormatPlace(22, 20, 2, 'LIEE', null, 102),
      ]),
    ],
    [new FormatLien(101, 10, 1, 'LIE', 20, 21), new FormatLien(102, 10, 2, 'LIE', 20, 22)],
    false,
    null,
  );
}

function makeUseCase(parametres = makeParametresSportifs()) {
  const generationGraphe = new GenerationMatchsGrapheService();
  const verification = new VerificationPlanningService();
  jest.spyOn(generationGraphe, 'genere');
  jest.spyOn(verification, 'verifierDetail');
  const useCase = new SimulerPlanningUseCase(
    {
      taMatch: { aggregate: jest.fn().mockResolvedValue({ _max: { numMatch: null } }) },
    } as any,
    { findByEdition: jest.fn().mockResolvedValue([JOUR]) } as any,
    { findLibresByEdition: jest.fn().mockResolvedValue([]) } as any,
    { execute: jest.fn().mockResolvedValue(parametres) } as any,
    new GetActivitesCatalogueUseCase({
      findByEdition: jest.fn().mockResolvedValue([
        makeActiviteCatalogue({ id: 10, label: 'Repas' }),
        makeActiviteCatalogue({ id: 20, label: 'Challenge' }),
      ]),
    } as any),
    {
      resoudre: jest.fn().mockResolvedValue({
        equipes: makeEquipesReelles(4),
        nbFictif: 0,
        affectationParPlace: undefined,
        nbNonSynchronisees: 0,
      }),
    } as any,
    new GenerationMatchsService(),
    new PlacementActivitesService(),
    verification,
    new PlanningSimulationCacheService(),
    { execute: jest.fn().mockResolvedValue(graphe()) } as any,
    generationGraphe,
    { validerActivable: jest.fn().mockReturnValue({ valide: true, erreurs: [] }) } as any,
  );
  return { useCase, generationGraphe, verification };
}

describe('SimulerPlanningUseCase — ordonnancement sur la patinoire', () => {
  it('transmet N, le surfaçage avant finale et le délai de clôture au moteur graphe', async () => {
    const { useCase, generationGraphe } = makeUseCase(
      makeParametresSportifs({ nbPatinoires: 1, surfacageTousLesNMatchs: 4, surfacageAvantFinale: true, delaiClotureClassementMin: 43 }),
    );
    await useCase.execute(1, {});
    expect(generationGraphe.genere).toHaveBeenCalledWith(
      expect.objectContaining({
        surfacageTousLesNMatchs: 4,
        surfacageAvantFinale: true,
        delaiClotureClassementMin: 43,
        nbPatinoires: 1,
      }),
    );
  });

  it('§3 : les surfaçages figurent dans le résultat (liste dédiée, mise en cache)', async () => {
    const { useCase } = makeUseCase(
      makeParametresSportifs({ nbPatinoires: 1, surfacageTousLesNMatchs: 4, surfacageAvantFinale: true }),
    );
    const result = await useCase.execute(1, {});
    expect(result.matches).toHaveLength(7); // 6 de poule + finale
    // Bloc de 4 après le 4e match, puis forcé avant la finale (bloc de 2 non plein).
    expect(result.surfacages.map((s) => s.motif)).toEqual(['BLOC', 'AVANT_FINALE']);
    // Numéros uniques entre matchs et surfaçages (même séquence 5v5).
    const numeros = [...result.matches.map((m) => m.numMatch), ...result.surfacages.map((s) => s.numMatch)];
    expect(new Set(numeros).size).toBe(numeros.length);
  });

  it('vérification : noms des groupes du graphe transmis (spec planning-violations-2, M7)', async () => {
    const { useCase, verification } = makeUseCase(makeParametresSportifs({ nbPatinoires: 1 }));
    await useCase.execute(1, {});
    const input = (verification.verifierDetail as jest.Mock).mock.calls[0][0];
    expect(input.nomsGroupes).toEqual(
      new Map([
        [10, 'Poule A'],
        [20, 'Finale'],
      ]),
    );
  });

  it('vérification : surfaçages, délai de clôture et groupes « poule » (> 2 places) transmis', async () => {
    const { useCase, verification } = makeUseCase(
      makeParametresSportifs({ nbPatinoires: 1, surfacageTousLesNMatchs: 4, delaiClotureClassementMin: 43 }),
    );
    const result = await useCase.execute(1, {});
    expect(verification.verifierDetail).toHaveBeenCalledWith(
      expect.objectContaining({
        surfacages: result.surfacages,
        delaiClotureClassementMin: 43,
        groupesPoule: new Set([10]),
      }),
    );
    // L'ordonnancement respecte lui-même la règle : aucune violation de dépendance ni de patinoire.
    expect(result.violations.filter((v) => /clôture|patinoire \d/.test(v))).toEqual([]);
  });

  it('O13 : N absent → signalé en paramètre par défaut ; N saisi → non signalé', async () => {
    const sansN = await makeUseCase(makeParametresSportifs({ nbPatinoires: 1 })).useCase.execute(1, {});
    expect(sansN.mode.parametresParDefautUtilises).toContain('surfacageTousLesNMatchs (surfaçage après chaque match)');
    const avecN = await makeUseCase(makeParametresSportifs({ nbPatinoires: 1, surfacageTousLesNMatchs: 4 })).useCase.execute(1, {});
    expect(avecN.mode.parametresParDefautUtilises.some((p) => p.startsWith('surfacageTousLesNMatchs'))).toBe(false);
  });
});
