import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  dependanceEspionne,
  verrouAutorise,
  verrouRefuse,
} from '../../../../../test/support/edition-verrou.mock';
import { EnregistrerAffectationsUseCase } from './enregistrer-affectations.usecase';
import { AffectationValidationService } from '../../services/affectation-validation.service';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import {
  affectationsCritere1,
  makeGraphe2027,
} from '../../services/__fixtures__/planning.fixtures';

function setup(graphe = makeGraphe2027()) {
  const grapheApres = makeGraphe2027(affectationsCritere1());
  const repo = {
    getGraphe: jest
      .fn()
      .mockResolvedValueOnce(graphe)
      .mockResolvedValueOnce(grapheApres),
    remplacerAffectationsPhase1: jest.fn().mockResolvedValue(undefined),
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
  const useCase = new EnregistrerAffectationsUseCase(
    repo as any,
    new AffectationValidationService(prisma as any),
    cache,
    verrouAutorise() as any,
  );
  return { useCase, repo, cache, grapheApres };
}

describe('EnregistrerAffectationsUseCase', () => {
  it('critère 1 : enregistre les 12 affectations en une fois et rend le graphe relu', async () => {
    const { useCase, repo, cache, grapheApres } = setup();
    const affectations = [...affectationsCritere1()].map(
      ([placeId, equipeRefId]) => ({
        placeId,
        equipeRefId,
      }),
    );
    const res = await useCase.execute(2, { affectations });
    expect(repo.remplacerAffectationsPhase1).toHaveBeenCalledTimes(1);
    const [editionId, ecrites] = repo.remplacerAffectationsPhase1.mock.calls[0];
    expect(editionId).toBe(2);
    expect(ecrites).toHaveLength(12);
    expect(ecrites[3]).toEqual({
      placeId: 104,
      type: 'REFERENTIEL',
      equipeRefId: 4,
    });
    expect(cache.clear).toHaveBeenCalledWith(2);
    expect(res).toBe(grapheApres);
  });

  it('les entrées vides sont ignorées (places libérées)', async () => {
    const { useCase, repo } = setup();
    await useCase.execute(2, {
      affectations: [
        { placeId: 101 },
        { placeId: 102, equipeLibelle: 'Invités' },
      ],
    });
    expect(repo.remplacerAffectationsPhase1).toHaveBeenCalledWith(2, [
      { placeId: 102, type: 'LIBRE', equipeLibelle: 'Invités' },
    ]);
  });

  it('liste vide : vide le tirage', async () => {
    const { useCase, repo } = setup(makeGraphe2027(affectationsCritere1()));
    await useCase.execute(2, { affectations: [] });
    expect(repo.remplacerAffectationsPhase1).toHaveBeenCalledWith(2, []);
  });

  it('remplacement complet : une équipe peut changer de poule (pas de conflit avec l’ancien tirage)', async () => {
    const { useCase, repo } = setup(makeGraphe2027(new Map([[101, 4]])));
    await useCase.execute(2, {
      affectations: [{ placeId: 201, equipeRefId: 4 }],
    });
    expect(repo.remplacerAffectationsPhase1).toHaveBeenCalled();
  });

  it('doublon dans la requête → 409, rien n’est écrit', async () => {
    const { useCase, repo, cache } = setup();
    await expect(
      useCase.execute(2, {
        affectations: [
          { placeId: 101, equipeRefId: 4 },
          { placeId: 201, equipeRefId: 4 },
        ],
      }),
    ).rejects.toThrow(ConflictException);
    expect(repo.remplacerAffectationsPhase1).not.toHaveBeenCalled();
    expect(cache.clear).not.toHaveBeenCalled();
  });

  it('XOR violé → 400', async () => {
    const { useCase } = setup();
    await expect(
      useCase.execute(2, {
        affectations: [{ placeId: 101, equipeRefId: 4, equipeLibelle: 'X' }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('critère 5 : formule figée → 409, aucune lecture ni écriture', async () => {
    const { dep, appels } = dependanceEspionne();
    const useCase = new EnregistrerAffectationsUseCase(
      dep,
      dep,
      dep,
      verrouRefuse() as any,
    );
    await expect(useCase.execute(2, { affectations: [] })).rejects.toThrow(
      ConflictException,
    );
    expect(appels).toEqual([]);
  });
});
