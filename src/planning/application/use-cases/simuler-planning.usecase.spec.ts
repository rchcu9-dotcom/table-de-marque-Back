import { SimulerPlanningUseCase } from './simuler-planning.usecase';
import { GetActivitesCatalogueUseCase } from './activite-catalogue/get-activites-catalogue.usecase';
import { GenerationMatchsService } from '../services/generation-matchs.service';
import { PlacementActivitesService } from '../services/placement-activites.service';
import { VerificationPlanningService } from '../services/verification-planning.service';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { FormatPhaseFinale } from '../../domain/enums/format-phase-finale.enum';
import { CreneauActivite } from '../../domain/entities/creneau-activite.entity';
import { ActiviteCatalogue } from '../../domain/entities/activite-catalogue.entity';
import {
  DEFAULT_NB_PATINOIRES,
  buildDefaultMinGap,
} from '../services/default-parametres';
import {
  makeActiviteCatalogue,
  makeCreneauActivite,
  makeEquipe,
  makeEquipesReelles,
  makeJour,
  makeParametresSportifs,
} from '../services/__fixtures__/planning.fixtures';

const REPAS_ID = 10;
const CHALLENGE_ID = 20;
const JOUR1_DATE = new Date('2026-05-23T00:00:00.000Z');
const JOUR2_DATE = new Date('2026-05-24T00:00:00.000Z');
const JOUR3_DATE = new Date('2026-05-25T00:00:00.000Z');

function makePrisma(
  max5v5: number | null = null,
  max3v3: number | null = null,
) {
  return {
    taMatch: {
      aggregate: jest.fn().mockImplementation(({ where }: any) => {
        const value = where.numMatch.lte !== undefined ? max5v5 : max3v3;
        return Promise.resolve({ _max: { numMatch: value } });
      }),
    },
  };
}

function defaultCatalogue(): ActiviteCatalogue[] {
  return [
    makeActiviteCatalogue({
      id: REPAS_ID,
      label: 'Repas',
      capaciteParallele: 4,
    }),
    makeActiviteCatalogue({
      id: CHALLENGE_ID,
      label: 'Challenge',
      capaciteParallele: 1,
    }),
  ];
}

/** N créneaux Repas identiques (même date/heure), pour peupler un jour donné. */
function creneauxRepas(date: Date, n: number, idOffset = 0): CreneauActivite[] {
  return Array.from({ length: n }, (_, i) =>
    makeCreneauActivite({
      id: 100 + idOffset + i,
      activiteId: REPAS_ID,
      date,
      heureDebut: new Date(date.getTime() + 12 * 3_600_000 + i * 60_000),
      dureeMin: 40,
    }),
  );
}

