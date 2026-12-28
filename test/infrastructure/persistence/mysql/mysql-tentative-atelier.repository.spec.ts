import { MySqlTentativeAtelierRepository } from '@/infrastructure/persistence/mysql/mysql-tentative-atelier.repository';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { TA_JOUEUR_PERFS_VIDES } from '@/planning/domain/saison/synchro-joueurs';

type JoueurRow = {
  ID: number;
  EQUIPE_ID: number;
  POSITION: string;
  TIME_VITESSE: number | null;
  TIME_SLALOM: number | null;
  NB_PORTES: number | null;
  TIR1: number | null;
  TIR2: number | null;
  TIR3: number | null;
  TEMPS_TOTAL: string | null;
  GARDIEN_TIME_VITESSE: number | null;
  GARDIEN_TIME_ATELIER: number | null;
  GARDIEN_NB_BUT: number | null;
  GARDIEN_TIME_TOTAL: number | null;
};

/** Joueur tel que créé par la génération 2027 (TA_JOUEUR_PERFS_VIDES, tirs NULL). */
const vierge = (ID: number, POSITION = 'A', EQUIPE_ID = 1): JoueurRow => ({
  ID,
  EQUIPE_ID,
  POSITION,
  TIME_VITESSE: TA_JOUEUR_PERFS_VIDES.timeVitesse,
  TIME_SLALOM: TA_JOUEUR_PERFS_VIDES.timeSlalom,
  NB_PORTES: TA_JOUEUR_PERFS_VIDES.nbPortes,
  TIR1: null,
  TIR2: null,
  TIR3: null,
  TEMPS_TOTAL: TA_JOUEUR_PERFS_VIDES.tempsTotal,
  GARDIEN_TIME_VITESSE: TA_JOUEUR_PERFS_VIDES.gardienTimeVitesse,
  GARDIEN_TIME_ATELIER: TA_JOUEUR_PERFS_VIDES.gardienTimeAtelier,
  GARDIEN_NB_BUT: null,
  GARDIEN_TIME_TOTAL: TA_JOUEUR_PERFS_VIDES.gardienTimeTotal,
});

const buildRepo = (
  joueurs: JoueurRow[],
  equipes: { ID: number; CHALLENGE_SAMEDI_SQL: string | null }[] = [
    { ID: 1, CHALLENGE_SAMEDI_SQL: '2027-05-15 10:00:00' },
  ],
) => {
  const prisma = {
    $queryRaw: jest
      .fn()
      .mockResolvedValueOnce(joueurs)
      .mockResolvedValueOnce(equipes),
  } as unknown as PrismaService;
  return new MySqlTentativeAtelierRepository(prisma);
};

