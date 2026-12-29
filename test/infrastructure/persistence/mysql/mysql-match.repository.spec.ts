import { MySqlMatchRepository } from '@/infrastructure/persistence/mysql/mysql-match.repository';
import { MatchEnrichmentService } from '@/infrastructure/persistence/mysql/match-enrichment.service';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';

type TaMatchRow = {
  NUM_MATCH: number;
  MATCH_CASE: number;
  EQUIPE1: string;
  EQUIPE2: string;
  EQUIPE_ID1: number | null;
  EQUIPE_ID2: number | null;
  SCORE1: number | null;
  SCORE2: number | null;
  ETAT: string;
  DATEHEURE_SQL: string;
  SURFACAGE: number;
};

type TaEquipeRow = {
  ID: number;
  EQUIPE: string;
  IMAGE: string | null;
  CHALLENGE_SAMEDI_SQL: string | null;
};

type TaJoueurChallengeRow = {
  ID: number;
  EQUIPE_ID: number;
  TIME_VITESSE: number | null;
  TIME_SLALOM: number | null;
  TIR1: number | null;
  TIR2: number | null;
  TIR3: number | null;
};

const matchRow = (overrides: Partial<TaMatchRow> = {}): TaMatchRow => ({
  NUM_MATCH: 1,
  MATCH_CASE: 1,
  EQUIPE1: 'Equipe A1',
  EQUIPE2: 'Equipe A2',
  EQUIPE_ID1: 1,
  EQUIPE_ID2: 2,
  SCORE1: 1,
  SCORE2: 0,
  ETAT: 'x',
  DATEHEURE_SQL: '2026-05-23 09:00:00',
  SURFACAGE: 0,
  ...overrides,
});

const equipeRows: TaEquipeRow[] = [
  { ID: 1, EQUIPE: 'Equipe A1', IMAGE: null, CHALLENGE_SAMEDI_SQL: null },
  { ID: 2, EQUIPE: 'Equipe A2', IMAGE: null, CHALLENGE_SAMEDI_SQL: null },
  { ID: 3, EQUIPE: 'Equipe B1', IMAGE: null, CHALLENGE_SAMEDI_SQL: null },
  { ID: 4, EQUIPE: 'Equipe B2', IMAGE: null, CHALLENGE_SAMEDI_SQL: null },
];

