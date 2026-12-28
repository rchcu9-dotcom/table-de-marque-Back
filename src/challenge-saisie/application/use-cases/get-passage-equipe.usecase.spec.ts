import {
  ChallengeSaisieRepositoryMemoire,
  contexte,
  joueur,
} from '../__fixtures__/challenge-saisie.fixtures';
import { GetPassageEquipeUseCase } from './get-passage-equipe.usecase';
import { GetEquipesChallengeUseCase } from './get-equipes-challenge.usecase';

describe('GetPassageEquipeUseCase', () => {
  let repo: ChallengeSaisieRepositoryMemoire;
  let uc: GetPassageEquipeUseCase;

  beforeEach(() => {
    repo = new ChallengeSaisieRepositoryMemoire([
      joueur({
        id: 30,
        numero: 30,
        prenom: 'Zoé',
        nom: 'Durand',
        gardienTimeAtelier: 21_000,
        gardienTimeVitesse: 13_000,
      }),
      joueur({ id: 1, numero: 1, prenom: 'Léo', nom: 'Martin' }),
      joueur({ id: 9, numero: 9, position: 'ATT' }),
      joueur({ id: 50, numero: 2, equipeId: 11 }),
    ]);
    uc = new GetPassageEquipeUseCase(repo, contexte(repo));
  });

  it('fiches des seuls gardiens de l’équipe, par numéro, avec leur statut', async () => {
    const p = await uc.execute(10);
    expect(p).toMatchObject({
      editionId: 3,
      saisieOuverte: true,
      equipe: { taEquipeId: 10, nom: 'Rennes' },
    });
    expect(
      p.gardiens.map((g) => [g.numero, g.prenom, g.nom, g.statut]),
    ).toEqual([
      [1, 'Léo', 'Martin', 'A_PASSER'],
      [30, 'Zoé', 'Durand', 'COMPLET'],
    ]);
  });

  it('critère 2 : terminable seulement si chaque gardien a ses 2 temps ou est absent (et chaque joueur de champ passé, feature 1)', async () => {
    expect((await uc.execute(10)).terminable).toBe(false);
    await repo.enregistrerPresence({
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 10,
      ateliers: ['gardien_gammes', 'gardien_vitesse'],
      absent: true,
      saisiPar: 5,
    });
    // Le joueur de champ n°9 n'a encore aucun atelier : le passage reste incomplet.
    const p = await uc.execute(10);
    expect(p.terminable).toBe(false);
    expect(p.manquants).toEqual({ joueurs: [9], gardiens: [] });
    await repo.enregistrerPresence({
      editionId: 3,
      taJoueurId: 9,
      taEquipeId: 10,
      ateliers: ['vitesse', 'tir', 'glisse'],
      absent: true,
      saisiPar: 5,
    });
    expect((await uc.execute(10)).terminable).toBe(true);
  });

  it('la trace d’une autre édition est ignorée', async () => {
    await repo.enregistrerPresence({
      editionId: 2,
      taJoueurId: 1,
      taEquipeId: 10,
      ateliers: ['gardien_gammes', 'gardien_vitesse'],
      absent: true,
      saisiPar: 5,
    });
    expect((await uc.execute(10)).gardiens[0].statut).toBe('A_PASSER');
  });

  it('lecture permise hors TOURNOI_DEMARRE, avec saisieOuverte = false', async () => {
    repo.edition = { id: 3, etape: 'INSCRIPTIONS_CLOTUREES' };
    expect((await uc.execute(10)).saisieOuverte).toBe(false);
  });

  it('équipe sans gardien : liste vide, terminable', async () => {
    repo.equipes.push({ id: 12, nom: 'Vide', challengeA: null });
    expect(await uc.execute(12)).toMatchObject({
      gardiens: [],
      terminable: true,
    });
  });

  it('équipe inconnue → 404, table absente → 503', async () => {
    await expect(uc.execute(99)).rejects.toMatchObject({ status: 404 });
    repo.table = false;
    await expect(uc.execute(10)).rejects.toMatchObject({ status: 503 });
  });
});

describe('GetEquipesChallengeUseCase', () => {
  it('délègue au dépôt', async () => {
    const repo = new ChallengeSaisieRepositoryMemoire([joueur({ id: 1 })]);
    await expect(
      new GetEquipesChallengeUseCase(repo).execute(),
    ).resolves.toEqual([
      {
        taEquipeId: 10,
        nom: 'Rennes',
        challengeA: '2027-05-22T08:00:00.000Z',
        nbGardiens: 1,
      },
    ]);
  });
});