describe('MySqlTentativeAtelierRepository — non saisi ≠ 0', () => {
  it('CA1 : 177 joueurs vierges (base de test actuelle) ⇒ aucune tentative', async () => {
    const joueurs = Array.from({ length: 177 }, (_, i) =>
      vierge(i + 1, i % 9 === 0 ? 'G' : i % 2 ? 'A' : 'D', (i % 12) + 1),
    );
    const repo = buildRepo(joueurs);
    await expect(repo.findAll()).resolves.toEqual([]);
  });

  it('CA1 : NB_PORTES seul ou colonnes NULL ⇒ aucune tentative', async () => {
    const repo = buildRepo([
      { ...vierge(1), NB_PORTES: 2 },
      {
        ...vierge(2),
        TIME_VITESSE: null,
        TIME_SLALOM: null,
        NB_PORTES: null,
        GARDIEN_TIME_VITESSE: null,
        GARDIEN_TIME_ATELIER: null,
      },
    ]);
    await expect(repo.findAll()).resolves.toEqual([]);
  });

  it('CA2 : vitesse seule saisie ⇒ uniquement la tentative vitesse', async () => {
    const repo = buildRepo([{ ...vierge(10), TIME_VITESSE: 7123 }]);
    const result = await repo.findAll();
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: '10-vitesse',
      atelierId: 'atelier-vitesse',
      joueurId: '10',
      metrics: { type: 'vitesse', tempsMs: 7123 },
    });
  });

  it('findByAtelier : un atelier non saisi ne renvoie rien', async () => {
    const repo = buildRepo([{ ...vierge(10), TIME_VITESSE: 7123 }]);
    await expect(repo.findByAtelier('atelier-tir')).resolves.toEqual([]);
  });

  it('CA3 : 3 tirs à 0 ⇒ tentative tir à 0 point', async () => {
    const repo = buildRepo([{ ...vierge(11), TIR1: 0, TIR2: 0, TIR3: 0 }]);
    const result = await repo.findAll();
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: '11-tir',
      atelierId: 'atelier-tir',
      metrics: { type: 'tir', tirs: [0, 0, 0], totalPoints: 0 },
    });
  });

  it('tir partiel : un tir NULL reste converti à 0 dans tirs[]', async () => {
    const repo = buildRepo([{ ...vierge(12), TIR1: 3 }]);
    const [t] = await repo.findAll();
    expect(t.metrics).toEqual({ type: 'tir', tirs: [3, 0, 0], totalPoints: 3 });
  });

  it('glisse seule : tentative avec pénalités', async () => {
    const repo = buildRepo([{ ...vierge(13), TIME_SLALOM: 25000, NB_PORTES: 2 }]);
    const result = await repo.findAll();
    expect(result.map((t) => t.atelierId)).toEqual(['atelier-glisse']);
    expect(result[0].metrics).toEqual({
      type: 'glisse_crosse',
      tempsMs: 25000,
      penalites: 2,
    });
  });

  it('joueur de champ complet : 3 tentatives, ids et metrics inchangés', async () => {
    const repo = buildRepo([
      {
        ...vierge(20),
        TIME_VITESSE: 7000,
        TIME_SLALOM: 21000,
        NB_PORTES: 1,
        TIR1: 1,
        TIR2: 2,
        TIR3: 3,
        TEMPS_TOTAL: '0:00:43:352',
      },
    ]);
    const result = await repo.findAll();
    expect(result.map((t) => [t.id, t.atelierId, t.type])).toEqual([
      ['20-vitesse', 'atelier-vitesse', 'vitesse'],
      ['20-tir', 'atelier-tir', 'tir'],
      ['20-glisse', 'atelier-glisse', 'glisse_crosse'],
    ]);
    expect(result[0].metrics).toEqual({ type: 'vitesse', tempsMs: 7000, tempsTotal: 43352 });
    expect(result[1].metrics).toEqual({ type: 'tir', tirs: [1, 2, 3], totalPoints: 6 });
    expect(result[2].metrics).toEqual({ type: 'glisse_crosse', tempsMs: 21000, penalites: 1 });
  });

  it('date de la tentative = créneau challenge de l’équipe (heure de Paris)', async () => {
    const repo = buildRepo([{ ...vierge(21), TIME_VITESSE: 7000 }]);
    const [t] = await repo.findAll();
    expect(t.createdAt.toISOString()).toBe('2027-05-15T08:00:00.000Z');
  });

  describe('CA4 : gardiens inchangés', () => {
    it('gardien vierge ⇒ aucune tentative', async () => {
      await expect(buildRepo([vierge(30, 'G')]).findAll()).resolves.toEqual([]);
    });

    it('gardien complet ⇒ vitesse gardien + arrêt gardien', async () => {
      const repo = buildRepo([
        {
          ...vierge(31, 'G'),
          GARDIEN_TIME_VITESSE: 8000,
          GARDIEN_TIME_ATELIER: 30000,
          GARDIEN_NB_BUT: 4,
          GARDIEN_TIME_TOTAL: 50000,
        },
      ]);
      const result = await repo.findAll();
      expect(result.map((t) => [t.id, t.atelierId])).toEqual([
        ['31-gardien-vitesse', 'atelier-gardien-vitesse'],
        ['31-gardien-arret', 'atelier-gardien-arret'],
      ]);
      expect(result[0].metrics).toEqual({ type: 'vitesse', tempsMs: 8000 });
      expect(result[1].metrics).toEqual({
        type: 'gardien_arret',
        tempsMs: 30000,
        nbButs: 4,
        tempsTotal: 50000,
      });
    });

    it('gardien : seule la vitesse ⇒ une tentative', async () => {
      const repo = buildRepo([{ ...vierge(32, 'G'), GARDIEN_TIME_VITESSE: 8000 }]);
      const result = await repo.findAll();
      expect(result.map((t) => t.atelierId)).toEqual(['atelier-gardien-vitesse']);
    });

    it('gardien avec colonnes de champ renseignées ⇒ ignorées', async () => {
      const repo = buildRepo([
        { ...vierge(33, 'G'), TIME_VITESSE: 7000, TIR1: 1, TIME_SLALOM: 20000 },
      ]);
      await expect(repo.findAll()).resolves.toEqual([]);
    });
  });

  it('mélange : seules les tentatives saisies ressortent', async () => {
    const repo = buildRepo([
      vierge(1),
      { ...vierge(2), TIME_VITESSE: 7000 },
      vierge(3, 'G'),
      { ...vierge(4), TIR1: 0, TIR2: 0, TIR3: 0 },
    ]);
    const result = await repo.findAll();
    expect(result.map((t) => t.id)).toEqual(['2-vitesse', '4-tir']);
  });

  it('reste en lecture seule', async () => {
    const repo = buildRepo([]);
    await expect(repo.clear()).rejects.toThrow('read-only');
  });
});