function makeUseCase(
  overrides: {
    jours?: ReturnType<typeof makeJour>[];
    parametres?: ReturnType<typeof makeParametresSportifs>;
    equipes?: ReturnType<typeof makeEquipesReelles>;
    nbFictif?: number;
    prisma?: ReturnType<typeof makePrisma>;
    activitesCatalogue?: ActiviteCatalogue[];
    creneaux?: CreneauActivite[];
  } = {},
) {
  const joursRepository = {
    findByEdition: jest
      .fn()
      .mockResolvedValue(
        overrides.jours ?? [makeJour({ numeroJour: 1, date: JOUR1_DATE })],
      ),
  };
  const getParametresSportifs = {
    execute: jest
      .fn()
      .mockResolvedValue(overrides.parametres ?? makeParametresSportifs()),
  };
  const equipesSimulation = {
    resoudre: jest.fn().mockResolvedValue({
      equipes: overrides.equipes ?? makeEquipesReelles(4),
      nbReel:
        (overrides.equipes ?? makeEquipesReelles(4)).length -
        (overrides.nbFictif ?? 0),
      nbFictif: overrides.nbFictif ?? 0,
    }),
  };
  const prisma = overrides.prisma ?? makePrisma(0, 100);
  const cache = new PlanningSimulationCacheService();

  const activiteCatalogueRepository = {
    findByEdition: jest
      .fn()
      .mockResolvedValue(overrides.activitesCatalogue ?? defaultCatalogue()),
    create: jest
      .fn()
      .mockResolvedValueOnce(
        makeActiviteCatalogue({ id: REPAS_ID, label: 'Repas' }),
      )
      .mockResolvedValueOnce(
        makeActiviteCatalogue({ id: CHALLENGE_ID, label: 'Challenge' }),
      ),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const getActivitesCatalogue = new GetActivitesCatalogueUseCase(
    activiteCatalogueRepository as any,
  );

  const creneauActiviteRepository = {
    findLibresByEdition: jest.fn().mockResolvedValue(overrides.creneaux ?? []),
  };

  const useCase = new SimulerPlanningUseCase(
    prisma as any,
    joursRepository as any,
    creneauActiviteRepository as any,
    getParametresSportifs as any,
    getActivitesCatalogue,
    equipesSimulation as any,
    new GenerationMatchsService(),
    new PlacementActivitesService(),
    new VerificationPlanningService(),
    cache,
  );

  return {
    useCase,
    joursRepository,
    getParametresSportifs,
    equipesSimulation,
    prisma,
    cache,
    activiteCatalogueRepository,
    creneauActiviteRepository,
  };
}

function memeJour(date: Date, reference: Date): boolean {
  return (
    date.toISOString().slice(0, 10) === reference.toISOString().slice(0, 10)
  );
}

describe('SimulerPlanningUseCase', () => {
  it('génère des matchs et des activités et retourne un SimulationResult', async () => {
    const { useCase } = makeUseCase({
      parametres: makeParametresSportifs({ nbPoules: 2 }),
    });
    const result = await useCase.execute(1, {});

    expect(result.editionId).toBe(1);
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.id).toEqual(expect.any(String));
  });

  it('signale en mode.parametresParDefautUtilises les paramètres manquants', async () => {
    const { useCase } = makeUseCase({ parametres: makeParametresSportifs() });
    const result = await useCase.execute(1, {});

    expect(result.mode.parametresParDefautUtilises).toEqual(
      expect.arrayContaining([
        'nbPoules',
        'nbEquipesQualifieesParPoule',
        'formatPhaseFinale',
        'nbPatinoires',
        'dureeInterMatchMin',
        'delaiMinActivite',
      ]),
    );
  });

  it("ne signale pas un paramètre comme défaulté s'il est explicitement configuré", async () => {
    const { useCase } = makeUseCase({
      parametres: makeParametresSportifs({
        nbPoules: 4,
        nbEquipesQualifieesParPoule: 2,
        formatPhaseFinale: FormatPhaseFinale.ELIMINATION_DIRECTE,
        nbPatinoires: 2,
        dureeInterMatchMin: 5,
        delaiMinActivite: { match: { match: 60 } },
      }),
    });
    const result = await useCase.execute(1, {});

    expect(result.mode.parametresParDefautUtilises).toEqual([]);
  });

  it("signale l'absence de jours configurés et génère 3 jours par défaut", async () => {
    const { useCase, joursRepository } = makeUseCase({ jours: [] });
    joursRepository.findByEdition.mockResolvedValue([]);
    const result = await useCase.execute(1, {});

    expect(
      result.mode.parametresParDefautUtilises.some((p) =>
        p.includes('jours de compétition'),
      ),
    ).toBe(true);
  });

  it('utilise les jours fournis par le repository sans les marquer comme défaut', async () => {
    const jours = [makeJour({ numeroJour: 1, date: JOUR1_DATE })];
    const { useCase } = makeUseCase({ jours });
    const result = await useCase.execute(1, {});

    expect(
      result.mode.parametresParDefautUtilises.some((p) =>
        p.includes('jours de compétition'),
      ),
    ).toBe(false);
  });

  it('marque effectifComplete à true quand des équipes fictives ont été ajoutées', async () => {
    const { useCase } = makeUseCase({ nbFictif: 2 });
    const result = await useCase.execute(1, {});
    expect(result.mode.effectifComplete).toBe(true);
  });

  it("marque effectifComplete à false quand l'effectif est entièrement réel", async () => {
    const { useCase } = makeUseCase({ nbFictif: 0 });
    const result = await useCase.execute(1, {});
    expect(result.mode.effectifComplete).toBe(false);
  });

  it("résout le nombre d'équipes cible depuis le DTO si fourni, sinon depuis nbPlacesMax", async () => {
    const { useCase, equipesSimulation } = makeUseCase({
      parametres: makeParametresSportifs({ nbPlacesMax: 16 }),
    });

    await useCase.execute(1, { nbEquipesCible: 8 });
    expect(equipesSimulation.resoudre).toHaveBeenCalledWith(1, 8, null);

    await useCase.execute(1, {});
    expect(equipesSimulation.resoudre).toHaveBeenCalledWith(1, 16, null);
  });

  it('alloue les numéros de match à partir du maximum existant en base (5v5 et 3v3 séparément)', async () => {
    const { useCase, prisma } = makeUseCase({
      prisma: makePrisma(50, 150),
      parametres: makeParametresSportifs({ nbPoules: 2 }),
    });
    const result = await useCase.execute(1, {});

    expect(prisma.taMatch.aggregate).toHaveBeenCalledTimes(2);
    expect(result.matches.every((m) => !m.is3v3)).toBe(true);
    expect(Math.min(...result.matches.map((m) => m.numMatch))).toBe(51);
  });

  it("met en cache le résultat pour l'édition, récupérable ensuite", async () => {
    const { useCase, cache } = makeUseCase();
    const result = await useCase.execute(1, {});
    expect(cache.get(1)).toBe(result);
  });

  describe('violations structurées (spec planning-violations-3, S7)', () => {
    afterEach(() => jest.restoreAllMocks());

    it('renvoie et met en cache violationsDetail, aligné sur violations (message === violations[i])', async () => {
      const { useCase, cache } = makeUseCase({
        equipes: [
          ...makeEquipesReelles(2),
          makeEquipe({ ref: 'fictive:1', nom: 'F1', fictive: true, equipeId: null }),
          makeEquipe({ ref: 'fictive:2', nom: 'F2', fictive: true, equipeId: null }),
        ],
        nbFictif: 2,
      });

      const result = await useCase.execute(1, {});

      expect(result.violationsDetail.length).toBe(result.violations.length);
      expect(result.violationsDetail.map((v) => v.message)).toEqual(
        result.violations,
      );
      expect(result.violationsDetail[0]).toMatchObject({
        id: 'EQUIPES_FICTIVES',
        type: 'EQUIPES_FICTIVES',
        gravite: 'bloquante',
        constateMin: 2,
      });
      expect(cache.get(1)?.violationsDetail).toBe(result.violationsDetail);
    });

    it('une seule vérification : violations dérivées de verifierDetail', async () => {
      const detail = jest
        .spyOn(VerificationPlanningService.prototype, 'verifierDetail')
        .mockReturnValue([
          {
            id: 'DELAI:real:1:m:1+m:2',
            type: 'DELAI',
            gravite: 'avertissement',
            jour: 1,
            equipe: { ref: 'real:1', nom: 'Équipe 1' },
            elements: [],
            exigeMin: 10,
            constateMin: 5,
            manqueMin: 5,
            message: 'message figé',
          },
        ]);
      const texte = jest.spyOn(VerificationPlanningService.prototype, 'verifier');
      const { useCase } = makeUseCase();

      const result = await useCase.execute(1, {});

      expect(detail).toHaveBeenCalledTimes(1);
      expect(texte).not.toHaveBeenCalled();
      expect(result.violations).toEqual(['message figé']);
      expect(result.violationsDetail.map((v) => v.id)).toEqual([
        'DELAI:real:1:m:1+m:2',
      ]);
    });
  });

  describe('contexte de vérification mis en cache (spec planning-violations-1, A5)', () => {
    afterEach(() => jest.restoreAllMocks());

    it('met en cache le contexte exactement passé à verifier (paramètres configurés)', async () => {
      const verifier = jest.spyOn(
        VerificationPlanningService.prototype,
        'verifierDetail',
      );
      const jours = [makeJour({ numeroJour: 1, date: JOUR1_DATE })];
      const delaiMinActivite = { [String(REPAS_ID)]: { match: 50 } };
      const { useCase, cache } = makeUseCase({
        jours,
        parametres: makeParametresSportifs({
          nbPoules: 2,
          nbPatinoires: 2,
          delaiMinActivite,
          delaiClotureClassementMin: 15,
        }),
      });

      const result = await useCase.execute(1, {});

      const contexte = cache.getContexteVerification(1, result.id);
      expect(contexte).not.toBeNull();
      expect(contexte!.jours).toEqual(jours);
      expect(contexte!.delaiMinActivite).toEqual(delaiMinActivite);
      expect(contexte!.nbPatinoires).toBe(2);
      expect(contexte!.delaiClotureClassementMin).toBe(15);
      expect(contexte!.groupesPoule).toBeInstanceOf(Set);

      const input = verifier.mock.calls[0][0];
      expect(input.jours).toBe(contexte!.jours);
      expect(input.delaiMinActivite).toBe(contexte!.delaiMinActivite);
      expect(input.nbPatinoires).toBe(contexte!.nbPatinoires);
      expect(input.delaiClotureClassementMin).toBe(
        contexte!.delaiClotureClassementMin,
      );
      expect([...input.groupesPoule!]).toEqual([...contexte!.groupesPoule!]);
    });

    it('sans graphe : nomsGroupes vide dans le contexte et transmis à verifier (planning-violations-2, M7)', async () => {
      const verifier = jest.spyOn(
        VerificationPlanningService.prototype,
        'verifierDetail',
      );
      const { useCase, cache } = makeUseCase();

      const result = await useCase.execute(1, {});

      const contexte = cache.getContexteVerification(1, result.id)!;
      expect(contexte.nomsGroupes).toEqual(new Map());
      expect(verifier.mock.calls[0][0].nomsGroupes).toEqual(new Map());
    });

    it('met en cache les valeurs de repli calculées (jours par défaut, matrice par défaut, patinoires par défaut)', async () => {
      const verifier = jest.spyOn(
        VerificationPlanningService.prototype,
        'verifierDetail',
      );
      const { useCase, cache, joursRepository } = makeUseCase();
      joursRepository.findByEdition.mockResolvedValue([]);

      const result = await useCase.execute(1, {});

      const contexte = cache.getContexteVerification(1, result.id)!;
      expect(contexte.jours).toHaveLength(3);
      expect(contexte.delaiMinActivite).toEqual(
        buildDefaultMinGap(REPAS_ID, CHALLENGE_ID),
      );
      expect(contexte.nbPatinoires).toBe(DEFAULT_NB_PATINOIRES);
      expect(verifier.mock.calls[0][0].jours).toBe(contexte.jours);
    });

    it('une nouvelle simulation remplace le contexte de la précédente', async () => {
      const { useCase, cache } = makeUseCase();
      const premiere = await useCase.execute(1, {});
      const seconde = await useCase.execute(1, {});

      expect(cache.getContexteVerification(1, premiere.id)).toBeNull();
      expect(cache.getContexteVerification(1, seconde.id)).not.toBeNull();
    });

    it("le contexte n'apparaît pas dans le résultat renvoyé (réponse HTTP inchangée)", async () => {
      const { useCase } = makeUseCase();
      const result = await useCase.execute(1, {});

      expect(Object.keys(result)).not.toContain('contexte');
      expect(Object.keys(result)).not.toContain('groupesPoule');
    });
  });

  describe("catalogue et créneaux d'activité", () => {
    it("seed le catalogue Repas/Challenge au passage si l'édition n'en a aucun", async () => {
      const { useCase, activiteCatalogueRepository } = makeUseCase({
        activitesCatalogue: [],
      });
      await useCase.execute(1, {});

      expect(activiteCatalogueRepository.create).toHaveBeenCalledTimes(2);
    });

    it("récupère les créneaux LIBRE de l'édition pour peupler le placement", async () => {
      const { useCase, creneauActiviteRepository } = makeUseCase();
      await useCase.execute(1, {});

      expect(
        creneauActiviteRepository.findLibresByEdition,
      ).toHaveBeenCalledWith(1);
    });
  });

  describe('activités — jours de qualification/finale (créneaux manuels)', () => {
    it("n'assigne aucune activité de finale quand un seul jour (brassage) est configuré (non-régression)", async () => {
      const { useCase } = makeUseCase({
        jours: [makeJour({ numeroJour: 1, date: JOUR1_DATE })],
        parametres: makeParametresSportifs({
          nbPoules: 2,
          nbEquipesQualifieesParPoule: 1,
          formatPhaseFinale: FormatPhaseFinale.ELIMINATION_DIRECTE,
        }),
        equipes: makeEquipesReelles(4),
        creneaux: creneauxRepas(JOUR1_DATE, 4),
      });
      const result = await useCase.execute(1, {});

      expect(result.activites.every((a) => memeJour(a.debut, JOUR1_DATE))).toBe(
        true,
      );
    });

    it('assigne une activité Repas à chaque qualifié attendu sur le jour de finale, à partir des créneaux existants ce jour-là', async () => {
      // 4 équipes, 2 poules, 1 seul qualifié par poule => 2 qualifiés => un
      // unique match de finale, 2 participants attendus le jour 2.
      const { useCase } = makeUseCase({
        jours: [
          makeJour({ numeroJour: 1, date: JOUR1_DATE }),
          makeJour({ numeroJour: 2, date: JOUR2_DATE }),
        ],
        parametres: makeParametresSportifs({
          nbPoules: 2,
          nbEquipesQualifieesParPoule: 1,
          formatPhaseFinale: FormatPhaseFinale.ELIMINATION_DIRECTE,
        }),
        equipes: makeEquipesReelles(4),
        creneaux: [
          ...creneauxRepas(JOUR1_DATE, 4),
          ...creneauxRepas(JOUR2_DATE, 2, 200),
        ],
      });
      const result = await useCase.execute(1, {});

      const repasJour2 = result.activites.filter(
        (a) => a.activiteLabel === 'Repas' && memeJour(a.debut, JOUR2_DATE),
      );
      expect(repasJour2).toHaveLength(2);
      expect(repasJour2.map((a) => a.equipeNom).sort()).toEqual([
        '1er Poule A',
        '1er Poule B',
      ]);
      expect(
        repasJour2.every((a) => a.equipeRef.startsWith('placeholder:')),
      ).toBe(true);
    });

    it("ignore les créneaux d'un autre jour : sans créneau sur le jour de finale, aucun participant n'y est assigné même si le jour de brassage en a en surplus", async () => {
      const { useCase } = makeUseCase({
        jours: [
          makeJour({ numeroJour: 1, date: JOUR1_DATE }),
          makeJour({ numeroJour: 2, date: JOUR2_DATE }),
        ],
        parametres: makeParametresSportifs({
          nbPoules: 2,
          nbEquipesQualifieesParPoule: 1,
          formatPhaseFinale: FormatPhaseFinale.ELIMINATION_DIRECTE,
        }),
        equipes: makeEquipesReelles(4),
        // Aucun créneau daté du jour 2 : seuls ceux du jour 1 existent.
        creneaux: creneauxRepas(JOUR1_DATE, 10),
      });
      const result = await useCase.execute(1, {});

      expect(result.activites.some((a) => memeJour(a.debut, JOUR2_DATE))).toBe(
        false,
      );
    });

    it("n'assigne pas plus de participants que de créneaux disponibles ce jour-là (pas de garde-fou de génération, cf. spec §4)", async () => {
      const { useCase } = makeUseCase({
        jours: [
          makeJour({ numeroJour: 1, date: JOUR1_DATE }),
          makeJour({ numeroJour: 2, date: JOUR2_DATE }),
        ],
        parametres: makeParametresSportifs({
          nbPoules: 2,
          nbEquipesQualifieesParPoule: 1,
          formatPhaseFinale: FormatPhaseFinale.ELIMINATION_DIRECTE,
        }),
        equipes: makeEquipesReelles(4),
        // 2 participants attendus le jour 2, un seul créneau disponible.
        creneaux: [
          ...creneauxRepas(JOUR1_DATE, 4),
          ...creneauxRepas(JOUR2_DATE, 1, 200),
        ],
      });
      const result = await useCase.execute(1, {});

      const repasJour2 = result.activites.filter(
        (a) => a.activiteLabel === 'Repas' && memeJour(a.debut, JOUR2_DATE),
      );
      expect(repasJour2).toHaveLength(1);
    });

    it('ne modifie pas les activités du jour de brassage selon que le jour de finale est configuré ou non', async () => {
      const parametres = makeParametresSportifs({
        nbPoules: 2,
        nbEquipesQualifieesParPoule: 1,
        formatPhaseFinale: FormatPhaseFinale.ELIMINATION_DIRECTE,
      });
      const equipes = makeEquipesReelles(4);

      const { useCase: avecFinale } = makeUseCase({
        jours: [
          makeJour({ numeroJour: 1, date: JOUR1_DATE }),
          makeJour({ numeroJour: 2, date: JOUR2_DATE }),
        ],
        parametres,
        equipes,
        creneaux: [
          ...creneauxRepas(JOUR1_DATE, 4),
          ...creneauxRepas(JOUR2_DATE, 2, 200),
        ],
      });
      const resultAvecFinale = await avecFinale.execute(1, {});

      const { useCase: sansFinale } = makeUseCase({
        jours: [makeJour({ numeroJour: 1, date: JOUR1_DATE })],
        parametres,
        equipes,
        creneaux: creneauxRepas(JOUR1_DATE, 4),
      });
      const resultSansFinale = await sansFinale.execute(1, {});

      const activitesJ1AvecFinale = resultAvecFinale.activites.filter((a) =>
        memeJour(a.debut, JOUR1_DATE),
      );
      const activitesJ1SansFinale = resultSansFinale.activites.filter((a) =>
        memeJour(a.debut, JOUR1_DATE),
      );
      expect(activitesJ1AvecFinale).toHaveLength(activitesJ1SansFinale.length);
    });

    it('ne réutilise jamais le même créneau pour deux qualifiés distincts, le même jour', async () => {
      const { useCase } = makeUseCase({
        jours: [
          makeJour({ numeroJour: 1, date: JOUR1_DATE }),
          makeJour({ numeroJour: 2, date: JOUR2_DATE }),
          makeJour({ numeroJour: 3, date: JOUR3_DATE }),
        ],
        parametres: makeParametresSportifs({
          nbPoules: 2,
          nbEquipesQualifieesParPoule: 2,
          formatPhaseFinale: FormatPhaseFinale.POULES_FINALES,
        }),
        equipes: makeEquipesReelles(4),
        creneaux: [
          ...creneauxRepas(JOUR1_DATE, 4),
          ...creneauxRepas(JOUR2_DATE, 10, 200),
          ...creneauxRepas(JOUR3_DATE, 10, 300),
        ],
      });
      const result = await useCase.execute(1, {});

      for (const date of [JOUR2_DATE, JOUR3_DATE]) {
        const repasDuJour = result.activites.filter(
          (a) => a.activiteLabel === 'Repas' && memeJour(a.debut, date),
        );
        const creneauIds = repasDuJour.map((a) => a.creneauId);
        expect(new Set(creneauIds).size).toBe(creneauIds.length);
      }
    });
  });
});
