import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  verrouAutorise,
  verrouRefuse,
} from '../../../../../test/support/edition-verrou.mock';
import { ModifierToursPhaseJourUseCase } from './modifier-tours-phase-jour.usecase';

/** Spec planning-phase-sur-plusieurs-jours, P10 : PATCH …/phases/:phaseId/jours/:editionJourId. */
describe('ModifierToursPhaseJourUseCase', () => {
  const makeRepo = (modifiee = true) => ({
    modifierToursPhaseJour: jest.fn().mockResolvedValue(modifiee),
    marquerModifieManuellement: jest.fn().mockResolvedValue(undefined),
  });

  it('modifie le nombre de tours puis marque le graphe modifié manuellement', async () => {
    const repo = makeRepo();
    const verrou = verrouAutorise();
    await new ModifierToursPhaseJourUseCase(repo as any, verrou as any).execute(
      2,
      5,
      1,
      { nbTours: 4 },
    );

    expect(verrou.assertFormuleSportiveModifiable).toHaveBeenCalledWith(2);
    expect(repo.modifierToursPhaseJour).toHaveBeenCalledWith(5, 1, 4);
    expect(repo.marquerModifieManuellement).toHaveBeenCalledWith(2);
  });

  it('null : retour à la répartition automatique', async () => {
    const repo = makeRepo();
    await new ModifierToursPhaseJourUseCase(
      repo as any,
      verrouAutorise() as any,
    ).execute(2, 5, 1, {
      nbTours: null,
    });
    expect(repo.modifierToursPhaseJour).toHaveBeenCalledWith(5, 1, null);
  });

  it('404 si le jour n’est pas associé à la phase, sans marquer le graphe', async () => {
    const repo = makeRepo(false);
    const promesse = new ModifierToursPhaseJourUseCase(
      repo as any,
      verrouAutorise() as any,
    ).execute(2, 5, 9, { nbTours: 1 });
    await expect(promesse).rejects.toBeInstanceOf(NotFoundException);
    await expect(promesse).rejects.toThrow(
      "Le jour 9 n'est pas associé à la phase 5",
    );
    expect(repo.marquerModifieManuellement).not.toHaveBeenCalled();
  });

  it('409 si la formule est figée, sans écriture', async () => {
    const repo = makeRepo();
    await expect(
      new ModifierToursPhaseJourUseCase(
        repo as any,
        verrouRefuse() as any,
      ).execute(2, 5, 1, {
        nbTours: 4,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repo.modifierToursPhaseJour).not.toHaveBeenCalled();
    expect(repo.marquerModifieManuellement).not.toHaveBeenCalled();
  });
});
