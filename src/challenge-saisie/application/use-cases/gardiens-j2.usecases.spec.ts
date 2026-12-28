import type { ChallengeCacheService } from '@/infrastructure/persistence/challenge-cache.service';
import type { TourFinale } from '@/domain/challenge/services/finales-vitesse';
import {
  ChallengeFinalesRepositoryMemoire,
  ChallengeMitrailletteRepositoryMemoire,
  ChallengeSaisieRepositoryMemoire,
  contexte,
  joueur,
  notifierFactice,
} from '../__fixtures__/challenge-saisie.fixtures';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { AnnulerSaisieUseCase } from './annuler-saisie.usecase';
import { EnregistrerMitrailletteUseCase } from './enregistrer-mitraillette.usecase';
import { GetFinalesVitesseUseCase } from './get-finales-vitesse.usecase';
import { GetMitrailletteUseCase } from './get-mitraillette.usecase';
import { GetPassageEquipeUseCase } from './get-passage-equipe.usecase';
import { MarquerPresenceMitrailletteUseCase } from './marquer-presence-mitraillette.usecase';
import { RouvrirCourseFinaleUseCase } from './rouvrir-course-finale.usecase';
import { UpdateParametresChallengeUseCase } from './update-parametres-challenge.usecase';
import { ValiderCourseFinaleUseCase } from './valider-course-finale.usecase';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — use cases de saisie.

const code = (status: number, c: string) => ({ status, response: { code: c } });

describe('Finale vitesse des gardiens', () => {
  const discipline = 'vitesse_gardiens' as const;

  function monter(n = 12) {
    const socle = new ChallengeSaisieRepositoryMemoire();
    const repo = new ChallengeFinalesRepositoryMemoire(
      Array.from({ length: n }, (_, i) => i + 1).map((r) => ({
        taJoueurId: r,
        taEquipeId: r,
        numero: r,
        prenom: `P${r}`,
        nom: `N${r}`,
        tempsJ1Ms: 10_000 + r,
      })),
      Array.from({ length: 12 }, (_, i) => ({
        taEquipeId: i + 1,
        nom: `Équipe-${i + 1}`,
      })),
    );
    const ctx = contexte(socle);
    const notifier = notifierFactice();
    const lire = new GetFinalesVitesseUseCase(repo, ctx);
    const valider = new ValiderCourseFinaleUseCase(repo, ctx, notifier, lire);
    const rouvrir = new RouvrirCourseFinaleUseCase(repo, ctx, notifier, lire);
    const courir = (tour: TourFinale, numero: number, ordre: number[]) =>
      valider.execute({
        discipline,
        tour,
        numero,
        arrivees: ordre.map((taJoueurId, i) => ({
          taJoueurId,
          place: i + 1,
          abandon: false,
        })),
        saisiPar: 5,
      });
    return { socle, repo, ctx, notifier, lire, rouvrir, courir };
  }

  it('critère 1 : 12 qualifiés, 4 demies de 3, finale à 4 remplie, classement 1 à 4', async () => {
    const { lire, courir, repo, notifier } = monter();
    const lecture = jest.spyOn(repo, 'lireCandidatsJ1');
    let f = await lire.execute(discipline);
    expect(lecture).toHaveBeenCalledWith(discipline);
    expect(f).toMatchObject({ discipline, fige: false });
    expect(f.qualifies).toHaveLength(12);
    expect(f.tours.QF).toEqual({ courses: [], validees: 0, total: 0 });
    expect(
      f.tours.DF.courses.map((c) => c.partants.map((p) => p.taJoueurId)),
    ).toEqual([
      [1, 8, 9],
      [2, 7, 10],
      [3, 6, 11],
      [4, 5, 12],
    ]);
    await courir('DF', 1, [9, 1, 8]);
    await courir('DF', 2, [2, 7, 10]);
    await courir('DF', 3, [3, 6, 11]);
    f = await courir('DF', 4, [4, 5, 12]);
    expect(f.prochaineCourse).toEqual({ tour: 'F', numero: 1 });
    expect(f.tours.F.courses[0].partants.map((p) => p.taJoueurId)).toEqual([
      2, 3, 4, 9,
    ]);
    f = await courir('F', 1, [9, 4, 3, 2]);
    expect(f.classementFinal!.map((c) => [c.place, c.nom])).toEqual([
      [1, 'N9'],
      [2, 'N4'],
      [3, 'N3'],
      [4, 'N2'],
    ]);
    expect(repo.validations.map((v) => v.discipline)).toEqual(
      Array(5).fill(discipline),
    );
    expect(repo.validations[0].tirageAFiger).toHaveLength(12);
    expect(repo.validations[1].tirageAFiger).toBeNull();
    expect(notifier.notifier).toHaveBeenCalledTimes(5);
  });

  it('rouvrir une demie : seule la finale des gardiens est vidée', async () => {
    const { rouvrir, courir, repo } = monter();
    await courir('DF', 1, [1, 8, 9]);
    await courir('DF', 2, [2, 7, 10]);
    await courir('DF', 3, [3, 6, 11]);
    await courir('DF', 4, [4, 5, 12]);
    await courir('F', 1, [1, 2, 3, 4]);
    const f = await rouvrir.execute({
      discipline,
      tour: 'DF',
      numero: 2,
      saisiPar: 6,
    });
    expect(repo.reouvertures[0]).toMatchObject({
      discipline,
      courses: [
        { tour: 'DF', numero: 2 },
        { tour: 'F', numero: 1 },
      ],
    });
    expect([f.tours.DF.validees, f.tours.F.validees]).toEqual([3, 0]);
    expect(f.prochaineCourse).toEqual({ tour: 'DF', numero: 2 });
  });

  it('équipe sans temps de gardien : signalée, avec un seul attendu', async () => {
    const f = await monter(11).lire.execute(discipline);
    expect(f.anomalies.equipesIncompletes).toEqual([
      { taEquipeId: 12, nom: 'Équipe-12', tempsSaisis: 0 },
    ]);
  });

  it('refus : quart inconnu 404, finale en attente 409, moins de 4 gardiens 409', async () => {
    const { courir } = monter();
    await expect(courir('QF', 1, [1])).rejects.toMatchObject(
      code(404, 'COURSE_INCONNUE'),
    );
    await expect(courir('F', 1, [1])).rejects.toMatchObject(
      code(409, 'COURSE_EN_ATTENTE'),
    );
    const refus = monter(3).lire.execute(discipline);
    await expect(refus).rejects.toMatchObject(code(409, 'FINALES_IMPOSSIBLES'));
    await expect(refus).rejects.toMatchObject({
      response: { message: expect.stringContaining('au moins 4') as string },
    });
  });

  it('la trace d’une course de gardiens ne s’annule pas par « Annuler »', async () => {
    const { socle, ctx, notifier } = monter();
    socle.trace.push({
      id: 1,
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 1,
      atelier: 'vitesse_finale_gardiens' as never,
      nature: 'RESULTAT',
      tempsMs: null,
      details: null,
      annuleId: null,
      saisiPar: 5,
      saisiLe: new Date(),
    });
    const annuler = new AnnulerSaisieUseCase(
      socle,
      ctx,
      notifier,
      new GetPassageEquipeUseCase(socle, ctx),
    );
    await expect(
      annuler.execute({ saisieId: 1, saisiPar: 5 }),
    ).rejects.toMatchObject(code(409, 'NON_ANNULABLE'));
  });
});

