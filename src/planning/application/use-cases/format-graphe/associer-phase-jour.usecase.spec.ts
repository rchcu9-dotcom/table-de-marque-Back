import { ConflictException } from '@nestjs/common';
import {
  verrouAutorise,
  verrouRefuse,
} from '../../../../../test/support/edition-verrou.mock';
import { AssocierPhaseJourUseCase } from './associer-phase-jour.usecase';

describe('AssocierPhaseJourUseCase', () => {
  const makeRepo = () => ({
    associerPhaseJour: jest.fn().mockResolvedValue(undefined),
    marquerModifieManuellement: jest.fn(),
  });

  it('délègue au repository et marque le graphe modifié manuellement', async () => {
    const repo = makeRepo();
    const useCase = new AssocierPhaseJourUseCase(
      repo as any,
      verrouAutorise() as any,
    );

    await useCase.execute(1, 5, { editionJourId: 3 });

    // nbTours absent : transmis tel quel (undefined), le repository ne touche pas à nb_tours.
    expect(repo.associerPhaseJour).toHaveBeenCalledWith(5, 3, undefined);
    expect(repo.marquerModifieManuellement).toHaveBeenCalledWith(1);
  });

  it.each([4, 0, null])(
    'transmet nbTours = %p (spec planning-phase-sur-plusieurs-jours, P10)',
    async (nbTours) => {
      const repo = makeRepo();
      await new AssocierPhaseJourUseCase(
        repo as any,
        verrouAutorise() as any,
      ).execute(1, 5, {
        editionJourId: 3,
        nbTours,
      });
      expect(repo.associerPhaseJour).toHaveBeenCalledWith(5, 3, nbTours);
    },
  );

  it('409 si la formule est figée, sans écriture', async () => {
    const repo = makeRepo();
    await expect(
      new AssocierPhaseJourUseCase(repo as any, verrouRefuse() as any).execute(
        1,
        5,
        {
          editionJourId: 3,
          nbTours: 4,
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repo.associerPhaseJour).not.toHaveBeenCalled();
  });
});
