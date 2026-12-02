import { NotFoundException } from '@nestjs/common';
import { GetMatchPreparationUseCase } from './get-match-preparation.usecase';
import {
  APPEL_AT,
  makeMatchPreparation,
  makeMatchPreparationRepo,
} from './__fixtures__/match-preparation.fixtures';

describe('GetMatchPreparationUseCase', () => {
  it('renvoie un état vide quand aucune ligne de préparation n’existe', async () => {
    const repo = makeMatchPreparationRepo();
    const useCase = new GetMatchPreparationUseCase(repo as any);

    const view = await useCase.execute(29);

    expect(view).toEqual({
      numMatch: 29,
      equipe1: { connue: true, appeleeAt: null },
      equipe2: { connue: true, appeleeAt: null },
      feuillesVerifiees: false,
      arbitresPresents: false,
      complete: false,
      updatedAt: null,
    });
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it('renvoie l’état enregistré', async () => {
    const repo = makeMatchPreparationRepo({
      findByNumMatch: jest
        .fn()
        .mockResolvedValue(
          makeMatchPreparation({ equipe1AppeleeAt: APPEL_AT, feuillesVerifiees: true }),
        ),
    });
    const useCase = new GetMatchPreparationUseCase(repo as any);

    const view = await useCase.execute(29);

    expect(view.equipe1.appeleeAt).toBe(APPEL_AT.toISOString());
    expect(view.feuillesVerifiees).toBe(true);
    expect(repo.findByNumMatch).toHaveBeenCalledWith(29);
    expect(repo.findEquipesDuMatch).toHaveBeenCalledWith(29);
  });

  it('signale une place non résolue (équipe non connue)', async () => {
    const repo = makeMatchPreparationRepo({
      findEquipesDuMatch: jest
        .fn()
        .mockResolvedValue({ equipeId1: 10, equipeId2: null }),
    });
    const useCase = new GetMatchPreparationUseCase(repo as any);

    const view = await useCase.execute(31);

    expect(view.equipe1.connue).toBe(true);
    expect(view.equipe2.connue).toBe(false);
  });

  it('404 si le N° est absent de TA_MATCHS', async () => {
    const repo = makeMatchPreparationRepo({
      findEquipesDuMatch: jest.fn().mockResolvedValue(null),
    });
    const useCase = new GetMatchPreparationUseCase(repo as any);

    await expect(useCase.execute(999)).rejects.toBeInstanceOf(NotFoundException);
  });
});
