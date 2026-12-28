import type { ChallengeCacheService } from '@/infrastructure/persistence/challenge-cache.service';
import type {
  CandidatJ1,
  TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import {
  ChallengeFinalesRepositoryMemoire,
  ChallengeSaisieRepositoryMemoire,
  contexte,
  notifierFactice,
} from '../__fixtures__/challenge-saisie.fixtures';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { AnnulerSaisieUseCase } from './annuler-saisie.usecase';
import { GetFinalesVitesseUseCase } from './get-finales-vitesse.usecase';
import { GetPassageEquipeUseCase } from './get-passage-equipe.usecase';
import { RouvrirCourseFinaleUseCase } from './rouvrir-course-finale.usecase';
import { ValiderCourseFinaleUseCase } from './valider-course-finale.usecase';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — critères 2 et 3, use cases de saisie.

/** 12 équipes, 2 joueurs chacune : l'id est le rang J1 (équipe e : rangs e et 25 − e). */
const candidats = (n = 24): CandidatJ1[] =>
  Array.from({ length: n }, (_, i) => i + 1).map((r) => ({
    taJoueurId: r,
    taEquipeId: r <= 12 ? r : 25 - r,
    numero: r,
    prenom: `P${r}`,
    nom: `N${r}`,
    tempsJ1Ms: 10_000 + r,
  }));

function monter(liste = candidats()) {
  const socle = new ChallengeSaisieRepositoryMemoire();
  const repo = new ChallengeFinalesRepositoryMemoire(
    liste,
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
  /** Valide une course dans l'ordre donné, ou dans l'ordre des couloirs. */
  const courir = async (tour: TourFinale, numero: number, ordre?: number[]) => {
    const course = (await lire.execute()).tours[tour].courses[numero - 1];
    const ids = ordre ?? course.partants.map((p) => p.taJoueurId);
    return valider.execute({
      tour,
      numero,
      arrivees: ids.map((taJoueurId, i) => ({
        taJoueurId,
        place: i + 1,
        abandon: false,
      })),
      saisiPar: 5,
    });
  };
  const courirQuarts = async () => {
    for (let q = 1; q <= 8; q++) await courir('QF', q);
  };
  return {
    socle,
    repo,
    ctx,
    notifier,
    lire,
    valider,
    rouvrir,
    courir,
    courirQuarts,
  };
}

const code = (status: number, c: string) => ({ status, response: { code: c } });

describe('GetFinalesVitesseUseCase', () => {
  it('avant toute course : 24 qualifiés provisoires, noms, équipes, quart et prochaine course', async () => {
    const { lire, repo } = monter();
    const f = await lire.execute();
    expect(f).toMatchObject({
      saisieOuverte: true,
      fige: false,
      figeLe: null,
      classementFinal: null,
    });
    expect(f.qualifies).toHaveLength(24);
    expect(f.qualifies[23]).toEqual({
      taJoueurId: 24,
      numero: 24,
      prenom: 'P24',
      nom: 'N24',
      taEquipeId: 1,
      equipeNom: 'Équipe-1',
      rangJ1: 24,
      tempsJ1Ms: 10_024,
      quart: 1,
    });
    expect(f.tours.QF.courses[0].partants.map((p) => p.taJoueurId)).toEqual([
      1, 9, 24,
    ]);
    expect(f.prochaineCourse).toEqual({ tour: 'QF', numero: 1 });
    expect(f.anomalies.equipesIncompletes).toEqual([]);
    expect(repo.validations).toEqual([]);
  });

  it('une correction du J1 met à jour la composition tant que rien n’est figé', async () => {
    const { lire, repo } = monter();
    repo.candidats = candidats().map((c) =>
      c.taJoueurId === 24 ? { ...c, tempsJ1Ms: 9_000 } : c,
    );
    expect(
      (await lire.execute()).tours.QF.courses[0].partants[0].taJoueurId,
    ).toBe(24);
  });

  it('équipe à un seul temps : signalée, 23 qualifiés sans repêchage', async () => {
    const { lire } = monter(candidats(23));
    const f = await lire.execute();
    expect(f.qualifies).toHaveLength(23);
    expect(f.anomalies.equipesIncompletes).toEqual([
      { taEquipeId: 1, nom: 'Équipe-1', tempsSaisis: 1 },
    ]);
  });

  it('équipe sans nom connu : libellé de secours', async () => {
    const { lire, repo } = monter();
    repo.equipes = [];
    expect((await lire.execute()).qualifies[0].equipeNom).toBe('Équipe 1');
  });

  it('refus : migration absente 503, moins de 8 qualifiés 409 ; une autre erreur est propagée', async () => {
    const a = monter();
    a.repo.tables = false;
    await expect(a.lire.execute()).rejects.toMatchObject(
      code(503, 'CHALLENGE_SAISIE_INDISPONIBLE'),
    );
    await expect(monter(candidats(7)).lire.execute()).rejects.toMatchObject(
      code(409, 'FINALES_IMPOSSIBLES'),
    );
    const b = monter();
    jest.spyOn(b.repo, 'lireCandidatsJ1').mockRejectedValue(new Error('db'));
    await expect(b.lire.execute()).rejects.toThrow('db');
  });

  it('tournoi non démarré : lecture permise, écritures refusées (409)', async () => {
    const m = monter();
    m.socle.edition = { id: 3, etape: 'INSCRIPTIONS_CLOTUREES' };
    expect((await m.lire.execute()).saisieOuverte).toBe(false);
    await expect(m.courir('QF', 1)).rejects.toMatchObject(
      code(409, 'CHALLENGE_NON_DEMARRE'),
    );
    await expect(
      m.rouvrir.execute({ tour: 'QF', numero: 1, saisiPar: 5 }),
    ).rejects.toMatchObject(code(409, 'CHALLENGE_NON_DEMARRE'));
  });
});

describe('ValiderCourseFinaleUseCase', () => {
  it('1re course : fige le tirage, enregistre couloir et équipe, notifie, avance à QF2', async () => {
    const { courir, repo, notifier } = monter();
    const f = await courir('QF', 1, [9, 24, 1]);
    expect(repo.validations).toHaveLength(1);
    expect(repo.validations[0]).toMatchObject({
      editionId: 3,
      discipline: 'vitesse_joueurs',
      tour: 'QF',
      numero: 1,
      saisiPar: 5,
      arrivees: [
        { taJoueurId: 9, place: 1, abandon: false, couloir: 2, taEquipeId: 9 },
        { taJoueurId: 24, place: 2, abandon: false, couloir: 3, taEquipeId: 1 },
        { taJoueurId: 1, place: 3, abandon: false, couloir: 1, taEquipeId: 1 },
      ],
    });
    expect(repo.validations[0].tirageAFiger).toHaveLength(24);
    expect(f).toMatchObject({
      fige: true,
      prochaineCourse: { tour: 'QF', numero: 2 },
    });
    expect(f.figeLe).toEqual(expect.any(String));
    expect(f.tours.QF).toMatchObject({ validees: 1, total: 8 });
    expect(f.tours.QF.courses[0].qualifies).toEqual([9]);
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
  });

  it('2e course : le tirage n’est pas refigé, et une correction du J1 ne change plus rien', async () => {
    const { courir, repo } = monter();
    await courir('QF', 1);
    repo.candidats = [];
    const f = await courir('QF', 2);
    expect(repo.validations[1].tirageAFiger).toBeNull();
    expect(f.qualifies).toHaveLength(24);
  });

  it('critère 2 : 8 quarts → demies en serpentin → finale → vainqueur', async () => {
    const { courir, courirQuarts, lire } = monter();
    await courirQuarts();
    let f = await lire.execute();
    expect(
      f.tours.DF.courses.map((c) => c.partants.map((p) => p.taJoueurId)),
    ).toEqual([
      [1, 4, 5, 8],
      [2, 3, 6, 7],
    ]);
    await courir('DF', 1, [8, 5, 4, 1]);
    f = await courir('DF', 2);
    expect(f.tours.F.courses[0].partants.map((p) => p.taJoueurId)).toEqual([
      2, 3, 5, 8,
    ]);
    f = await courir('F', 1, [5, 8, 2, 3]);
    expect(f.classementFinal?.map((c) => [c.place, c.nom])).toEqual([
      [1, 'N5'],
      [2, 'N8'],
      [3, 'N2'],
      [4, 'N3'],
    ]);
    expect(f.prochaineCourse).toBeNull();
  });

  it('refus : course inconnue 404, en attente 409, déjà validée 409, arrivées invalides 422 ; rien n’est écrit', async () => {
    const { courir, valider, repo, notifier } = monter();
    const tenter = (tour: TourFinale, numero: number, arrivees: never[] = []) =>
      valider.execute({ tour, numero, arrivees, saisiPar: 5 });
    await expect(tenter('QF', 9)).rejects.toMatchObject(
      code(404, 'COURSE_INCONNUE'),
    );
    await expect(tenter('DF', 1)).rejects.toMatchObject(
      code(409, 'COURSE_EN_ATTENTE'),
    );
    await expect(tenter('QF', 1)).rejects.toMatchObject(
      code(422, 'COUREUR_INCONNU'),
    );
    await expect(courir('QF', 1, [1, 9, 23])).rejects.toMatchObject(
      code(422, 'COUREUR_INCONNU'),
    );
    expect(repo.validations).toEqual([]);
    expect(notifier.notifier).not.toHaveBeenCalled();
    await courir('QF', 1);
    await expect(courir('QF', 1)).rejects.toMatchObject(
      code(409, 'COURSE_DEJA_VALIDEE'),
    );
  });

  it('place absente du corps : traitée comme un couloir vide (422)', async () => {
    const { valider } = monter();
    const arrivees = [1, 9, 24].map((taJoueurId) => ({
      taJoueurId,
      place: undefined as never,
      abandon: false,
    }));
    await expect(
      valider.execute({ tour: 'QF', numero: 1, arrivees, saisiPar: 5 }),
    ).rejects.toMatchObject(code(422, 'PLACE_MANQUANTE'));
  });

  it('deux tablettes en même temps : 409 pour la seconde ; une autre erreur est propagée', async () => {
    const { courir, repo, notifier } = monter();
    jest.spyOn(repo, 'lireResultats').mockResolvedValue([]); // état lu avant l'écriture de l'autre
    await courir('QF', 1);
    await expect(courir('QF', 1)).rejects.toMatchObject(
      code(409, 'COURSE_DEJA_VALIDEE'),
    );
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
    jest.spyOn(repo, 'validerCourse').mockRejectedValue(new Error('db'));
    await expect(courir('QF', 2)).rejects.toThrow('db');
  });
});

describe('RouvrirCourseFinaleUseCase', () => {
  const tout = async () => {
    const m = monter();
    await m.courirQuarts();
    await m.courir('DF', 1);
    await m.courir('DF', 2);
    await m.courir('F', 1);
    m.notifier.notifier.mockClear();
    return m;
  };

  it('critère 3 : rouvrir un quart vide les demies et la finale, le reste est conservé', async () => {
    const { rouvrir, repo, lire, notifier } = await tout();
    expect(
      (await lire.execute()).tours.QF.courses[2].dependantesValidees,
    ).toHaveLength(3);
    const f = await rouvrir.execute({ tour: 'QF', numero: 3, saisiPar: 6 });
    expect(repo.reouvertures).toEqual([
      {
        editionId: 3,
        discipline: 'vitesse_joueurs',
        cause: { tour: 'QF', numero: 3 },
        saisiPar: 6,
        courses: [
          { tour: 'QF', numero: 3 },
          { tour: 'DF', numero: 1 },
          { tour: 'DF', numero: 2 },
          { tour: 'F', numero: 1 },
        ],
      },
    ]);
    expect(f.tours.QF.validees).toBe(7);
    expect(
      [...f.tours.DF.courses, ...f.tours.F.courses].map((c) => [
        c.statut,
        c.partants,
      ]),
    ).toEqual(Array(3).fill(['EN_ATTENTE', []]));
    expect(f).toMatchObject({
      fige: true,
      classementFinal: null,
      prochaineCourse: { tour: 'QF', numero: 3 },
    });
    expect(notifier.notifier).toHaveBeenCalledTimes(1);
  });

  it('rouvrir une demie ne vide que la finale ; un autre vainqueur recompose les demies', async () => {
    const { rouvrir, courir, lire } = await tout();
    let f = await rouvrir.execute({ tour: 'DF', numero: 1, saisiPar: 5 });
    expect([
      f.tours.QF.validees,
      f.tours.DF.validees,
      f.tours.F.validees,
    ]).toEqual([8, 1, 0]);
    await rouvrir.execute({ tour: 'QF', numero: 1, saisiPar: 5 });
    await courir('QF', 1, [24, 1, 9]);
    f = await lire.execute();
    expect(
      f.tours.DF.courses.map((c) => c.partants.map((p) => p.taJoueurId)),
    ).toEqual([
      [2, 5, 6, 24],
      [3, 4, 7, 8],
    ]);
  });

  it('dernière course validée rouverte : le tirage redevient calculé en direct', async () => {
    const { courir, rouvrir, repo } = monter();
    await courir('QF', 1);
    repo.candidats = candidats(23);
    const f = await rouvrir.execute({ tour: 'QF', numero: 1, saisiPar: 5 });
    expect(f).toMatchObject({ fige: false, figeLe: null });
    expect(f.qualifies).toHaveLength(23);
  });

  it('refus : course inconnue 404, non validée 409 ; migration absente 503', async () => {
    const { rouvrir, repo, notifier } = monter();
    await expect(
      rouvrir.execute({ tour: 'F', numero: 2, saisiPar: 5 }),
    ).rejects.toMatchObject(code(404, 'COURSE_INCONNUE'));
    await expect(
      rouvrir.execute({ tour: 'QF', numero: 1, saisiPar: 5 }),
    ).rejects.toMatchObject(code(409, 'COURSE_NON_VALIDEE'));
    repo.tables = false;
    await expect(
      rouvrir.execute({ tour: 'QF', numero: 1, saisiPar: 5 }),
    ).rejects.toMatchObject(code(503, 'CHALLENGE_SAISIE_INDISPONIBLE'));
    expect(repo.reouvertures).toEqual([]);
    expect(notifier.notifier).not.toHaveBeenCalled();
  });
});

describe('Temps réel et trace', () => {
  it('valider puis rouvrir forcent chacun le recalcul du snapshot, donc l’événement SSE', async () => {
    const m = monter();
    const refresh = jest.fn().mockResolvedValue({ changed: true });
    const notifier = new NotifierChallengeService({
      refresh,
    } as unknown as ChallengeCacheService);
    const valider = new ValiderCourseFinaleUseCase(
      m.repo,
      m.ctx,
      notifier,
      m.lire,
    );
    const rouvrir = new RouvrirCourseFinaleUseCase(
      m.repo,
      m.ctx,
      notifier,
      m.lire,
    );
    await valider.execute({
      tour: 'QF',
      numero: 1,
      saisiPar: 5,
      arrivees: [1, 9, 24].map((taJoueurId, i) => ({
        taJoueurId,
        place: i + 1,
        abandon: false,
      })),
    });
    await rouvrir.execute({ tour: 'QF', numero: 1, saisiPar: 5 });
    expect(refresh.mock.calls).toEqual([[true], [true]]);
  });

  it('la trace d’une arrivée de finale ne s’annule pas par « Annuler » (409)', async () => {
    const { socle, ctx, notifier } = monter();
    socle.trace.push({
      id: 1,
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 1,
      atelier: 'vitesse_finale' as never,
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
    expect(socle.trace).toHaveLength(1);
  });
});