describe('Mitraillette', () => {
  /** Gammes : 1 (20 s), 2 (30 s), 3 (40 s), 4 sans temps → ordre 4, 3, 2, 1. */
  function monter() {
    const socle = new ChallengeSaisieRepositoryMemoire([
      joueur({ id: 1, gardienTimeAtelier: 20_000 }),
      joueur({ id: 2, gardienTimeAtelier: 30_000 }),
      joueur({ id: 3, gardienTimeAtelier: 40_000 }),
      joueur({ id: 4 }),
      joueur({ id: 50, position: 'ATT' }),
    ]);
    const repo = new ChallengeMitrailletteRepositoryMemoire(socle);
    const ctx = contexte(socle);
    const notifier = notifierFactice();
    const lire = new GetMitrailletteUseCase(repo, socle, ctx);
    const enregistrer = new EnregistrerMitrailletteUseCase(
      repo,
      socle,
      ctx,
      notifier,
      lire,
    );
    const presence = new MarquerPresenceMitrailletteUseCase(
      socle,
      ctx,
      notifier,
      lire,
    );
    const annuler = new AnnulerSaisieUseCase(
      socle,
      ctx,
      notifier,
      new GetPassageEquipeUseCase(socle, ctx),
    );
    return {
      socle,
      repo,
      ctx,
      notifier,
      lire,
      passer: (taJoueurId: number, buts: unknown) =>
        enregistrer.execute({ taJoueurId, buts, saisiPar: 5 }),
      marquer: (taJoueurId: number, absent: boolean) =>
        presence.execute({ taJoueurId, absent, saisiPar: 5 }),
      annuler: (saisieId: number) => annuler.execute({ saisieId, saisiPar: 5 }),
    };
  }
  const statuts = (m: {
    gardiens: { statut: string; buts: number | null }[];
  }) => m.gardiens.map((g) => (g.statut === 'SAISI' ? g.buts : g.statut));

  it('ordre inverse des gammes, joueurs de champ exclus, rien de classé au départ', async () => {
    const m = await monter().lire.execute();
    expect(m).toMatchObject({
      editionId: 3,
      saisieOuverte: true,
      penaliteButS: 5,
      classement: [],
      file: { enPiste: 4, suivant: 3, restants: 4, passes: 0, total: 4 },
    });
    expect(m.gardiens.map((g) => g.taJoueurId)).toEqual([4, 3, 2, 1]);
    expect(m.gardiens[1]).toEqual({
      taJoueurId: 3,
      numero: 3,
      prenom: 'Prenom3',
      nom: 'Nom3',
      taEquipeId: 10,
      equipeNom: 'Rennes',
      tempsGammesMs: 40_000,
      statut: 'A_PASSER',
      buts: null,
    });
  });

  it('passage complet : avance seul, 0 but compte, dernier résultat retenu au repassage', async () => {
    const { passer, notifier, repo, socle } = monter();
    let { mitraillette: m, saisieId } = await passer(4, 0);
    expect(saisieId).toBe(1);
    expect(m.file).toMatchObject({ enPiste: 3, passes: 1 });
    expect(statuts(m)).toEqual([0, 'A_PASSER', 'A_PASSER', 'A_PASSER']);
    await passer(3, 2);
    await passer(2, 2);
    ({ mitraillette: m } = await passer(1, 6));
    expect(m.file).toMatchObject({ enPiste: null, restants: 0, passes: 4 });
    ({ mitraillette: m } = await passer(1, 1));
    expect(
      m.classement.map((c) => [c.rang, c.taJoueurId, c.buts, c.resultatMs]),
    ).toEqual([
      [1, 4, 0, 0],
      [2, 1, 1, 5_000],
      [3, 2, 2, 10_000],
      [4, 3, 2, 10_000],
    ]);
    expect(repo.nbButs.get(1)).toBe(1);
    expect(socle.trace).toHaveLength(5); // le premier passage reste tracé
    expect(notifier.notifier).toHaveBeenCalledTimes(5);
  });

  it('critère 3 : pénalité de 5 à 4 s → classement recalculé et événement SSE', async () => {
    const { passer, lire, socle } = monter();
    await passer(4, 3);
    const refresh = jest.fn().mockResolvedValue({ changed: true });
    await new UpdateParametresChallengeUseCase(
      socle,
      new NotifierChallengeService({
        refresh,
      } as unknown as ChallengeCacheService),
    ).execute(3, { penaliteButS: 4 });
    expect(await lire.execute()).toMatchObject({
      penaliteButS: 4,
      classement: [{ buts: 3, resultatMs: 12_000 }],
    });
    expect(refresh).toHaveBeenCalledWith(true);
  });

  it('absent : sauté puis remis dans la file ; redemander le même état n’écrit rien', async () => {
    const { marquer, socle, notifier } = monter();
    expect((await marquer(4, true)).file).toMatchObject({
      enPiste: 3,
      restants: 3,
      passes: 0,
    });
    await marquer(4, true);
    expect(socle.trace).toHaveLength(1);
    expect((await marquer(4, false)).file.enPiste).toBe(4);
    await marquer(4, false);
    expect(socle.trace.map((l) => [l.atelier, l.nature])).toEqual([
      ['gardien_mitraillette', 'ABSENT'],
      ['gardien_mitraillette', 'PRESENT'],
    ]);
    expect(notifier.notifier).toHaveBeenCalledTimes(2);
  });

  it('gardien déjà passé : « Absent » est sans effet ; un absent peut être saisi directement', async () => {
    const { passer, marquer } = monter();
    await passer(4, 2);
    expect(statuts(await marquer(4, true))[0]).toBe(2);
    await marquer(3, true);
    expect(statuts((await passer(3, 1)).mitraillette)).toEqual([
      2,
      1,
      'A_PASSER',
      'A_PASSER',
    ]);
  });

  it('annuler une première saisie : à passer ; annuler un repassage : buts précédents', async () => {
    const { passer, annuler, lire, socle } = monter();
    const { saisieId } = await passer(4, 3);
    await annuler(saisieId);
    expect((await lire.execute()).file.enPiste).toBe(4);
    await passer(4, 3);
    await annuler((await passer(4, 9)).saisieId);
    expect(statuts(await lire.execute())[0]).toBe(3);
    // null : jamais passé ; 3 : premier passage.
    expect(socle.restaurations.at(-1)).toEqual({ gardienNbBut: 3 });
  });

  it('refus : buts invalides 422, joueur de champ 422, inconnu 404 ; rien n’est écrit', async () => {
    const { passer, marquer, socle, notifier } = monter();
    for (const buts of [-1, 51, 2.5, '3']) {
      await expect(passer(4, buts)).rejects.toMatchObject(
        code(422, 'BUTS_INVALIDES'),
      );
    }
    for (const appel of [passer(50, 1), marquer(50, true)]) {
      await expect(appel).rejects.toMatchObject(
        code(422, 'ATELIER_HORS_POSTE'),
      );
    }
    for (const appel of [passer(99, 1), marquer(99, true)]) {
      await expect(appel).rejects.toMatchObject(code(404, 'JOUEUR_INCONNU'));
    }
    expect(socle.trace).toEqual([]);
    expect(notifier.notifier).not.toHaveBeenCalled();
  });

  it('tournoi non démarré : lecture permise, écritures refusées 409', async () => {
    const { passer, marquer, lire, socle } = monter();
    socle.edition = { id: 3, etape: 'INSCRIPTIONS_CLOTUREES' };
    expect((await lire.execute()).saisieOuverte).toBe(false);
    for (const appel of [passer(4, 1), marquer(4, true)]) {
      await expect(appel).rejects.toMatchObject(
        code(409, 'CHALLENGE_NON_DEMARRE'),
      );
    }
  });
});