describe('MySqlMatchRepository', () => {
  const matchLiveFindMany = jest.fn();
  beforeEach(() => {
    matchLiveFindMany.mockReset().mockResolvedValue([]);
  });

  const buildRepo = (rows: TaMatchRow[], playerRows: TaJoueurChallengeRow[] = []) => {
    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce(rows)
      .mockResolvedValueOnce(equipeRows)
      .mockResolvedValueOnce(playerRows);
    const prisma = { $queryRaw: queryRaw, matchLive: { findMany: matchLiveFindMany } } as unknown as PrismaService;
    return {
      repo: new MySqlMatchRepository(prisma, new MatchEnrichmentService()),
      queryRaw,
    };
  };

  it('assigns stable poules by day for J1/J2/J3', async () => {
    const rows: TaMatchRow[] = [
      matchRow({
        NUM_MATCH: 1,
        DATEHEURE_SQL: '2026-05-23 09:00:00',
        EQUIPE1: 'Equipe A1',
        EQUIPE2: 'Equipe A2',
        EQUIPE_ID1: 1,
        EQUIPE_ID2: 2,
      }),
      matchRow({
        NUM_MATCH: 2,
        DATEHEURE_SQL: '2026-05-23 10:00:00',
        EQUIPE1: 'Equipe B1',
        EQUIPE2: 'Equipe B2',
        EQUIPE_ID1: 3,
        EQUIPE_ID2: 4,
      }),
      matchRow({
        NUM_MATCH: 3,
        DATEHEURE_SQL: '2026-05-24 09:00:00',
        EQUIPE1: 'Equipe A1',
        EQUIPE2: 'Equipe A2',
        EQUIPE_ID1: 1,
        EQUIPE_ID2: 2,
      }),
      matchRow({
        NUM_MATCH: 4,
        DATEHEURE_SQL: '2026-05-24 10:00:00',
        EQUIPE1: 'Equipe B1',
        EQUIPE2: 'Equipe B2',
        EQUIPE_ID1: 3,
        EQUIPE_ID2: 4,
      }),
      matchRow({
        NUM_MATCH: 5,
        DATEHEURE_SQL: '2026-05-25 11:00:00',
        EQUIPE1: 'Or 1 - Equipe A1',
        EQUIPE2: 'Or 1 - Equipe A2',
        EQUIPE_ID1: 1,
        EQUIPE_ID2: 2,
      }),
      matchRow({
        NUM_MATCH: 6,
        DATEHEURE_SQL: '2026-05-25 12:00:00',
        EQUIPE1: 'Argent 5 - Equipe B1',
        EQUIPE2: 'Argent 5 - Equipe B2',
        EQUIPE_ID1: 3,
        EQUIPE_ID2: 4,
      }),
    ];

    const { repo } = buildRepo(rows);
    const result = await repo.findAll();
    const byId = (id: string) => result.find((m) => m.id === id);

    expect(byId('1')?.jour).toBe('J1');
    expect(byId('1')?.pouleCode).toBe('A');
    expect(byId('2')?.pouleCode).toBe('B');

    expect(byId('3')?.jour).toBe('J2');
    expect(byId('3')?.pouleCode).toBe('E');
    expect(byId('4')?.pouleCode).toBe('F');

    expect(byId('5')?.jour).toBe('J3');
    expect(byId('5')?.pouleCode).toBe('I');
    expect(byId('6')?.pouleCode).toBe('L');
  });

  it('does not rely on ta_classement query for poule enrichment', async () => {
    const rows: TaMatchRow[] = [
      matchRow({ NUM_MATCH: 1, DATEHEURE_SQL: '2026-05-23 09:00:00' }),
      matchRow({
        NUM_MATCH: 2,
        DATEHEURE_SQL: '2026-05-24 09:00:00',
        EQUIPE1: 'Equipe B1',
        EQUIPE2: 'Equipe B2',
        EQUIPE_ID1: 3,
        EQUIPE_ID2: 4,
      }),
      matchRow({
        NUM_MATCH: 3,
        DATEHEURE_SQL: '2026-05-25 09:00:00',
        EQUIPE1: 'Or 5 - Equipe A1',
        EQUIPE2: 'Or 5 - Equipe A2',
      }),
    ];
    const { repo, queryRaw } = buildRepo(rows);

    const result = await repo.findAll();

    expect(result.length).toBeGreaterThan(0);
    // 4e lecture = rattachements match ↔ groupe (ADR-008).
    expect(queryRaw).toHaveBeenCalledTimes(4);
    const sqls = queryRaw.mock.calls.map((c) =>
      (c[0] as TemplateStringsArray).join('?'),
    );
    expect(sqls[3]).toMatch(/planning_match_groupes/);
  });

  describe('rattachement au groupe du graphe (ADR-008, A6)', () => {
    const rattachementRow = {
      num_match: 1,
      groupe_id: 42,
      phase_id: 7,
      code_poule: 'A',
      groupe_nom: 'Poule A',
      phase_nom: 'Phase finale',
      phase_ordre: 3,
      phase_ordre_max: 3,
    };

    it('un match rattaché prend code, nom de groupe, phase et ids du graphe', async () => {
      const { repo, queryRaw } = buildRepo([
        matchRow({ NUM_MATCH: 1, DATEHEURE_SQL: '2027-05-29 09:00:00' }),
        matchRow({ NUM_MATCH: 2, DATEHEURE_SQL: '2027-05-29 10:00:00' }),
      ]);
      queryRaw.mockResolvedValueOnce([rattachementRow]);

      const result = await repo.findAll();
      const m1 = result.find((m) => m.id === '1');
      const m2 = result.find((m) => m.id === '2');

      expect(m1).toMatchObject({
        pouleCode: 'A',
        pouleName: 'Poule A',
        phase: 'finales',
        groupeId: 42,
        groupeNom: 'Poule A',
        phaseId: 7,
        phaseNom: 'Phase finale',
      });
      // Non rattaché : chemin legacy, champs graphe à null.
      expect(m2).toMatchObject({
        groupeId: null,
        groupeNom: null,
        phaseId: null,
        phaseNom: null,
      });
    });

    it('table planning_match_groupes absente : lecture ignorée, repli legacy', async () => {
      const { repo, queryRaw } = buildRepo([matchRow({ NUM_MATCH: 1 })]);
      queryRaw.mockRejectedValueOnce(
        Object.assign(
          new Error(
            "Raw query failed. Code: `1146`. Message: `Table 'x.planning_match_groupes' doesn't exist`",
          ),
          { code: 'P2010' },
        ),
      );

      const result = await repo.findAll();

      expect(result.find((m) => m.id === '1')).toMatchObject({
        groupeId: null,
        pouleCode: 'A',
      });
    });

    it('une autre erreur de lecture des rattachements est propagée', async () => {
      const { repo, queryRaw } = buildRepo([matchRow({ NUM_MATCH: 1 })]);
      queryRaw.mockRejectedValueOnce(new Error('connexion perdue'));

      await expect(repo.findAll()).rejects.toThrow('connexion perdue');
    });
  });

  describe('état saisi à la table de marque (match_live)', () => {
    const live = (etat: string, numMatch = 1) => ({
      numMatch,
      etat,
      score1Cache: 2,
      score2Cache: 3,
    });
    const lire = async (row: Partial<TaMatchRow>) => {
      const { repo } = buildRepo([matchRow(row)]);
      const m = (await repo.findAll()).find(
        (x) => x.id === String(row.NUM_MATCH ?? 1),
      );
      return { status: m?.status, scoreA: m?.scoreA, scoreB: m?.scoreB };
    };
    const nonSaisi = { ETAT: '', SCORE1: null, SCORE2: null };

    it.each(['EN_COURS', 'EN_PAUSE', 'TERMINE'])(
      '%s : en cours avec le score live, bien que TA_MATCHS.ETAT soit vide',
      async (etat) => {
        matchLiveFindMany.mockResolvedValue([live(etat)]);
        expect(await lire(nonSaisi)).toEqual({
          status: 'ongoing',
          scoreA: 2,
          scoreB: 3,
        });
      },
    );

    it.each(['PLANIFIE', 'ANNONCE'])('%s : à venir, sans score', async (etat) => {
      matchLiveFindMany.mockResolvedValue([live(etat)]);
      expect(await lire(nonSaisi)).toEqual({
        status: 'planned',
        scoreA: null,
        scoreB: null,
      });
    });

    it('VALIDE : terminé avec son score', async () => {
      matchLiveFindMany.mockResolvedValue([live('VALIDE')]);
      expect(await lire({ ETAT: 'x', SCORE1: 2, SCORE2: 3 })).toEqual({
        status: 'finished',
        scoreA: 2,
        scoreB: 3,
      });
    });

    it.each([
      ['c', 'ongoing'],
      ['x', 'finished'],
    ])("sans ligne match_live, ETAT '%s' fait foi (%s)", async (ETAT, status) => {
      matchLiveFindMany.mockResolvedValue([live('EN_COURS', 99)]);
      expect(await lire({ ETAT })).toEqual({ status, scoreA: 1, scoreB: 0 });
    });

    it("3v3 : l'état live prime sur l'horaire", async () => {
      matchLiveFindMany.mockResolvedValue([live('EN_COURS', 101)]);
      // Horaire passé depuis longtemps : sans ligne live, le match serait « terminé ».
      expect(
        await lire({ NUM_MATCH: 101, DATEHEURE_SQL: '2020-05-23 09:00:00' }),
      ).toEqual({ status: 'ongoing', scoreA: 2, scoreB: 3 });
    });

    it.each([
      [20, 'A'],
      [21, 'B'],
      [99, null],
      [null, null],
    ])('vainqueur aux tirs au but %s : côté %s', async (vainqueurTabEquipeId, cote) => {
      matchLiveFindMany.mockResolvedValue([
        { ...live('VALIDE'), score1Cache: 2, score2Cache: 2, vainqueurTabEquipeId },
      ]);
      const { repo } = buildRepo([matchRow({ EQUIPE_ID1: 20, EQUIPE_ID2: 21 })]);
      const m = (await repo.findAll()).find((x) => x.id === '1');
      expect(m?.vainqueurTab).toBe(cote);
    });

    it('table match_live absente : repli sur TA_MATCHS', async () => {
      matchLiveFindMany.mockRejectedValue(
        Object.assign(new Error('The table `match_live` does not exist'), {
          code: 'P2021',
        }),
      );
      expect((await lire({ ETAT: 'c' })).status).toBe('ongoing');
    });

    it('une autre erreur de lecture est propagée', async () => {
      matchLiveFindMany.mockRejectedValue(new Error('connexion perdue'));
      await expect(lire({})).rejects.toThrow('connexion perdue');
    });
  });

  it('computes challenge status from players attempts', async () => {
    const nowSpy = jest
      .spyOn(Date, 'now')
      .mockReturnValue(new Date('2026-05-23T09:20:00Z').getTime());
    const challengeEquipeRows: TaEquipeRow[] = [
      ...equipeRows,
      { ID: 10, EQUIPE: 'Challenge Team', IMAGE: null, CHALLENGE_SAMEDI_SQL: '2026-05-23 11:00:00' },
      { ID: 11, EQUIPE: 'Future Team', IMAGE: null, CHALLENGE_SAMEDI_SQL: '2026-05-23 12:00:00' },
    ];

    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(challengeEquipeRows)
      .mockResolvedValueOnce([
        {
          ID: 1,
          EQUIPE_ID: 10,
          TIME_VITESSE: 12000,
          TIME_SLALOM: 0,
          TIR1: 1,
          TIR2: null,
          TIR3: null,
        },
      ] satisfies TaJoueurChallengeRow[]);

    const prisma = { $queryRaw: queryRaw, matchLive: { findMany: matchLiveFindMany } } as unknown as PrismaService;
    const repo = new MySqlMatchRepository(prisma, new MatchEnrichmentService());

    const result = await repo.findAll();
    const ongoingChallenge = result.find((m) => m.id === 'challenge-10');
    const plannedChallenge = result.find((m) => m.id === 'challenge-11');

    expect(ongoingChallenge?.status).toBe('ongoing');
    expect(plannedChallenge?.status).toBe('planned');
    nowSpy.mockRestore();
  });

  it('reads POSITION and goalie columns from ta_joueurs', async () => {
    const { repo, queryRaw } = buildRepo([]);
    await repo.findAll();
    const sql = (queryRaw.mock.calls[2][0] as TemplateStringsArray).join('?');
    expect(sql).toMatch(/\bPOSITION\b/);
    expect(sql).toMatch(/\bGARDIEN_TIME_VITESSE\b/);
    expect(sql).toMatch(/\bGARDIEN_TIME_ATELIER\b/);
    expect(sql).toMatch(/FROM ta_joueurs/);
  });

  it('challenge status: blank players stay planned, team with complete goalie finishes by completion', async () => {
    const nowSpy = jest
      .spyOn(Date, 'now')
      .mockReturnValue(new Date('2026-05-23T09:10:00Z').getTime());
    const challengeEquipeRows: TaEquipeRow[] = [
      ...equipeRows,
      // Créneau 11:00 Paris = 09:00Z → en cours à 09:10Z (créneau de 40 min).
      { ID: 20, EQUIPE: 'Vierge Team', IMAGE: null, CHALLENGE_SAMEDI_SQL: '2026-05-23 11:00:00' },
      { ID: 21, EQUIPE: 'Complete Team', IMAGE: null, CHALLENGE_SAMEDI_SQL: '2026-05-23 11:00:00' },
    ];
    const blank = { TIME_VITESSE: 0, TIME_SLALOM: 0, TIR1: null, TIR2: null, TIR3: null, GARDIEN_TIME_VITESSE: 0, GARDIEN_TIME_ATELIER: 0 };
    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(challengeEquipeRows)
      .mockResolvedValueOnce([
        { ID: 1, EQUIPE_ID: 20, POSITION: 'A', ...blank },
        { ID: 2, EQUIPE_ID: 20, POSITION: 'G', ...blank },
        { ID: 3, EQUIPE_ID: 21, POSITION: 'A', ...blank, TIME_VITESSE: 7000, TIME_SLALOM: 20000, TIR1: 0, TIR2: 0, TIR3: 0 },
        { ID: 4, EQUIPE_ID: 21, POSITION: 'G', ...blank, GARDIEN_TIME_VITESSE: 8000, GARDIEN_TIME_ATELIER: 30000 },
      ]);
    const prisma = { $queryRaw: queryRaw, matchLive: { findMany: matchLiveFindMany } } as unknown as PrismaService;
    const repo = new MySqlMatchRepository(prisma, new MatchEnrichmentService());

    const result = await repo.findAll();
    expect(result.find((m) => m.id === 'challenge-20')?.status).toBe('planned');
    expect(result.find((m) => m.id === 'challenge-21')?.status).toBe('finished');
    nowSpy.mockRestore();
  });
});
