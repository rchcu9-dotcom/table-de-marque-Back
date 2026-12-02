import { SynchroniserRostersService } from './synchroniser-rosters.service';

describe('SynchroniserRostersService (cloture-1, R4 / J10)', () => {
  const resultat = {
    editionId: 2,
    basculeId: null,
    volumes: { creees: 0, liees: 0, misesAJour: 0, supprimees: 0, equipes: [] },
    nbSlotsResolus: 0,
  };

  it('délègue au mode rejouable avec l’auteur fourni', async () => {
    const useCase = { executerRejouable: jest.fn().mockResolvedValue(resultat) };
    const service = new SynchroniserRostersService(useCase as any);
    const auteur = { utilisateurId: 3, auteurEmail: 'orga@example.test' };
    await expect(service.synchroniser(2, auteur)).resolves.toBe(resultat);
    expect(useCase.executerRejouable).toHaveBeenCalledWith(2, auteur);
  });

  it('auteur anonyme par défaut', async () => {
    const useCase = { executerRejouable: jest.fn().mockResolvedValue(resultat) };
    await new SynchroniserRostersService(useCase as any).synchroniser(2);
    expect(useCase.executerRejouable).toHaveBeenCalledWith(2, {
      utilisateurId: null,
      auteurEmail: null,
    });
  });

  it('propage les refus (409) du use case', async () => {
    const erreur = new Error('SYNCHRO_TOURNOI_DEMARRE');
    const useCase = { executerRejouable: jest.fn().mockRejectedValue(erreur) };
    await expect(
      new SynchroniserRostersService(useCase as any).synchroniser(2),
    ).rejects.toBe(erreur);
  });
});
