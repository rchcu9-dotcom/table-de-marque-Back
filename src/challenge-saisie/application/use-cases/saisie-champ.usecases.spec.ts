import {
  ChallengeSaisieRepositoryMemoire,
  contexte,
  joueur,
  notifierFactice,
} from '../__fixtures__/challenge-saisie.fixtures';
import { GetPassageEquipeUseCase } from './get-passage-equipe.usecase';
import { EnregistrerResultatChampUseCase } from './enregistrer-resultat-champ.usecase';
import { MarquerPresenceChampUseCase } from './marquer-presence-champ.usecase';
import { AnnulerSaisieUseCase } from './annuler-saisie.usecase';
import { EnregistrerTempsAtelierUseCase } from './enregistrer-temps-atelier.usecase';

const ATT = (p: Parameters<typeof joueur>[0]) =>
  joueur({ position: 'ATT', ...p });

function monter() {
  const repo = new ChallengeSaisieRepositoryMemoire([
    ATT({ id: 1, numero: 12, prenom: 'Léo', nom: 'Martin' }),
    ATT({ id: 2, numero: 4, prenom: 'Zoé', nom: 'Durand' }),
    ATT({ id: 3, numero: 7, prenom: 'Max', nom: 'Petit' }),
    joueur({ id: 30, numero: 30 }), // gardien
    ATT({ id: 50, numero: 1, equipeId: 11 }),
  ]);
  const notifier = notifierFactice();
  const ctx = contexte(repo);
  const passage = new GetPassageEquipeUseCase(repo, ctx);
  return {
    repo,
    notifier,
    passage,
    enregistrer: new EnregistrerResultatChampUseCase(
      repo,
      ctx,
      notifier,
      passage,
    ),
    presence: new MarquerPresenceChampUseCase(repo, ctx, notifier, passage),
    annuler: new AnnulerSaisieUseCase(repo, ctx, notifier, passage),
    tempsGardien: new EnregistrerTempsAtelierUseCase(repo, ctx, notifier),
  };
}

describe('GetPassageEquipeUseCase : bloc joueurs de champ (feature 1)', () => {
  it('joueurs de champ seuls, par numéro ; files, atelier suggéré, pénalité, statut', async () => {
    const { passage } = monter();
    const p = await passage.execute(10);
    expect(p.joueurs.map((j) => j.numero)).toEqual([4, 7, 12]);
    expect(p.gardiens.map((g) => g.numero)).toEqual([30]);
    expect(p.files.vitesse).toMatchObject({
      ordre: [2, 3, 1],
      enPiste: 2,
      suivant: 3,
      restants: 3,
    });
    expect(p.atelierSuggere).toBe('vitesse');
    expect(p.parametres).toEqual({ penalitePorteS: 5 });
    expect(p.statut).toBe('A_VENIR');
    expect(p.terminable).toBe(false);
    expect(p.manquants).toEqual({ joueurs: [4, 7, 12], gardiens: [30] });
  });

  it('statut : APPELEE, puis EN_COURS dès une saisie, puis TERMINEE', async () => {
    const { repo, passage, presence } = monter();
    repo.passages.set(10, { appeleeA: new Date(), termineeA: null });
    expect((await passage.execute(10)).statut).toBe('APPELEE');
    await presence.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      absent: true,
      saisiPar: 5,
    });
    expect((await passage.execute(10)).statut).toBe('EN_COURS');
    repo.passages.set(10, { appeleeA: new Date(), termineeA: new Date() });
    expect((await passage.execute(10)).statut).toBe('TERMINEE');
  });

  it('table challenge_passages absente : passage lisible, statut déduit des saisies', async () => {
    const { repo, passage } = monter();
    repo.passagesOk = false;
    repo.passages.set(10, { appeleeA: new Date(), termineeA: new Date() });
    expect((await passage.execute(10)).statut).toBe('A_VENIR');
  });

  it('pénalité de l’édition appliquée au résultat retenu de la glisse (critère 2)', async () => {
    const { repo, passage } = monter();
    repo.joueurs.get(2)!.timeSlalom = 18_200;
    repo.joueurs.get(2)!.nbPortes = 2;
    expect((await passage.execute(10)).joueurs[0].glisse.resultatMs).toBe(
      28_200,
    );
    repo.parametres.set(3, { penalitePorteS: 3, penaliteButS: 5 });
    const p = await passage.execute(10);
    expect(p.joueurs[0].glisse.resultatMs).toBe(24_200);
    expect(p.parametres.penalitePorteS).toBe(3);
  });
});

