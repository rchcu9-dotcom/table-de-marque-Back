import { GetVerificationPlanningUseCase } from './get-verification-planning.usecase';
import { VerificationPlanningService } from '../services/verification-planning.service';
import {
  makeJour,
  makeParametresSportifs,
} from '../services/__fixtures__/planning.fixtures';

const REPAS_ID = 10;

function makeTaMatchRow(overrides: Record<string, unknown> = {}) {
  return {
    numMatch: 1,
    matchCase: 1,
    equipe1: 'Les Aigles',
    equipe2: 'Les Loups',
    equipeId1: 1,
    equipeId2: 2,
    dateHeure: new Date('2026-05-23T09:00:00.000Z'),
    ...overrides,
  };
}

function makeCreneauConfirmeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    activiteId: REPAS_ID,
    equipeId: null,
    equipeLabel: null,
    heureDebut: new Date('2026-05-23T11:00:00.000Z'),
    dureeMin: 40,
    ...overrides,
  };
}

function makeDeps(
  overrides: {
    jours?: ReturnType<typeof makeJour>[];
    parametres?: ReturnType<typeof makeParametresSportifs>;
    creneauxConfirmes?: any[];
    activitesCatalogue?: any[];
    taMatches?: ReturnType<typeof makeTaMatchRow>[];
    /** Rattachement match ↔ groupe (planning_match_groupes, ADR-008). */
    matchGroupes?: { numMatch: number; groupeId: number }[];
    /** Liens du format (groupe source → cible) ; `null` = graphe illisible (getGraphe rejette). */
    liens?: { groupeSourceId: number; groupeCibleId: number | null }[] | null;
  } = {},
) {
  const prisma = {
    taMatch: {
      findMany: jest
        .fn()
        .mockResolvedValue(overrides.taMatches ?? [makeTaMatchRow()]),
    },
    planningMatchGroupe: {
      findMany: jest.fn().mockResolvedValue(overrides.matchGroupes ?? []),
    },
  };
  const formatGrapheRepository = {
    getGraphe:
      overrides.liens === null
        ? jest.fn().mockRejectedValue(new Error('Aucun format'))
        : jest.fn().mockResolvedValue({ liens: overrides.liens ?? [] }),
  };
  const joursRepository = {
    findByEdition: jest
      .fn()
      .mockResolvedValue(
        overrides.jours ?? [
          makeJour({
            numeroJour: 1,
            date: new Date('2026-05-23T00:00:00.000Z'),
          }),
        ],
      ),
  };
  const creneauActiviteRepository = {
    findConfirmesByEdition: jest
      .fn()
      .mockResolvedValue(overrides.creneauxConfirmes ?? []),
  };
  const activiteCatalogueRepository = {
    findByEdition: jest
      .fn()
      .mockResolvedValue(
        overrides.activitesCatalogue ?? [{ id: REPAS_ID, label: 'Repas' }],
      ),
  };
  const getParametresSportifs = {
    execute: jest
      .fn()
      .mockResolvedValue(overrides.parametres ?? makeParametresSportifs()),
  };
  const useCase = new GetVerificationPlanningUseCase(
    prisma as any,
    joursRepository as any,
    creneauActiviteRepository as any,
    activiteCatalogueRepository as any,
    getParametresSportifs as any,
    new VerificationPlanningService(),
    formatGrapheRepository as any,
  );
  return {
    useCase,
    prisma,
    formatGrapheRepository,
    joursRepository,
    creneauActiviteRepository,
    activiteCatalogueRepository,
    getParametresSportifs,
  };
}

