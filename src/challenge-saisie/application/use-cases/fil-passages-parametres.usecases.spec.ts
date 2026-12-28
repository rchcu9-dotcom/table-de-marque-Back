import type { GetCreneauxActivitePublicsUseCase } from '@/planning/application/use-cases/tournoi-public/get-creneaux-activite-publics.usecase';
import type { CreneauActivitePublic } from '@/planning/domain/structure/structure-commun';
import type { TentativeAtelierRepository } from '@/domain/challenge/repositories/tentative-atelier.repository';
import { TentativeAtelier } from '@/domain/challenge/entities/tentative-atelier.entity';
import { ClassementService } from '@/domain/challenge/services/classement.service';
import {
  ChallengeSaisieRepositoryMemoire,
  contexte,
  joueur,
  notifierFactice,
} from '../__fixtures__/challenge-saisie.fixtures';
import { GetFilChallengeUseCase } from './get-fil-challenge.usecase';
import { AppelerEquipeUseCase } from './appeler-equipe.usecase';
import { TerminerPassageUseCase } from './terminer-passage.usecase';
import { GetPassageEquipeUseCase } from './get-passage-equipe.usecase';
import { GetParametresChallengeUseCase } from './get-parametres-challenge.usecase';
import { UpdateParametresChallengeUseCase } from './update-parametres-challenge.usecase';
import { GetClassementProvisoireUseCase } from './get-classement-provisoire.usecase';

const creneau = (p: Partial<CreneauActivitePublic>): CreneauActivitePublic => ({
  id: 1,
  activiteId: 1,
  activiteLabel: 'Challenge',
  jour: 'J1',
  debut: '2027-05-22T10:00:00+02:00',
  fin: '2027-05-22T10:20:00+02:00',
  equipeId: 10,
  equipeNom: 'Rennes',
  ...p,
});

function monter(creneaux: CreneauActivitePublic[] | Error = []) {
  const repo = new ChallengeSaisieRepositoryMemoire([
    joueur({ id: 1, numero: 4, position: 'ATT' }),
    joueur({ id: 30, numero: 30 }),
  ]);
  repo.equipes.push({
    id: 11,
    nom: 'Brest',
    challengeA: '2027-05-22T09:00:00.000Z',
  });
  const planning = {
    execute: jest.fn(() =>
      creneaux instanceof Error
        ? Promise.reject(creneaux)
        : Promise.resolve(creneaux),
    ),
  };
  const notifier = notifierFactice();
  const appels = { signaler: jest.fn() };
  const ctx = contexte(repo);
  const fil = new GetFilChallengeUseCase(
    repo,
    ctx,
    planning as unknown as GetCreneauxActivitePublicsUseCase,
  );
  const passage = new GetPassageEquipeUseCase(repo, ctx);
  return {
    repo,
    planning,
    notifier,
    appels,
    fil,
    appeler: new AppelerEquipeUseCase(repo, ctx, fil, appels),
    terminer: new TerminerPassageUseCase(repo, ctx, notifier, passage, fil),
  };
}

describe('GetFilChallengeUseCase', () => {
  it('ne garde que les créneaux challenge du J1 dont l’équipe est connue (libellé sans casse ni accents)', async () => {
    const { fil } = monter([
      creneau({
        equipeId: 11,
        equipeNom: 'Brest',
        debut: '2027-05-22T09:00:00+02:00',
        activiteLabel: 'CHALLENGE skills',
      }),
      creneau({ equipeId: 10, debut: '2027-05-22T10:00:00+02:00' }),
      creneau({ equipeId: 12, equipeNom: 'Vannes', jour: 'J2' }),
      creneau({ equipeId: 13, equipeNom: 'Lorient', activiteLabel: 'Repas' }),
      creneau({ equipeId: null, equipeNom: '1er Poule A' }),
    ]);
    const f = await fil.execute();
    expect(f.source).toBe('CRENEAUX');
    expect(f.toutes.map((c) => c.nom)).toEqual(['Brest', 'Rennes']);
    expect(f.enCours?.taEquipeId).toBe(11);
  });

  it('planning non publié (aucun créneau) : repli sur l’ordre des équipes', async () => {
    const { fil } = monter([]);
    const f = await fil.execute();
    expect(f.source).toBe('ORDRE_EQUIPES');
    expect(f.toutes.map((c) => c.taEquipeId)).toEqual([10, 11]);
  });

  it('erreur du planning : repli, sans bloquer la saisie', async () => {
    const { fil } = monter(new Error('planning HS'));
    await expect(fil.execute()).resolves.toMatchObject({
      source: 'ORDRE_EQUIPES',
    });
  });

  it('503 si challenge_passages absente ou challenge_saisies absente', async () => {
    const { repo, fil } = monter();
    repo.passagesOk = false;
    await expect(fil.execute()).rejects.toMatchObject({
      status: 503,
      response: { code: 'CHALLENGE_PASSAGES_INDISPONIBLE' },
    });
    repo.passagesOk = true;
    repo.table = false;
    await expect(fil.execute()).rejects.toMatchObject({
      status: 503,
      response: { code: 'CHALLENGE_SAISIE_INDISPONIBLE' },
    });
  });
});

