import {
  ChallengeSaisieRepositoryMemoire,
  contexte,
  joueur,
  notifierFactice,
} from '../__fixtures__/challenge-saisie.fixtures';
import { MarquerPresenceUseCase } from './marquer-presence.usecase';

describe('MarquerPresenceUseCase', () => {
  let repo: ChallengeSaisieRepositoryMemoire;
  let notifier: ReturnType<typeof notifierFactice>;
  let uc: MarquerPresenceUseCase;

  beforeEach(() => {
    repo = new ChallengeSaisieRepositoryMemoire([
      joueur({ id: 1 }),
      joueur({ id: 9, position: 'DEF' }),
    ]);
    notifier = notifierFactice();
    uc = new MarquerPresenceUseCase(repo, contexte(repo), notifier);
  });

  it('absent sans atelier → ABSENT sur les 2 ateliers non saisis', async () => {
    const fiche = await uc.execute({
      taJoueurId: 1,
      absent: true,
      saisiPar: 5,
    });
    expect(repo.trace.map((l) => [l.atelier, l.nature])).toEqual([
      ['gardien_gammes', 'ABSENT'],
      ['gardien_vitesse', 'ABSENT'],
    ]);
    expect(fiche.statut).toBe('ABSENT');
    expect(fiche.absent).toBe(true);
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
  });

  it('absent après 1 atelier saisi : seul l’atelier manquant est marqué, le temps n’est pas effacé', async () => {
    repo.joueurs.get(1)!.gardienTimeAtelier = 21_000;
    const fiche = await uc.execute({
      taJoueurId: 1,
      absent: true,
      saisiPar: 5,
    });
    expect(repo.trace.map((l) => l.atelier)).toEqual(['gardien_vitesse']);
    expect(repo.joueurs.get(1)!.gardienTimeAtelier).toBe(21_000);
    expect(fiche.statut).toBe('ABSENT');
    expect(fiche.ateliers.gardien_gammes).toMatchObject({
      statut: 'SAISI',
      tempsMs: 21_000,
    });
  });

  it('« Le faire passer » remet les ateliers absents à passer', async () => {
    await uc.execute({ taJoueurId: 1, absent: true, saisiPar: 5 });
    const fiche = await uc.execute({
      taJoueurId: 1,
      absent: false,
      saisiPar: 5,
    });
    expect(fiche.statut).toBe('A_PASSER');
    expect(repo.trace.slice(2).map((l) => l.nature)).toEqual([
      'PRESENT',
      'PRESENT',
    ]);
  });

  it('atelier ciblé : seul cet atelier est marqué', async () => {
    const fiche = await uc.execute({
      taJoueurId: 1,
      absent: true,
      atelier: 'gardien_vitesse',
      saisiPar: 5,
    });
    expect(repo.trace.map((l) => l.atelier)).toEqual(['gardien_vitesse']);
    expect(fiche.statut).toBe('A_PASSER');
    expect(fiche.ateliers.gardien_vitesse.statut).toBe('ABSENT');
  });

  it('2 temps déjà saisis : rien à marquer, pas de SSE', async () => {
    repo.joueurs.get(1)!.gardienTimeAtelier = 21_000;
    repo.joueurs.get(1)!.gardienTimeVitesse = 13_000;
    const fiche = await uc.execute({
      taJoueurId: 1,
      absent: true,
      saisiPar: 5,
    });
    expect(repo.trace).toHaveLength(0);
    expect(fiche.statut).toBe('COMPLET');
    expect(notifier.notifier).not.toHaveBeenCalled();
  });

  it('refus : joueur de champ (422), joueur inconnu (404), tournoi non démarré (409)', async () => {
    await expect(
      uc.execute({ taJoueurId: 9, absent: true, saisiPar: 5 }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      uc.execute({ taJoueurId: 404, absent: true, saisiPar: 5 }),
    ).rejects.toMatchObject({ status: 404 });
    repo.edition = { id: 3, etape: 'CLOTUREE' };
    await expect(
      uc.execute({ taJoueurId: 1, absent: true, saisiPar: 5 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(repo.trace).toHaveLength(0);
  });
});
