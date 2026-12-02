import { verrouAutorise } from '../../../../../test/support/edition-verrou.mock';
import { ReordonnerPhasesUseCase } from './reordonner-phases.usecase';

describe('ReordonnerPhasesUseCase', () => {
  it('délègue la nouvelle liste ordonnée au repository et marque le graphe modifié manuellement', async () => {
    const repo = {
      reordonnerPhases: jest.fn().mockResolvedValue(undefined),
      marquerModifieManuellement: jest.fn(),
    };
    const useCase = new ReordonnerPhasesUseCase(
      repo as any,
      verrouAutorise() as any,
    );

    await useCase.execute(1, { ordreIds: [3, 1, 2] });

    expect(repo.reordonnerPhases).toHaveBeenCalledWith(1, [3, 1, 2]);
    expect(repo.marquerModifieManuellement).toHaveBeenCalledWith(1);
  });

  it("vide le cache de simulation de l'édition (les affectations hors phase 1 sont libérées par le repository)", async () => {
    const repo = {
      reordonnerPhases: jest.fn().mockResolvedValue(undefined),
      marquerModifieManuellement: jest.fn(),
    };
    const cache = { clear: jest.fn() };
    const useCase = new ReordonnerPhasesUseCase(
      repo as any,
      verrouAutorise() as any,
      cache as any,
    );

    await useCase.execute(4, { ordreIds: [2, 1] });

    expect(cache.clear).toHaveBeenCalledWith(4);
  });
});