describe('AppelerEquipeUseCase', () => {
  it('horodate l’appel et renvoie le fil (statut APPELEE)', async () => {
    const { repo, appeler } = monter();
    const f = await appeler.execute({ taEquipeId: 11, par: 5 });
    expect(repo.appels).toEqual([{ editionId: 3, taEquipeId: 11, par: 5 }]);
    expect(f.toutes.find((c) => c.taEquipeId === 11)).toMatchObject({
      statut: 'APPELEE',
    });
    expect(f.toutes.find((c) => c.taEquipeId === 11)?.appeleeA).not.toBeNull();
  });

  it('nouvel appel signalé aux abonnés, pas le second clic (ADR-010)', async () => {
    const { appels, appeler } = monter();
    await appeler.execute({ taEquipeId: 11, par: 5 });
    await appeler.execute({ taEquipeId: 11, par: 5 });
    expect(appels.signaler.mock.calls).toEqual([
      [
        {
          type: 'CHALLENGE_J1',
          activite: 0,
          taEquipeId: 11,
          appelAt: expect.any(Date),
        },
      ],
    ]);
  });

  it('lecture du fil en échec après l’enregistrement : l’appel est quand même signalé (critère 12)', async () => {
    const { appels, appeler, fil } = monter();
    jest.spyOn(fil, 'execute').mockRejectedValue(new Error('base coupée'));
    await expect(appeler.execute({ taEquipeId: 11, par: 5 })).rejects.toThrow(
      'base coupée',
    );
    expect(appels.signaler).toHaveBeenCalledTimes(1);
  });

  it('refus : équipe inconnue 404, non démarré 409, table absente 503', async () => {
    const { repo, appels, appeler } = monter();
    await expect(
      appeler.execute({ taEquipeId: 99, par: 5 }),
    ).rejects.toMatchObject({ status: 404 });
    repo.passagesOk = false;
    await expect(
      appeler.execute({ taEquipeId: 10, par: 5 }),
    ).rejects.toMatchObject({ status: 503 });
    repo.edition = { id: 3, etape: 'CLOTUREE' };
    await expect(
      appeler.execute({ taEquipeId: 10, par: 5 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(repo.appels).toEqual([]);
    expect(appels.signaler).not.toHaveBeenCalled();
  });
});

describe('TerminerPassageUseCase (critère 4)', () => {
  it('passage incomplet → 409 PASSAGE_INCOMPLET avec les n° manquants, rien n’est écrit', async () => {
    const { repo, notifier, terminer } = monter();
    await expect(
      terminer.execute({ taEquipeId: 10, par: 5 }),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'PASSAGE_INCOMPLET', joueurs: [4], gardiens: [30] },
    });
    expect(repo.passages.size).toBe(0);
    expect(notifier.notifier).not.toHaveBeenCalled();
  });

  it('tous passés (saisis ou absents) → terminée, SSE, l’équipe suivante devient en cours', async () => {
    const { repo, notifier, terminer } = monter();
    await repo.enregistrerPresence({
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 10,
      ateliers: ['vitesse', 'tir', 'glisse'],
      absent: true,
      saisiPar: 5,
    });
    repo.joueurs.get(30)!.gardienTimeAtelier = 21_000;
    repo.joueurs.get(30)!.gardienTimeVitesse = 13_000;
    const f = await terminer.execute({ taEquipeId: 10, par: 5 });
    expect(repo.passages.get(10)?.termineeA).toBeInstanceOf(Date);
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
    expect(f.precedente?.taEquipeId).toBe(10);
    expect(f.enCours?.taEquipeId).toBe(11);
  });

  it('refus 404 équipe inconnue, 503 sans challenge_passages', async () => {
    const { repo, terminer } = monter();
    await expect(
      terminer.execute({ taEquipeId: 99, par: 5 }),
    ).rejects.toMatchObject({ status: 404 });
    repo.passagesOk = false;
    await expect(
      terminer.execute({ taEquipeId: 10, par: 5 }),
    ).rejects.toMatchObject({ status: 503 });
  });
});

describe('Paramètres du challenge (pénalités)', () => {
  it('lecture : 5 s par défaut, modifiable selon la migration ; édition inconnue 404', async () => {
    const repo = new ChallengeSaisieRepositoryMemoire();
    const uc = new GetParametresChallengeUseCase(repo);
    await expect(uc.execute(3)).resolves.toEqual({
      penalitePorteS: 5,
      penaliteButS: 5,
      modifiable: true,
    });
    repo.parametresOk = false;
    await expect(uc.execute(3)).resolves.toMatchObject({ modifiable: false });
    await expect(uc.execute(8)).rejects.toMatchObject({
      status: 404,
      response: { code: 'EDITION_INCONNUE' },
    });
  });

  it('critère 2 : passer la pénalité porte de 5 à 3 s écrit la valeur et recalcule (SSE)', async () => {
    const repo = new ChallengeSaisieRepositoryMemoire();
    const notifier = notifierFactice();
    const uc = new UpdateParametresChallengeUseCase(repo, notifier);
    await expect(uc.execute(3, { penalitePorteS: 3 })).resolves.toEqual({
      penalitePorteS: 3,
      penaliteButS: 5,
      modifiable: true,
    });
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
    await uc.execute(3, { penalitePorteS: 3 });
    expect(notifier.notifier).toHaveBeenCalledTimes(1); // inchangé : pas de recalcul
    await uc.execute(3, { penaliteButS: 0 });
    expect(await repo.lireParametres(3)).toEqual({
      penalitePorteS: 3,
      penaliteButS: 0,
    });
  });

  it.each([-1, 31, 2.5])('pénalité %p → 422 PENALITE_INVALIDE', async (v) => {
    const repo = new ChallengeSaisieRepositoryMemoire();
    const uc = new UpdateParametresChallengeUseCase(repo, notifierFactice());
    await expect(uc.execute(3, { penalitePorteS: v })).rejects.toMatchObject({
      status: 422,
      response: { code: 'PENALITE_INVALIDE' },
    });
    await expect(uc.execute(3, { penaliteButS: v })).rejects.toMatchObject({
      status: 422,
    });
  });

  it('refus : édition inconnue 404, migration absente 503', async () => {
    const repo = new ChallengeSaisieRepositoryMemoire();
    const uc = new UpdateParametresChallengeUseCase(repo, notifierFactice());
    await expect(uc.execute(8, { penalitePorteS: 3 })).rejects.toMatchObject({
      status: 404,
    });
    repo.parametresOk = false;
    await expect(uc.execute(3, { penalitePorteS: 3 })).rejects.toMatchObject({
      status: 503,
      response: { code: 'CHALLENGE_PARAMETRES_INDISPONIBLES' },
    });
  });
});

describe('GetClassementProvisoireUseCase', () => {
  function monterClassement(tentatives: TentativeAtelier[]) {
    const repo = new ChallengeSaisieRepositoryMemoire([
      joueur({
        id: 1,
        numero: 4,
        prenom: 'Léo',
        nom: 'Martin',
        position: 'ATT',
      }),
      joueur({
        id: 2,
        numero: 9,
        prenom: 'Zoé',
        nom: 'Durand',
        position: 'ATT',
        equipeId: 11,
      }),
      joueur({
        id: 3,
        numero: 7,
        prenom: 'Max',
        nom: 'Petit',
        position: 'ATT',
      }),
    ]);
    repo.equipes.push({ id: 11, nom: 'Brest', challengeA: null });
    const depot = { findByAtelier: jest.fn().mockResolvedValue(tentatives) };
    const uc = new GetClassementProvisoireUseCase(
      repo,
      contexte(repo),
      depot as unknown as TentativeAtelierRepository,
      new ClassementService(),
    );
    return { repo, depot, uc };
  }
  const t = (
    joueurId: string,
    atelierId: string,
    metrics: TentativeAtelier['metrics'],
  ) =>
    new TentativeAtelier(
      `${joueurId}-${atelierId}`,
      atelierId,
      joueurId,
      metrics.type === 'glisse_crosse' ? 'glisse_crosse' : metrics.type,
      metrics,
      new Date(),
    );

  it('vitesse : temps croissant, toutes équipes, enrichi du nom et de l’équipe', async () => {
    const { depot, uc } = monterClassement([
      t('1', 'atelier-vitesse', { type: 'vitesse', tempsMs: 15_000 }),
      t('2', 'atelier-vitesse', { type: 'vitesse', tempsMs: 13_000 }),
    ]);
    await expect(uc.execute('vitesse')).resolves.toEqual([
      {
        rang: 1,
        taJoueurId: 2,
        numero: 9,
        prenom: 'Zoé',
        nom: 'Durand',
        equipe: 'Brest',
        score: 13_000,
      },
      {
        rang: 2,
        taJoueurId: 1,
        numero: 4,
        prenom: 'Léo',
        nom: 'Martin',
        equipe: 'Rennes',
        score: 15_000,
      },
    ]);
    expect(depot.findByAtelier).toHaveBeenCalledWith('atelier-vitesse');
  });

  it('tir : points décroissants ; glisse : pénalité de l’édition (penaliteMs) appliquée', async () => {
    const tir = monterClassement([
      t('1', 'atelier-tir', { type: 'tir', tirs: [1, 1, 1], totalPoints: 3 }),
      t('3', 'atelier-tir', { type: 'tir', tirs: [3, 3, 2], totalPoints: 8 }),
    ]);
    expect(
      (await tir.uc.execute('tir')).map((l) => [l.taJoueurId, l.score]),
    ).toEqual([
      [3, 8],
      [1, 3],
    ]);
    const glisse = monterClassement([
      t('1', 'atelier-glisse', {
        type: 'glisse_crosse',
        tempsMs: 18_000,
        penalites: 2,
        penaliteMs: 3_000,
      }),
      t('3', 'atelier-glisse', {
        type: 'glisse_crosse',
        tempsMs: 23_000,
        penalites: 0,
        penaliteMs: 3_000,
      }),
    ]);
    expect(
      (await glisse.uc.execute('glisse')).map((l) => [l.taJoueurId, l.score]),
    ).toEqual([
      [3, 23_000],
      [1, 24_000],
    ]);
    expect(glisse.depot.findByAtelier).toHaveBeenCalledWith('atelier-glisse');
  });

  it('limite : 5 par défaut, bornée à [1, 50] ; joueur disparu → identité vide', async () => {
    const tentatives = Array.from({ length: 60 }, (_, i) =>
      t(String(100 + i), 'atelier-vitesse', {
        type: 'vitesse',
        tempsMs: 10_000 + i,
      }),
    );
    const { uc } = monterClassement(tentatives);
    expect(await uc.execute('vitesse')).toHaveLength(5);
    expect(await uc.execute('vitesse', 0)).toHaveLength(5);
    expect(await uc.execute('vitesse', -3)).toHaveLength(1);
    expect(await uc.execute('vitesse', 500)).toHaveLength(50);
    expect((await uc.execute('vitesse', 1))[0]).toEqual({
      rang: 1,
      taJoueurId: 100,
      numero: null,
      prenom: '',
      nom: '',
      equipe: '',
      score: 10_000,
    });
  });

  it('table absente → 503', async () => {
    const { repo, uc } = monterClassement([]);
    repo.table = false;
    await expect(uc.execute('vitesse')).rejects.toMatchObject({ status: 503 });
  });
});