describe('EnregistrerResultatChampUseCase', () => {
  it('critère 1 : vitesse enregistrée → ta_joueurs, trace, SSE, et le joueur suivant passe en piste', async () => {
    const { repo, notifier, enregistrer } = monter();
    const r = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 14_660,
      source: 'CHRONO',
      saisiPar: 5,
    });
    expect(repo.joueurs.get(2)!.timeVitesse).toBe(14_660);
    expect(r.saisieId).toBe(1);
    expect(repo.trace[0]).toMatchObject({
      atelier: 'vitesse',
      nature: 'RESULTAT',
      tempsMs: 14_660,
      saisiPar: 5,
      details: { source: 'CHRONO', avant: { timeVitesse: 0 } },
    });
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
    expect(r.passage.files.vitesse).toMatchObject({
      enPiste: 3,
      suivant: 1,
      restants: 2,
    });
    expect(r.passage.joueurs[0].vitesse).toEqual({
      statut: 'SAISI',
      saisieId: 1,
      tempsMs: 14_660,
    });
  });

  it('enchaînement complet : la file vide de la vitesse fait suggérer le tir', async () => {
    const { enregistrer } = monter();
    let r;
    for (const id of [2, 3, 1]) {
      r = await enregistrer.execute({
        taJoueurId: id,
        atelier: 'vitesse',
        tempsMs: 12_000 + id,
        source: 'CHRONO',
        saisiPar: 5,
      });
    }
    expect(r!.passage.files.vitesse.enPiste).toBeNull();
    expect(r!.passage.atelierSuggere).toBe('tir');
  });

  it('tir : 3 tirs stockés dans TIR1..3, total', async () => {
    const { repo, enregistrer } = monter();
    const r = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'tir',
      tirs: [0, 3, 2],
      saisiPar: 5,
    });
    expect([
      repo.joueurs.get(2)!.tir1,
      repo.joueurs.get(2)!.tir2,
      repo.joueurs.get(2)!.tir3,
    ]).toEqual([0, 3, 2]);
    expect(r.passage.joueurs[0].tir).toMatchObject({
      statut: 'SAISI',
      tirs: [0, 3, 2],
      total: 5,
    });
    expect(repo.trace[0]).toMatchObject({
      tempsMs: null,
      details: { tirs: [0, 3, 2] },
    });
  });

  it('glisse : temps et portes, résultat retenu calculé', async () => {
    const { repo, enregistrer } = monter();
    const r = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'glisse',
      tempsMs: 18_200,
      portes: 2,
      source: 'MANUEL',
      saisiPar: 5,
    });
    expect(repo.joueurs.get(2)).toMatchObject({
      timeSlalom: 18_200,
      nbPortes: 2,
    });
    expect(r.passage.joueurs[0].glisse).toMatchObject({
      tempsMs: 18_200,
      portes: 2,
      resultatMs: 28_200,
    });
  });

  it('critère 3 : repasser en vitesse remplace le temps (même plus lent), l’ancien reste dans la trace', async () => {
    const { repo, enregistrer } = monter();
    await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 14_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    const r = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 16_500,
      source: 'MANUEL',
      saisiPar: 6,
    });
    expect(repo.joueurs.get(2)!.timeVitesse).toBe(16_500);
    expect(repo.trace.map((l) => l.tempsMs)).toEqual([14_000, 16_500]);
    expect(repo.trace[1].details).toMatchObject({
      avant: { timeVitesse: 14_000 },
    });
    expect(r.passage.joueurs[0].vitesse.saisieId).toBe(2);
  });

  it('refus 422 (contrôles), 422 gardien, 404, 409, 503 : aucune écriture ni SSE', async () => {
    const { repo, notifier, enregistrer } = monter();
    await expect(
      enregistrer.execute({
        taJoueurId: 2,
        atelier: 'vitesse',
        tempsMs: 61_000,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({
      status: 422,
      response: {
        code: 'TEMPS_HORS_BORNES',
        message: 'Vérifie la saisie (entre 8 et 60 s).',
      },
    });
    await expect(
      enregistrer.execute({
        taJoueurId: 2,
        atelier: 'tir',
        tirs: [1, 2],
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({
      status: 422,
      response: { code: 'TIRS_INCOMPLETS' },
    });
    await expect(
      enregistrer.execute({
        taJoueurId: 2,
        atelier: 'glisse',
        tempsMs: 20_000,
        portes: 11,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({
      response: { code: 'PORTES_HORS_BORNES' },
    });
    await expect(
      enregistrer.execute({
        taJoueurId: 30,
        atelier: 'vitesse',
        tempsMs: 20_000,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({
      status: 422,
      response: { code: 'ATELIER_HORS_POSTE' },
    });
    await expect(
      enregistrer.execute({
        taJoueurId: 404,
        atelier: 'vitesse',
        tempsMs: 20_000,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({ status: 404 });
    repo.edition = { id: 3, etape: 'INSCRIPTIONS_CLOTUREES' };
    await expect(
      enregistrer.execute({
        taJoueurId: 2,
        atelier: 'vitesse',
        tempsMs: 20_000,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({ status: 409 });
    repo.table = false;
    await expect(
      enregistrer.execute({
        taJoueurId: 2,
        atelier: 'vitesse',
        tempsMs: 20_000,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(repo.trace).toHaveLength(0);
    expect(repo.joueurs.get(2)!.timeVitesse).toBe(0);
    expect(notifier.notifier).not.toHaveBeenCalled();
  });
});

describe('MarquerPresenceChampUseCase', () => {
  it('« Absent » : trace ABSENT sur l’atelier, saisieId renvoyé, le joueur est sauté', async () => {
    const { repo, notifier, presence } = monter();
    const r = await presence.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      absent: true,
      saisiPar: 5,
    });
    expect(repo.trace).toEqual([
      expect.objectContaining({
        atelier: 'vitesse',
        nature: 'ABSENT',
        taJoueurId: 2,
      }),
    ]);
    expect(r.saisieId).toBe(1);
    expect(r.passage.files.vitesse).toMatchObject({ enPiste: 3, absents: [2] });
    expect(r.passage.files.tir.enPiste).toBe(2);
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
  });

  it('« Le faire passer » le remet à sa place dans la file', async () => {
    const { presence } = monter();
    await presence.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      absent: true,
      saisiPar: 5,
    });
    const r = await presence.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      absent: false,
      saisiPar: 5,
    });
    expect(r.saisieId).toBe(2);
    expect(r.passage.files.vitesse).toMatchObject({ enPiste: 2, absents: [] });
  });

  it('rien à écrire (déjà absent, déjà présent, ou atelier saisi) : pas de trace ni de SSE', async () => {
    const { repo, notifier, presence } = monter();
    await presence.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      absent: true,
      saisiPar: 5,
    });
    notifier.notifier.mockClear();
    expect(
      (
        await presence.execute({
          taJoueurId: 2,
          atelier: 'vitesse',
          absent: true,
          saisiPar: 5,
        })
      ).saisieId,
    ).toBeNull();
    expect(
      (
        await presence.execute({
          taJoueurId: 3,
          atelier: 'vitesse',
          absent: false,
          saisiPar: 5,
        })
      ).saisieId,
    ).toBeNull();
    repo.joueurs.get(1)!.timeVitesse = 14_000;
    expect(
      (
        await presence.execute({
          taJoueurId: 1,
          atelier: 'vitesse',
          absent: true,
          saisiPar: 5,
        })
      ).saisieId,
    ).toBeNull();
    expect(repo.joueurs.get(1)!.timeVitesse).toBe(14_000);
    expect(repo.trace).toHaveLength(1);
    expect(notifier.notifier).not.toHaveBeenCalled();
  });

  it('refus : gardien 422, inconnu 404, non démarré 409', async () => {
    const { repo, presence } = monter();
    await expect(
      presence.execute({
        taJoueurId: 30,
        atelier: 'tir',
        absent: true,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      presence.execute({
        taJoueurId: 404,
        atelier: 'tir',
        absent: true,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({ status: 404 });
    repo.edition = { id: 3, etape: 'CLOTUREE' };
    await expect(
      presence.execute({
        taJoueurId: 2,
        atelier: 'tir',
        absent: true,
        saisiPar: 5,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe('AnnulerSaisieUseCase (bandeau « Annuler » 8 s)', () => {
  let maintenant: number;
  const fixer = (repo: ChallengeSaisieRepositoryMemoire) => {
    maintenant = new Date('2027-05-22T10:00:00.000Z').getTime();
    repo.maintenant = () => new Date(maintenant);
    jest.useFakeTimers({
      now: maintenant,
      doNotFake: ['nextTick', 'setImmediate'],
    });
  };
  afterEach(() => jest.useRealTimers());

  it('annule un premier temps : colonne remise à vide, trace ANNULATION, le joueur revient en piste', async () => {
    const { repo, notifier, enregistrer, annuler } = monter();
    fixer(repo);
    const { saisieId } = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 14_660,
      source: 'CHRONO',
      saisiPar: 5,
    });
    jest.setSystemTime(maintenant + 5_000);
    const r = await annuler.execute({ saisieId, saisiPar: 6 });
    expect(repo.joueurs.get(2)!.timeVitesse).toBe(0);
    expect(repo.trace.at(-1)).toMatchObject({
      nature: 'ANNULATION',
      annuleId: saisieId,
      saisiPar: 6,
    });
    expect(r.passage.files.vitesse.enPiste).toBe(2);
    expect(r.passage.joueurs[0].vitesse.statut).toBe('A_PASSER');
    expect(notifier.notifier).toHaveBeenCalledTimes(2);
  });

  it('annule un repassage : l’ancien temps est restauré depuis l’instantané avant', async () => {
    const { repo, enregistrer, annuler } = monter();
    fixer(repo);
    await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 14_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    const { saisieId } = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 16_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    const r = await annuler.execute({ saisieId, saisiPar: 5 });
    expect(repo.joueurs.get(2)!.timeVitesse).toBe(14_000);
    expect(r.passage.joueurs[0].vitesse).toEqual({
      statut: 'SAISI',
      saisieId: 1,
      tempsMs: 14_000,
    });
  });

  it('annule des tirs : TIR1..3 de nouveau NULL (non saisi)', async () => {
    const { repo, enregistrer, annuler } = monter();
    fixer(repo);
    const { saisieId } = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'tir',
      tirs: [1, 2, 3],
      saisiPar: 5,
    });
    const r = await annuler.execute({ saisieId, saisiPar: 5 });
    expect(repo.joueurs.get(2)).toMatchObject({
      tir1: null,
      tir2: null,
      tir3: null,
    });
    expect(r.passage.joueurs[0].tir.statut).toBe('A_PASSER');
  });

  it('annule une absence : rien n’est restauré, le joueur redevient à passer', async () => {
    const { repo, presence, annuler } = monter();
    fixer(repo);
    const { saisieId } = await presence.execute({
      taJoueurId: 2,
      atelier: 'glisse',
      absent: true,
      saisiPar: 5,
    });
    const r = await annuler.execute({ saisieId: saisieId!, saisiPar: 5 });
    expect(repo.restaurations).toEqual([null]);
    expect(r.passage.joueurs[0].glisse.statut).toBe('A_PASSER');
  });

  it('gardien : restaure le temps du RESULTAT précédent (feature 2 sans instantané)', async () => {
    const { repo, tempsGardien, annuler } = monter();
    fixer(repo);
    await tempsGardien.execute({
      taJoueurId: 30,
      atelier: 'gardien_gammes',
      tempsMs: 21_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    await tempsGardien.execute({
      taJoueurId: 30,
      atelier: 'gardien_gammes',
      tempsMs: 25_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    await annuler.execute({ saisieId: 2, saisiPar: 5 });
    expect(repo.restaurations[0]).toEqual({
      gardienTimeAtelier: 21_000,
      gardienTempsAtelier: '0:00:21:000',
    });
    expect(repo.joueurs.get(30)!.gardienTimeAtelier).toBe(21_000);
    // Après annulation de la 2, la 1 redevient la dernière du couple : annulable à son tour.
    await annuler.execute({ saisieId: 1, saisiPar: 5 });
    expect(repo.joueurs.get(30)!.gardienTimeAtelier).toBe(0);
  });

  it('gardien sans résultat précédent : temps remis à vide', async () => {
    const { repo, tempsGardien, annuler } = monter();
    fixer(repo);
    await tempsGardien.execute({
      taJoueurId: 30,
      atelier: 'gardien_vitesse',
      tempsMs: 13_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    await annuler.execute({ saisieId: 1, saisiPar: 5 });
    expect(repo.joueurs.get(30)!.gardienTimeVitesse).toBe(0);
  });

  it('refus 409 : expirée (> 15 s), dépassée, déjà annulée, non annulable ; aucune écriture', async () => {
    const { repo, enregistrer, presence, annuler } = monter();
    fixer(repo);
    const a = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 14_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    const b = await enregistrer.execute({
      taJoueurId: 2,
      atelier: 'vitesse',
      tempsMs: 15_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    await expect(
      annuler.execute({ saisieId: a.saisieId, saisiPar: 5 }),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'SAISIE_DEPASSEE' },
    });
    await annuler.execute({ saisieId: b.saisieId, saisiPar: 5 });
    await expect(
      annuler.execute({ saisieId: b.saisieId, saisiPar: 5 }),
    ).rejects.toMatchObject({
      response: { code: 'DEJA_ANNULEE' },
    });
    await presence.execute({
      taJoueurId: 3,
      atelier: 'vitesse',
      absent: true,
      saisiPar: 5,
    });
    const present = await presence.execute({
      taJoueurId: 3,
      atelier: 'vitesse',
      absent: false,
      saisiPar: 5,
    });
    await expect(
      annuler.execute({ saisieId: present.saisieId!, saisiPar: 5 }),
    ).rejects.toMatchObject({
      response: { code: 'NON_ANNULABLE' },
    });
    const c = await enregistrer.execute({
      taJoueurId: 1,
      atelier: 'vitesse',
      tempsMs: 14_000,
      source: 'CHRONO',
      saisiPar: 5,
    });
    jest.setSystemTime(maintenant + 15_001);
    await expect(
      annuler.execute({ saisieId: c.saisieId, saisiPar: 5 }),
    ).rejects.toMatchObject({
      response: { code: 'ANNULATION_EXPIREE' },
    });
    expect(repo.joueurs.get(1)!.timeVitesse).toBe(14_000);
    expect(repo.trace.filter((l) => l.nature === 'ANNULATION')).toHaveLength(1);
  });

  it('saisie inconnue ou d’une autre édition → 404 SAISIE_INCONNUE', async () => {
    const { repo, annuler } = monter();
    await expect(
      annuler.execute({ saisieId: 99, saisiPar: 5 }),
    ).rejects.toMatchObject({
      status: 404,
      response: { code: 'SAISIE_INCONNUE' },
    });
    await repo.enregistrerPresence({
      editionId: 2,
      taJoueurId: 2,
      taEquipeId: 10,
      ateliers: ['vitesse'],
      absent: true,
      saisiPar: 5,
    });
    await expect(
      annuler.execute({ saisieId: 1, saisiPar: 5 }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