describe('GetVerificationPlanningUseCase', () => {
  it('ne remonte aucune violation pour un planning confirmé propre', async () => {
    const { useCase } = makeDeps();
    const violations = await useCase.execute(1);
    expect(violations).toEqual([]);
  });

  it('filtre les lignes TA_MATCHS dont la date ne correspond à aucun jour configuré', async () => {
    const { useCase, prisma } = makeDeps({
      taMatches: [
        makeTaMatchRow({
          numMatch: 1,
          dateHeure: new Date('2026-05-23T09:00:00.000Z'),
        }),
        makeTaMatchRow({
          numMatch: 2,
          dateHeure: new Date('2099-01-01T09:00:00.000Z'),
        }),
      ],
    });
    // Aucune violation levée ne permet pas de vérifier directement le filtrage ;
    // on vérifie via l'absence de crash et l'appel effectif au filtre `surfacage: 0`.
    await useCase.execute(1);
    expect(prisma.taMatch.findMany).toHaveBeenCalledWith({
      where: { surfacage: 0 },
    });
  });

  it("détecte un conflit d'équipe entre deux matchs confirmés de la même équipe", async () => {
    const { useCase } = makeDeps({
      taMatches: [
        makeTaMatchRow({
          numMatch: 1,
          equipeId1: 1,
          equipeId2: 2,
          dateHeure: new Date('2026-05-23T09:00:00.000Z'),
        }),
        makeTaMatchRow({
          numMatch: 2,
          equipeId1: 1,
          equipeId2: 3,
          dateHeure: new Date('2026-05-23T09:10:00.000Z'),
        }),
      ],
    });
    const violations = await useCase.execute(1);
    // Sans référentiel, les équipes confirmées s'appellent « #<id> » (spec
    // planning-violations-2, M8) : message lisible, sans ref technique.
    expect(
      violations.some((v) =>
        /^#1 — J\d : match n°1 contre #2 \(\d\d:\d\d–\d\d:\d\d\) chevauche match n°2 contre #3 \(/.test(
          v,
        ),
      ),
    ).toBe(true);
    expect(violations.some((v) => v.includes('real:'))).toBe(false);
  });

  it('représente les matchs sans EQUIPE_ID par une référence placeholder basée sur le nom', async () => {
    const { useCase } = makeDeps({
      taMatches: [makeTaMatchRow({ equipeId1: null, equipeId2: null })],
    });
    // Ne doit pas planter et ne doit pas faire apparaître ces équipes non résolues
    // dans le calcul de "présence d'équipes fictives" (ce sont des matchs déjà
    // confirmés, jamais des équipes fictives).
    const violations = await useCase.execute(1);
    expect(violations.some((v) => v.includes('fictive'))).toBe(false);
  });

  it('marque les matchs NUM_MATCH > 100 comme 3v3 avec la durée de match final', async () => {
    const { useCase } = makeDeps({
      parametres: makeParametresSportifs({
        dureeMatchFinalMin: 33,
        dureeMatchPouleMin: 27,
      }),
      taMatches: [makeTaMatchRow({ numMatch: 150 })],
    });
    // Le format de sortie de VerificationPlanningService ne rapporte pas
    // directement dureeMin ; on vérifie l'absence de plantage et la
    // cohérence en s'assurant qu'aucune violation d'horaire n'apparaît
    // (33 min à partir de 09:00 reste dans la plage 09:00–21:30).
    const violations = await useCase.execute(1);
    expect(violations).toEqual([]);
  });

  it('convertit les créneaux confirmés en ActiviteGeneree avec une ref réelle', async () => {
    const { useCase, creneauActiviteRepository } = makeDeps({
      creneauxConfirmes: [makeCreneauConfirmeRow({ equipeId: 1 })],
    });
    await useCase.execute(1);
    expect(
      creneauActiviteRepository.findConfirmesByEdition,
    ).toHaveBeenCalledWith(1);
  });

  it("résout le label de l'activité depuis le catalogue de l'édition", async () => {
    const { useCase, activiteCatalogueRepository } = makeDeps({
      creneauxConfirmes: [
        makeCreneauConfirmeRow({ equipeId: 1, activiteId: REPAS_ID }),
      ],
      activitesCatalogue: [{ id: REPAS_ID, label: 'Repas' }],
    });
    await useCase.execute(1);
    expect(activiteCatalogueRepository.findByEdition).toHaveBeenCalledWith(1);
  });

  it("convertit un créneau confirmé placeholder (equipeId null, equipeLabel renseigné) sans produire de ref corrompue 'real:null'", async () => {
    const { useCase } = makeDeps({
      creneauxConfirmes: [
        makeCreneauConfirmeRow({
          equipeId: null,
          equipeLabel: '1er Poule A',
          heureDebut: new Date('2026-05-24T11:00:00.000Z'),
        }),
      ],
    });
    // Ne doit pas planter, et ne doit pas compter ce repas placeholder comme
    // une "équipe fictive" (c'est un occupant de place qualifiée, pas une
    // équipe fictive de simulation — cf. risque §4 de la spec).
    const violations = await useCase.execute(1);
    expect(violations.some((v) => v.includes('fictive'))).toBe(false);
  });

  it('distingue deux créneaux placeholder confirmés de labels différents (pas de faux chevauchement dû à un bug real:null qui les fusionnerait sous la même ref)', async () => {
    const memeCreneau = {
      activiteId: REPAS_ID,
      heureDebut: new Date('2026-05-24T11:00:00.000Z'),
      dureeMin: 40,
    };
    const { useCase } = makeDeps({
      creneauxConfirmes: [
        makeCreneauConfirmeRow({
          id: 1,
          equipeId: null,
          equipeLabel: '1er Poule A',
          ...memeCreneau,
        }),
        makeCreneauConfirmeRow({
          id: 2,
          equipeId: null,
          equipeLabel: '1er Poule B',
          ...memeCreneau,
        }),
      ],
    });

    const violations = await useCase.execute(1);

    // Marqueur du nouveau format (M6) : « chevauchement » n'apparaît plus.
    expect(violations.some((v) => v.includes(' chevauche '))).toBe(false);
  });
});

