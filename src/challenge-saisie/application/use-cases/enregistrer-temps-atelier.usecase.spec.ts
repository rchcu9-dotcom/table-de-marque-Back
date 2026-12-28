import {
  ChallengeSaisieRepositoryMemoire,
  contexte,
  joueur,
  notifierFactice,
} from '../__fixtures__/challenge-saisie.fixtures';
import { EnregistrerTempsAtelierUseCase } from './enregistrer-temps-atelier.usecase';

const code = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error('aurait dû échouer');
    },
    (e: { getStatus: () => number; getResponse: () => { code: string } }) => ({
      status: e.getStatus(),
      code: e.getResponse().code,
    }),
  );

describe('EnregistrerTempsAtelierUseCase', () => {
  let repo: ChallengeSaisieRepositoryMemoire;
  let notifier: ReturnType<typeof notifierFactice>;
  let uc: EnregistrerTempsAtelierUseCase;

  beforeEach(() => {
    repo = new ChallengeSaisieRepositoryMemoire([
      joueur({ id: 1, numero: 1 }),
      joueur({ id: 30, numero: 30 }),
      joueur({ id: 9, numero: 9, position: 'ATT' }),
    ]);
    notifier = notifierFactice();
    uc = new EnregistrerTempsAtelierUseCase(repo, contexte(repo), notifier);
  });

  const saisir = (
    taJoueurId: number,
    atelier: 'gardien_gammes' | 'gardien_vitesse',
    tempsMs: number,
    source: 'CHRONO' | 'MANUEL' = 'CHRONO',
  ) => uc.execute({ taJoueurId, atelier, tempsMs, source, saisiPar: 5 });

  it('enregistre un temps : colonne retenue, trace RESULTAT, fiche à jour, SSE', async () => {
    const fiche = await saisir(1, 'gardien_gammes', 21_340);

    expect(repo.joueurs.get(1)!.gardienTimeAtelier).toBe(21_340);
    expect(repo.trace).toEqual([
      expect.objectContaining({
        editionId: 3,
        taJoueurId: 1,
        taEquipeId: 10,
        atelier: 'gardien_gammes',
        nature: 'RESULTAT',
        tempsMs: 21_340,
        details: { source: 'CHRONO' },
        saisiPar: 5,
      }),
    ]);
    expect(fiche.statut).toBe('UN_SUR_DEUX');
    expect(fiche.ateliers.gardien_gammes).toEqual({
      statut: 'SAISI',
      tempsMs: 21_340,
      saisieId: 1,
    });
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
  });

  it('critère 1 : 2 gardiens sur 2 ateliers en même temps → 4 temps justes et enregistrés', async () => {
    const fiches = await Promise.all([
      saisir(1, 'gardien_gammes', 21_340),
      saisir(30, 'gardien_vitesse', 13_270),
      saisir(1, 'gardien_vitesse', 12_980),
      saisir(30, 'gardien_gammes', 24_050),
    ]);

    expect(repo.joueurs.get(1)).toMatchObject({
      gardienTimeAtelier: 21_340,
      gardienTimeVitesse: 12_980,
    });
    expect(repo.joueurs.get(30)).toMatchObject({
      gardienTimeAtelier: 24_050,
      gardienTimeVitesse: 13_270,
    });
    expect(repo.trace).toHaveLength(4);
    expect(fiches.every((f) => f.taJoueurId === 1 || f.taJoueurId === 30)).toBe(
      true,
    );
    const relue = await contexte(repo).relireFiche(3, 30);
    expect(relue.statut).toBe('COMPLET');
    expect(notifier.notifier).toHaveBeenCalledTimes(4);
  });

  it('remplacement : un repassage écrase le temps retenu, l’ancien reste dans la trace', async () => {
    await saisir(1, 'gardien_vitesse', 15_000);
    const fiche = await saisir(1, 'gardien_vitesse', 13_500, 'MANUEL');

    expect(repo.joueurs.get(1)!.gardienTimeVitesse).toBe(13_500);
    expect(repo.trace.map((l) => l.tempsMs)).toEqual([15_000, 13_500]);
    expect(repo.trace[1].details).toEqual({ source: 'MANUEL' });
    expect(fiche.ateliers.gardien_vitesse).toEqual({
      statut: 'SAISI',
      tempsMs: 13_500,
      saisieId: 2,
    });
  });

  it('un repassage plus lent remplace aussi (dernier résultat retenu, pas le meilleur)', async () => {
    await saisir(1, 'gardien_gammes', 20_000);
    await saisir(1, 'gardien_gammes', 25_000);
    expect(repo.joueurs.get(1)!.gardienTimeAtelier).toBe(25_000);
  });

  it('un temps sur un atelier marqué absent le fait passer en SAISI', async () => {
    await repo.enregistrerPresence({
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 10,
      ateliers: ['gardien_vitesse'],
      absent: true,
      saisiPar: 5,
    });
    const fiche = await saisir(1, 'gardien_vitesse', 14_000);
    expect(fiche.ateliers.gardien_vitesse.statut).toBe('SAISI');
  });

  it('ne touche pas à l’autre atelier', async () => {
    repo.joueurs.get(1)!.gardienTimeVitesse = 12_000;
    await saisir(1, 'gardien_gammes', 21_000);
    expect(repo.joueurs.get(1)!.gardienTimeVitesse).toBe(12_000);
  });

  describe('refus (rien n’est écrit, aucun SSE)', () => {
    afterEach(() => {
      expect(repo.trace).toHaveLength(0);
      expect(notifier.notifier).not.toHaveBeenCalled();
    });

    it('table absente → 503 CHALLENGE_SAISIE_INDISPONIBLE', async () => {
      repo.table = false;
      expect(await code(saisir(1, 'gardien_gammes', 20_000))).toEqual({
        status: 503,
        code: 'CHALLENGE_SAISIE_INDISPONIBLE',
      });
    });

    it('aucune édition → 409 CHALLENGE_NON_DEMARRE', async () => {
      repo.edition = null;
      expect(await code(saisir(1, 'gardien_gammes', 20_000))).toEqual({
        status: 409,
        code: 'CHALLENGE_NON_DEMARRE',
      });
    });

    it('édition non démarrée → 409 CHALLENGE_NON_DEMARRE', async () => {
      repo.edition = { id: 3, etape: 'INSCRIPTIONS_CLOTUREES' };
      expect(await code(saisir(1, 'gardien_gammes', 20_000))).toEqual({
        status: 409,
        code: 'CHALLENGE_NON_DEMARRE',
      });
    });

    it('joueur inconnu → 404 JOUEUR_INCONNU', async () => {
      expect(await code(saisir(404, 'gardien_gammes', 20_000))).toEqual({
        status: 404,
        code: 'JOUEUR_INCONNU',
      });
    });

    it('joueur de champ → 422 ATELIER_HORS_POSTE', async () => {
      expect(await code(saisir(9, 'gardien_gammes', 20_000))).toEqual({
        status: 422,
        code: 'ATELIER_HORS_POSTE',
      });
    });

    it('temps hors bornes → 422 TEMPS_HORS_BORNES', async () => {
      expect(await code(saisir(1, 'gardien_vitesse', 60_001))).toEqual({
        status: 422,
        code: 'TEMPS_HORS_BORNES',
      });
      expect(await code(saisir(1, 'gardien_gammes', 7_999))).toEqual({
        status: 422,
        code: 'TEMPS_HORS_BORNES',
      });
    });

    it('temps non entier → 422 TEMPS_INVALIDE', async () => {
      expect(await code(saisir(1, 'gardien_vitesse', 14.5))).toEqual({
        status: 422,
        code: 'TEMPS_INVALIDE',
      });
    });
  });

  it('le gardien en minuscules (« g ») est reconnu', async () => {
    repo.joueurs.set(2, joueur({ id: 2, position: ' g ' }));
    await expect(saisir(2, 'gardien_gammes', 20_000)).resolves.toMatchObject({
      taJoueurId: 2,
    });
  });
});
