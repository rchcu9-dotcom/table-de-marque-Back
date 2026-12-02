import { Match } from '@/domain/match/entities/match.entity';
import { MatchEnrichmentService } from '@/infrastructure/persistence/mysql/match-enrichment.service';
import { PrismaAgendaGlaceRepository } from './prisma-agenda-glace.repository';

const findAllEnrichi = jest.fn();
jest.mock('@/infrastructure/persistence/mysql/mysql-match.repository', () => ({
  MySqlMatchRepository: jest.fn().mockImplementation(() => ({ findAll: findAllEnrichi })),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { MySqlMatchRepository } = require('@/infrastructure/persistence/mysql/mysql-match.repository');

type Ligne = {
  NUM_MATCH: number;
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

const ligne = (n: number, heure: string, o: Partial<Ligne> = {}): Ligne => ({
  NUM_MATCH: n,
  EQUIPE1: 'Rennes',
  EQUIPE2: 'Nantes',
  EQUIPE_ID1: 10,
  EQUIPE_ID2: 20,
  SCORE1: null,
  SCORE2: null,
  ETAT: '',
  DATEHEURE_SQL: `2027-05-22 ${heure}:00`,
  SURFACAGE: 0,
  ...o,
});

/** Match enrichi tel que le renverrait MySqlMatchRepository. */
const enrichi = (n: number, heure: string, o: Partial<Match> = {}) =>
  Object.assign(
    new Match(String(n), new Date(`2027-05-22T${heure}:00+02:00`), 'Rennes', 'Nantes'),
    { pouleCode: 'A', pouleName: 'Poule A', phase: 'brassage', jour: 'J1', competitionType: '5v5', surface: 'GG' },
    o,
  );

function makeRepo(lignes: Ligne[], matchs: Match[]) {
  const prisma = { $queryRaw: jest.fn().mockResolvedValue(lignes) };
  findAllEnrichi.mockResolvedValue(matchs);
  const repo = new PrismaAgendaGlaceRepository(prisma as any, new MatchEnrichmentService());
  return { repo, prisma };
}

describe('PrismaAgendaGlaceRepository', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lit TA_MATCHS en une requête et enrichit via MySqlMatchRepository sans cache', async () => {
    const { repo, prisma } = makeRepo([ligne(29, '10:08')], [enrichi(29, '10:08')]);

    await repo.findLignes();

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = (prisma.$queryRaw.mock.calls[0][0] as TemplateStringsArray).join('');
    expect(sql).toMatch(/FROM TA_MATCHS/);
    expect(sql).toMatch(/DATE_FORMAT\(DATEHEURE/);
    expect(sql).toMatch(/SURFACAGE/);
    expect(MySqlMatchRepository).toHaveBeenCalledWith(prisma, expect.any(MatchEnrichmentService));
  });

  it('un match : heure de Paris, enrichissement, ids d’équipe, état et score de TA_MATCHS', async () => {
    const { repo } = makeRepo(
      [ligne(28, '09:21', { ETAT: 'x', SCORE1: 3, SCORE2: 1 })],
      [enrichi(28, '09:21')],
    );

    const [m] = await repo.findLignes();

    expect(m).toEqual({
      type: 'match',
      numMatch: 28,
      debut: new Date('2027-05-22T07:21:00.000Z'),
      jour: 'J1',
      surface: 'GG',
      competitionType: '5v5',
      pouleCode: 'A',
      pouleName: 'Poule A',
      phase: 'brassage',
      equipe1Nom: 'Rennes',
      equipe2Nom: 'Nantes',
      equipeId1: 10,
      equipeId2: 20,
      etatTaMatchs: 'x',
      score1: 3,
      score2: 1,
    });
  });

  it.each([
    [null, null],
    [0, null],
  ])('EQUIPE_ID=%p : place non résolue (id null)', async (id, attendu) => {
    const { repo } = makeRepo(
      [ligne(31, '11:45', { EQUIPE2: '1er Poule B', EQUIPE_ID2: id })],
      [enrichi(31, '11:45')],
    );

    const [m] = await repo.findLignes();

    expect(m).toMatchObject({ equipe2Nom: '1er Poule B', equipeId2: attendu });
  });

  it('une ligne SURFACAGE devient un surfaçage GG, rattaché au jour des matchs de la même date', async () => {
    const { repo } = makeRepo(
      [
        ligne(28, '09:21'),
        ligne(1029, '09:48', { SURFACAGE: 1, EQUIPE1: 'SURFACAGE', EQUIPE2: '', EQUIPE_ID1: null, EQUIPE_ID2: null }),
      ],
      [enrichi(28, '09:21')],
    );

    const lignes = await repo.findLignes();

    expect(lignes[1]).toEqual({
      type: 'surfacage',
      numLigne: 1029,
      debut: new Date('2027-05-22T07:48:00.000Z'),
      jour: 'J1',
      surface: 'GG',
    });
  });

  it("surfaçage d'un jour sans match : jour null", async () => {
    const { repo } = makeRepo(
      [ligne(5, '10:48', { SURFACAGE: 1, DATEHEURE_SQL: '2027-05-25 10:48:00' })],
      [],
    );

    const [s] = await repo.findLignes();

    expect(s).toMatchObject({ type: 'surfacage', jour: null });
  });

  it('exclut les challenges et les lignes absentes de l’enrichissement', async () => {
    const { repo } = makeRepo(
      [ligne(29, '10:08'), ligne(77, '10:30')],
      [
        enrichi(29, '10:08'),
        enrichi(500, '08:00', { competitionType: 'challenge' }),
      ],
    );

    const lignes = await repo.findLignes();

    expect(lignes.map((l) => (l.type === 'match' ? l.numMatch : null))).toEqual([29]);
  });

  it('un 3v3 garde la glace PG de l’enrichissement', async () => {
    const { repo } = makeRepo(
      [ligne(120, '10:20')],
      [enrichi(120, '10:20', { competitionType: '3v3', surface: 'PG', pouleCode: null, pouleName: null })],
    );

    const [m] = await repo.findLignes();

    expect(m).toMatchObject({ surface: 'PG', competitionType: '3v3', pouleCode: null });
  });

  it('valeurs absentes : ETAT null → chaîne vide, poule et scores non définis → null', async () => {
    const { repo } = makeRepo(
      [ligne(32, '12:12', { ETAT: null as unknown as string, SCORE1: undefined as unknown as null, SCORE2: undefined as unknown as null })],
      [enrichi(32, '12:12', { pouleCode: undefined, pouleName: undefined, jour: null as unknown as Match['jour'] })],
    );

    const [m] = await repo.findLignes();

    expect(m).toMatchObject({
      type: 'match',
      etatTaMatchs: '',
      pouleCode: null,
      pouleName: null,
      score1: null,
      score2: null,
      jour: null,
    });
  });

  it("un match sans jour ne rattache pas de jour aux surfaçages de sa date", async () => {
    const { repo } = makeRepo(
      [ligne(32, '12:12'), ligne(1040, '12:40', { SURFACAGE: 1 })],
      [enrichi(32, '12:12', { jour: null as unknown as Match['jour'] })],
    );

    const lignes = await repo.findLignes();

    expect(lignes[1]).toMatchObject({ type: 'surfacage', jour: null });
  });
});
