import { ConflictException } from '@nestjs/common';
import {
  dependanceEspionne,
  verrouAutorise,
  verrouRefuse,
} from '../../../../../test/support/edition-verrou.mock';
import { AffecterEquipePlaceUseCase } from './affecter-equipe-place.usecase';
import { AffectationValidationService } from '../../services/affectation-validation.service';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import { makeGraphe2027 } from '../../services/__fixtures__/planning.fixtures';

function setup(graphe = makeGraphe2027(), verrou = verrouAutorise()) {
  const repo = {
    getGraphe: jest.fn().mockResolvedValue(graphe),
    affecterEquipe: jest
      .fn()
      .mockImplementation((placeId: number) =>
        Promise.resolve({ id: placeId }),
      ),
  };
  const prisma = {
    inscEquipeReferentiel: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: any) =>
          Promise.resolve((where.id.in as number[]).map((id) => ({ id }))),
        ),
    },
  };
  const cache = {
    clear: jest.fn(),
  } as unknown as PlanningSimulationCacheService;
  const useCase = new AffecterEquipePlaceUseCase(
    repo as any,
    new AffectationValidationService(prisma as any),
    cache,
    verrou as any,
  );
  return { useCase, repo, cache, verrou };
}

describe('AffecterEquipePlaceUseCase', () => {
  it('affecte une équipe du référentiel, puis vide le cache de simulation', async () => {
    const { useCase, repo, cache } = setup();
    await useCase.execute(2, 104, { equipeRefId: 4 });
    expect(repo.affecterEquipe).toHaveBeenCalledWith(104, {
      placeId: 104,
      type: 'REFERENTIEL',
      equipeRefId: 4,
    });
    expect(cache.clear).toHaveBeenCalledWith(2);
  });

  it('affecte une équipe libre', async () => {
    const { useCase, repo } = setup();
    await useCase.execute(2, 104, { equipeLibelle: ' Invités ' });
    expect(repo.affecterEquipe).toHaveBeenCalledWith(104, {
      placeId: 104,
      type: 'LIBRE',
      equipeLibelle: 'Invités',
    });
  });

  it('corps vide : libère la place', async () => {
    const { useCase, repo } = setup(makeGraphe2027(new Map([[104, 4]])));
    await useCase.execute(2, 104, {});
    expect(repo.affecterEquipe).toHaveBeenCalledWith(104, null);
  });

  it('réaffecter la même équipe sur sa propre place n’est pas un doublon', async () => {
    const { useCase, repo } = setup(makeGraphe2027(new Map([[104, 4]])));
    await useCase.execute(2, 104, { equipeRefId: 4 });
    expect(repo.affecterEquipe).toHaveBeenCalled();
  });

  it('équipe déjà placée ailleurs dans l’édition → 409, rien n’est écrit', async () => {
    const { useCase, repo, cache } = setup(makeGraphe2027(new Map([[201, 4]])));
    await expect(useCase.execute(2, 104, { equipeRefId: 4 })).rejects.toThrow(
      ConflictException,
    );
    expect(repo.affecterEquipe).not.toHaveBeenCalled();
    expect(cache.clear).not.toHaveBeenCalled();
  });

  it('place LIEE (phase 2) → 400', async () => {
    const { useCase, repo } = setup();
    await expect(useCase.execute(2, 301, { equipeRefId: 4 })).rejects.toThrow(
      /ALIAS de la phase 1/,
    );
    expect(repo.affecterEquipe).not.toHaveBeenCalled();
  });

  it('critère 5 : formule figée → 409 avant toute lecture ou écriture', async () => {
    const { dep, appels } = dependanceEspionne();
    const useCase = new AffecterEquipePlaceUseCase(
      dep,
      dep,
      dep,
      verrouRefuse() as any,
    );
    await expect(useCase.execute(2, 104, { equipeRefId: 4 })).rejects.toThrow(
      ConflictException,
    );
    expect(appels).toEqual([]);
  });
});
