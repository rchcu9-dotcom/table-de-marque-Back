/**
 * SimulerPlanningUseCase × phase de poule sur plusieurs jours (spec planning-
 * phase-sur-plusieurs-jours, P6 et critère 3) : une somme de tours incohérente
 * est refusée en 400 (et non en 500), sans génération ; une saisie cohérente
 * répartit les matchs de poule sans duplication.
 */
import { BadRequestException } from '@nestjs/common';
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
import {
  FormatPhase,
  FormatPhaseJour,
} from '../../domain/entities/format/format-phase.entity';
import { FormatPlace } from '../../domain/entities/format/format-place.entity';
import { FormatLien } from '../../domain/entities/format/format-lien.entity';
import {
  makeActiviteCatalogue,
  makeEquipesReelles,
  makeJour,
  makeParametresSportifs,
} from '../services/__fixtures__/planning.fixtures';

const J1 = makeJour({ id: 1, numeroJour: 1 });
const J2 = makeJour({
  id: 2,
  numeroJour: 2,
  date: new Date('2026-05-24T00:00:00.000Z'),
  heureDebut: new Date('2026-05-24T08:00:00.000Z'),
  heureFin: new Date('2026-05-24T18:00:00.000Z'),
});

/** Poule de 4 (3 tours) sur J1 et J2, puis finale sur J2. */
function graphe(joursPoule: FormatPhaseJour[]): FormatGraphe {
  return new FormatGraphe(
    1,
    [
      new FormatPhase(
        1,
        1,
        'Poule',
        1,
        joursPoule.map((j) => j.editionJourId),
        joursPoule,
      ),
      new FormatPhase(2, 1, 'Finale', 2, [2]),
    ],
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
      new FormatGroupe(20, 2, 'Finale', 1, [
        new FormatPlace(21, 20, 1, 'LIEE', null, 101),
        new FormatPlace(22, 20, 2, 'LIEE', null, 102),
      ]),
    ],
    [
      new FormatLien(101, 10, 1, 'LIE', 20, 21),
      new FormatLien(102, 10, 2, 'LIE', 20, 22),
      new FormatLien(103, 10, 3, 'ELIMINE', null, null),
      new FormatLien(104, 10, 4, 'ELIMINE', null, null),
      new FormatLien(201, 20, 1, 'ELIMINE', null, null),
      new FormatLien(202, 20, 2, 'ELIMINE', null, null),
    ],
    false,
    null,
  );
}

function makeUseCase(g: FormatGraphe) {
  const generationGraphe = new GenerationMatchsGrapheService();
  const validation = new FormatGrapheValidationService();
  jest.spyOn(generationGraphe, 'genere');
  jest.spyOn(validation, 'validerActivable');
  const useCase = new SimulerPlanningUseCase(
    {
      taMatch: {
        aggregate: jest.fn().mockResolvedValue({ _max: { numMatch: null } }),
      },
    } as any,
    { findByEdition: jest.fn().mockResolvedValue([J1, J2]) } as any,
    { findLibresByEdition: jest.fn().mockResolvedValue([]) } as any,
    {
      execute: jest
        .fn()
        .mockResolvedValue(makeParametresSportifs({ nbPatinoires: 1 })),
    } as any,
    new GetActivitesCatalogueUseCase({
      findByEdition: jest
        .fn()
        .mockResolvedValue([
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
    new VerificationPlanningService(),
    new PlanningSimulationCacheService(),
    { execute: jest.fn().mockResolvedValue(g) } as any,
    generationGraphe,
    validation,
  );
  return { useCase, generationGraphe, validation };
}

describe('SimulerPlanningUseCase — phase de poule sur plusieurs jours', () => {
  it('critère 3 : somme des tours incohérente → BadRequestException (400) avec le message de validation, sans génération', async () => {
    const { useCase, generationGraphe } = makeUseCase(
      graphe([
        { editionJourId: 1, nbTours: 2 },
        { editionJourId: 2, nbTours: 2 },
      ]),
    );
    const promesse = useCase.execute(1, {});
    await expect(promesse).rejects.toBeInstanceOf(BadRequestException);
    await expect(promesse).rejects.toThrow(
      'Phase "Poule" : 4 tours saisis (J1 = 2, J2 = 2) pour 3 tours de poule (Poule A : 4 équipes → 3 tours)',
    );
    expect(generationGraphe.genere).not.toHaveBeenCalled();
  });

  it('les jours de l’édition sont transmis à la validation (noms J1, J2)', async () => {
    const { useCase, validation } = makeUseCase(
      graphe([
        { editionJourId: 1, nbTours: 2 },
        { editionJourId: 2, nbTours: 1 },
      ]),
    );
    await useCase.execute(1, {});
    expect(validation.validerActivable).toHaveBeenCalledWith(
      expect.any(FormatGraphe),
      [J1, J2],
    );
  });

  it('J1 = 2, J2 = 1 : 6 matchs de poule (4 le J1, 2 le J2), finale le J2', async () => {
    const { useCase } = makeUseCase(
      graphe([
        { editionJourId: 1, nbTours: 2 },
        { editionJourId: 2, nbTours: 1 },
      ]),
    );
    const result = await useCase.execute(1, {});
    const poule = result.matches.filter((m) => m.groupeId === 10);
    expect(poule).toHaveLength(6);
    expect(poule.filter((m) => m.jour === 1)).toHaveLength(4);
    expect(poule.filter((m) => m.jour === 2)).toHaveLength(2);
    const finale = result.matches.filter((m) => m.groupeId === 20);
    expect(finale.map((m) => m.jour)).toEqual([2]);
  });
});