/**
 * Spec planning-repas-j2-conflits-phases-finales (R1, CA1) — planning confirmé de la
 * formule 2027 : poules A (équipes 1-6, groupe 1) et B (7-12, groupe 2) le samedi, matchs
 * de classement à placeholder le dimanche (groupes 3 à 8, alimentés par A et B), et les
 * 12 repas du dimanche du tableau de la spec. Heures Paris = UTC+2 (fin mai).
 */
describe('GetVerificationPlanningUseCase — conflits possibles selon classement (R1)', () => {
  const SAMEDI = new Date('2027-05-29T00:00:00.000Z');
  const DIMANCHE = new Date('2027-05-30T00:00:00.000Z');
  const JOURS = [
    makeJour({
      id: 1,
      numeroJour: 1,
      date: SAMEDI,
      heureDebut: new Date('2027-05-29T07:00:00.000Z'),
      heureFin: new Date('2027-05-29T19:35:00.000Z'),
    }),
    makeJour({
      id: 2,
      numeroJour: 2,
      date: DIMANCHE,
      heureDebut: new Date('2027-05-30T06:00:00.000Z'),
      heureFin: new Date('2027-05-30T15:00:00.000Z'),
    }),
  ];

  /** « HH:MM » heure de Paris le dimanche → Date UTC. */
  const dim = (hhmm: string) => new Date(`2027-05-30T${hhmm}:00+02:00`);

  // Un match de poule par équipe (rattache l'équipe à son groupe).
  const POULES = [1, 2, 3, 4, 5, 6].map((i) =>
    makeTaMatchRow({
      numMatch: i,
      equipe1: `A${i}`,
      equipe2: `B${i}`,
      equipeId1: i,
      equipeId2: i + 6,
      dateHeure: new Date(
        `2027-05-29T${String(7 + i).padStart(2, '0')}:00:00.000Z`,
      ),
    }),
  );
  // Demi 1 11:02, Demi 2 11:35, 5e 12:28, 7e 13:01, 9e 13:34, 11e 14:07 (Paris).
  const CLASSEMENT = [
    { numMatch: 101, heure: '11:02', groupeId: 3 },
    { numMatch: 102, heure: '11:35', groupeId: 4 },
    { numMatch: 103, heure: '12:28', groupeId: 5 },
    { numMatch: 104, heure: '13:01', groupeId: 6 },
    { numMatch: 105, heure: '13:34', groupeId: 7 },
    { numMatch: 106, heure: '14:07', groupeId: 8 },
  ];
  const MATCHS_DIMANCHE = CLASSEMENT.map((c) =>
    makeTaMatchRow({
      numMatch: c.numMatch,
      equipe1: '1er Groupe Poule A',
      equipe2: '2e Groupe Poule B',
      equipeId1: null,
      equipeId2: null,
      dateHeure: dim(c.heure),
    }),
  );
  const MATCH_GROUPES = [
    ...[1, 2, 3, 4, 5, 6].map((n) => ({
      numMatch: n,
      groupeId: n % 2 === 1 ? 1 : 2,
    })),
    ...CLASSEMENT.map((c) => ({ numMatch: c.numMatch, groupeId: c.groupeId })),
  ];
  // Chaque match de classement oppose une place de A et une place de B.
  const LIENS = CLASSEMENT.flatMap((c) => [
    { groupeSourceId: 1, groupeCibleId: c.groupeId },
    { groupeSourceId: 2, groupeCibleId: c.groupeId },
  ]);
  // Tableau de la spec : 12 repas de 40 min (Champigny 11:20 … Meyrin 13:30).
  const REPAS = [
    '11:20',
    '11:25',
    '11:30',
    '12:00',
    '12:05',
    '12:10',
    '12:40',
    '12:45',
    '12:50',
    '13:20',
    '13:25',
    '13:30',
  ];
  const CRENEAUX = REPAS.map((h, i) =>
    makeCreneauConfirmeRow({
      id: 100 + i,
      equipeId: i + 1,
      heureDebut: dim(h),
      dureeMin: 40,
    }),
  );

  // Les poules ci-dessus mettent l'équipe i dans le groupe 1 ou 2 selon la parité du match.
  const conflits = (v: string[]) =>
    v.filter((m) => m.includes('selon le classement'));

  it('CA1 : 12 repas du dimanche → 12 conflits possibles, un par repas', async () => {
    const { useCase, prisma, formatGrapheRepository } = makeDeps({
      jours: JOURS,
      taMatches: [...POULES, ...MATCHS_DIMANCHE],
      matchGroupes: MATCH_GROUPES,
      liens: LIENS,
      creneauxConfirmes: CRENEAUX,
    });

    const violations = await useCase.execute(7);

    expect(prisma.planningMatchGroupe.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { editionId: 7 } }),
    );
    expect(formatGrapheRepository.getGraphe).toHaveBeenCalledWith(7);
    const c = conflits(violations);
    expect(c).toHaveLength(12);
    // Premier repas (11:20–12:00) : demi 1 (11:02–11:35) et demi 2 (11:35–12:08).
    expect(c).toContain(
      '#1 — J2 : Repas (11:20–12:00) peut tomber pendant un match selon le classement : match n°101 (11:02), match n°102 (11:35)',
    );
    expect(
      violations.some((v) => v.includes('real:') || v.includes('placeholder:')),
    ).toBe(false);
  });

  it('sans rattachement aux groupes (archive 2026) : aucun conflit possible', async () => {
    const { useCase } = makeDeps({
      jours: JOURS,
      taMatches: [...POULES, ...MATCHS_DIMANCHE],
      matchGroupes: [],
      liens: LIENS,
      creneauxConfirmes: CRENEAUX,
    });
    expect(conflits(await useCase.execute(1))).toEqual([]);
  });

  it('graphe illisible (édition sans format) : aucun conflit, pas de plantage', async () => {
    const { useCase } = makeDeps({
      jours: JOURS,
      taMatches: [...POULES, ...MATCHS_DIMANCHE],
      matchGroupes: MATCH_GROUPES,
      liens: null,
      creneauxConfirmes: CRENEAUX,
    });
    expect(conflits(await useCase.execute(1))).toEqual([]);
  });

  it('repas rattaché à une place (« 1er Poule A ») : jamais signalé', async () => {
    const { useCase } = makeDeps({
      jours: JOURS,
      taMatches: [...POULES, ...MATCHS_DIMANCHE],
      matchGroupes: MATCH_GROUPES,
      liens: LIENS,
      creneauxConfirmes: [
        makeCreneauConfirmeRow({
          id: 1,
          equipeId: null,
          equipeLabel: '1er Poule A',
          heureDebut: dim('11:20'),
        }),
      ],
    });
    expect(conflits(await useCase.execute(1))).toEqual([]);
  });
});