describe('MySqlTentativeAtelierRepository : pénalité porte de l’édition active (feature 1)', () => {
  const glisseur = { ...vierge(20), TIME_SLALOM: 18_200, NB_PORTES: 2 };
  const repoAvec = (penalite: unknown) => {
    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce([glisseur])
      .mockResolvedValueOnce([{ ID: 1, CHALLENGE_SAMEDI_SQL: null }]);
    if (penalite instanceof Error) queryRaw.mockRejectedValueOnce(penalite);
    else queryRaw.mockResolvedValueOnce(penalite);
    return { queryRaw, repo: new MySqlTentativeAtelierRepository({ $queryRaw: queryRaw } as unknown as PrismaService) };
  };

  it('pénalité 3 s → penaliteMs 3000 dans les metrics glisse', async () => {
    const { repo } = repoAvec([{ porte: 3 }]);
    const [t] = await repo.findAll();
    expect(t.metrics).toEqual({ type: 'glisse_crosse', tempsMs: 18_200, penalites: 2, penaliteMs: 3_000 });
  });

  it('pénalité 0 (bigint) → penaliteMs 0', async () => {
    const { repo } = repoAvec([{ porte: 0n }]);
    expect((await repo.findAll())[0].metrics).toMatchObject({ penaliteMs: 0 });
  });

  it.each([
    ['5 s explicite', [{ porte: 5 }]],
    ['NULL', [{ porte: null }]],
    ['aucune édition', []],
    ['colonne absente (erreur SQL)', new Error("Unknown column 'challenge_penalite_porte_s'")],
    ['valeur invalide', [{ porte: 99 }]],
  ])('%s → défaut 5 s : metrics inchangées (contrat public identique)', async (_l, penalite) => {
    const { repo } = repoAvec(penalite);
    expect((await repo.findAll())[0].metrics).toEqual({ type: 'glisse_crosse', tempsMs: 18_200, penalites: 2 });
  });

  it('lit l’édition active (hors CREATION_NOUVEAU_TOURNOI, la plus récente)', async () => {
    const { queryRaw, repo } = repoAvec([{ porte: 3 }]);
    await repo.findAll();
    const sql = (queryRaw.mock.calls[2][0] as string[]).join('?');
    expect(sql).toContain('challenge_penalite_porte_s');
    expect(sql).toContain("etape <> 'CREATION_NOUVEAU_TOURNOI'");
    expect(sql).toContain('ORDER BY created_at DESC');
  });
});
