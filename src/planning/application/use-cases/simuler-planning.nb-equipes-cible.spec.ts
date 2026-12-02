/**
 * SimulerPlanningUseCase × « Nb équipes cible » : avec un format de compétition
 * (graphe), l'effectif est fixé par les places de la Phase 1. Une cible
 * différente ne peut pas s'appliquer : elle est signalée dans
 * mode.nbEquipesCibleIgnore au lieu d'être ignorée en silence.
 */
import { SimulerPlanningUseCase } from './simuler-planning.usecase';
import { GetActivitesCatalogueUseCase } from './activite-catalogue/get-activites-catalogue.usecase';
import { GenerationMatchsService } from '../services/generation-matchs.service';
import { GenerationMatchsGrapheService } from '../services/generation-matchs-graphe.service';
import { FormatGrapheValidationService } from '../services/format-graphe-validation.service';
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

const J1 = makeJour({ id: 1, numeroJour: 1 });

/** Une poule de 4 places ALIAS sur J1. */
function grapheQuatrePlaces(): FormatGraphe {
  return new FormatGraphe(
    1,
    [new FormatPhase(1, 1, 'Poule', 1, [1])],
    [
      new FormatGroupe(
        10,
        1,
        'Poule A',
        1,
        [1, 2, 3, 4].map(
          (p) => new FormatPlace(p, 10, p, 'ALIAS', `P${p}`, null),
        ),
      ),
    ],
    [1, 2, 3, 4].map(
      (p) => new FormatLien(100 + p, 10, p, 'ELIMINE', null, null),
    ),
    false,
    null,
  );
}

function makeUseCase(graphe: FormatGraphe | null) {
  const resoudre = jest.fn().mockResolvedValue({
    equipes: makeEquipesReelles(4),
    nbFictif: 0,
    affectationParPlace: new Map(),
    nbNonSynchronisees: 0,
  });
  const useCase = new SimulerPlanningUseCase(
    {
      taMatch: {
        aggregate: jest.fn().mockResolvedValue({ _max: { numMatch: null } }),
      },
    } as any,
    { findByEdition: jest.fn().mockResolvedValue([J1]) } as any,
    { findLibresByEdition: jest.fn().mockResolvedValue([]) } as any,
    {
      execute: jest
        .fn()
        .mockResolvedValue(
          makeParametresSportifs({ nbPatinoires: 1, nbPlacesMax: 4 }),
        ),
    } as any,
    new GetActivitesCatalogueUseCase({
      findByEdition: jest
        .fn()
        .mockResolvedValue([
          makeActiviteCatalogue({ id: 10, label: 'Repas' }),
          makeActiviteCatalogue({ id: 20, label: 'Challenge' }),
        ]),
    } as any),
    { resoudre } as any,
    new GenerationMatchsService(),
    new PlacementActivitesService(),
    new VerificationPlanningService(),
    new PlanningSimulationCacheService(),
    { execute: jest.fn().mockResolvedValue(graphe) } as any,
    new GenerationMatchsGrapheService(),
    new FormatGrapheValidationService(),
  );
  return { useCase, resoudre };
}

describe('SimulerPlanningUseCase — nb équipes cible', () => {
  it('avec un graphe, signale une cible différente du nombre de places de la Phase 1', async () => {
    const { useCase } = makeUseCase(grapheQuatrePlaces());
    const result = await useCase.execute(1, { nbEquipesCible: 8 });
    expect(result.mode.nbEquipesCibleIgnore).toEqual({
      demande: 8,
      nbPlacesFormat: 4,
    });
    expect(result.equipes).toHaveLength(4);
  });

  it('avec un graphe, ne signale rien si la cible égale le nombre de places', async () => {
    const { useCase } = makeUseCase(grapheQuatrePlaces());
    const result = await useCase.execute(1, { nbEquipesCible: 4 });
    expect(result.mode.nbEquipesCibleIgnore).toBeUndefined();
  });

  it('avec un graphe, ne signale rien sans cible saisie', async () => {
    const { useCase } = makeUseCase(grapheQuatrePlaces());
    const result = await useCase.execute(1, {});
    expect(result.mode.nbEquipesCibleIgnore).toBeUndefined();
  });

  it('sans graphe (moteur legacy), transmet la cible à la résolution des équipes sans rien signaler', async () => {
    const { useCase, resoudre } = makeUseCase(
      new FormatGraphe(1, [], [], [], false, null),
    );
    const result = await useCase.execute(1, { nbEquipesCible: 8 });
    expect(resoudre).toHaveBeenCalledWith(1, 8, null);
    expect(result.mode.nbEquipesCibleIgnore).toBeUndefined();
  });
});
