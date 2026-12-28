import { PrismaChallengeSaisieRepository } from './prisma-challenge-saisie.repository';
import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';

function prismaFactice() {
  const tx = {
    taJoueur: { update: jest.fn().mockResolvedValue({}) },
    challengeSaisie: { create: jest.fn().mockResolvedValue({ id: 77 }) },
  };
  const prisma = {
    $queryRaw: jest.fn(),
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    inscEdition: { findFirst: jest.fn() },
    taEquipe: { findUnique: jest.fn() },
    taJoueur: { findUnique: jest.fn(), findMany: jest.fn() },
    challengeSaisie: { findMany: jest.fn(), createMany: jest.fn() },
  };
  return {
    prisma,
    tx,
    repo: new PrismaChallengeSaisieRepository(
      prisma as unknown as PrismaService,
    ),
  };
}

describe('PrismaChallengeSaisieRepository', () => {
  describe('tableDisponible', () => {
    it('lit information_schema et mémorise une fois la table présente', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.$queryRaw
        .mockResolvedValueOnce([{ n: 0n }])
        .mockResolvedValueOnce([{ n: 1n }]);
      expect(await repo.tableDisponible()).toBe(false);
      expect(await repo.tableDisponible()).toBe(true);
      expect(await repo.tableDisponible()).toBe(true);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });
  });

  it('editionActive : même règle que EditionResolverService (hors CREATION_NOUVEAU_TOURNOI)', async () => {
    const { prisma, repo } = prismaFactice();
    prisma.inscEdition.findFirst.mockResolvedValue({
      id: 3,
      etape: 'TOURNOI_DEMARRE',
    });
    await expect(repo.editionActive()).resolves.toEqual({
      id: 3,
      etape: 'TOURNOI_DEMARRE',
    });
    expect(prisma.inscEdition.findFirst).toHaveBeenCalledWith({
      where: { etape: { not: 'CREATION_NOUVEAU_TOURNOI' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, etape: true },
    });
  });

  describe('enregistrerResultatGardien (une transaction)', () => {
    it.each([
      [
        'gardien_gammes',
        { gardienTimeAtelier: 21_340, gardienTempsAtelier: '0:00:21:340' },
      ],
      [
        'gardien_vitesse',
        { gardienTimeVitesse: 21_340, gardienTempsVitesse: '0:00:21:340' },
      ],
    ] as const)(
      '%s : colonnes TIME/TEMPS de ta_joueurs + trace RESULTAT',
      async (atelier, data) => {
        const { prisma, tx, repo } = prismaFactice();
        const r = await repo.enregistrerResultatGardien({
          editionId: 3,
          taJoueurId: 1,
          taEquipeId: 10,
          atelier,
          tempsMs: 21_340,
          details: { source: 'CHRONO' },
          saisiPar: 5,
        });
        expect(r).toEqual({ saisieId: 77 });
        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(tx.taJoueur.update).toHaveBeenCalledWith({
          where: { id: 1 },
          data,
        });
        expect(tx.challengeSaisie.create).toHaveBeenCalledWith({
          data: {
            editionId: 3,
            taJoueurId: 1,
            taEquipeId: 10,
            atelier,
            nature: 'RESULTAT',
            tempsMs: 21_340,
            detailsJson: '{"source":"CHRONO"}',
            saisiPar: 5,
          },
          select: { id: true },
        });
      },
    );

    it('ne touche ni GARDIEN_NB_BUT ni le total (mitraillette J2)', async () => {
      const { tx, repo } = prismaFactice();
      await repo.enregistrerResultatGardien({
        editionId: 3,
        taJoueurId: 1,
        taEquipeId: 10,
        atelier: 'gardien_gammes',
        tempsMs: 20_000,
        details: {},
        saisiPar: 5,
      });
      const data = tx.taJoueur.update.mock.calls[0][0].data as Record<
        string,
        unknown
      >;
      expect(Object.keys(data).sort()).toEqual([
        'gardienTempsAtelier',
        'gardienTimeAtelier',
      ]);
    });

    it('un échec de la trace propage l’erreur (la transaction annule la mise à jour)', async () => {
      const { tx, repo } = prismaFactice();
      tx.challengeSaisie.create.mockRejectedValue(new Error('table absente'));
      await expect(
        repo.enregistrerResultatGardien({
          editionId: 3,
          taJoueurId: 1,
          taEquipeId: 10,
          atelier: 'gardien_gammes',
          tempsMs: 20_000,
          details: {},
          saisiPar: 5,
        }),
      ).rejects.toThrow('table absente');
    });
  });

  describe('dernieresSaisies', () => {
    it('dernière ligne non annulée par (joueur, atelier)', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.challengeSaisie.findMany.mockResolvedValue([
        {
          id: 1,
          taJoueurId: 1,
          atelier: 'gardien_gammes',
          nature: 'ABSENT',
          annuleId: null,
        },
        {
          id: 2,
          taJoueurId: 1,
          atelier: 'gardien_gammes',
          nature: 'RESULTAT',
          annuleId: null,
        },
        {
          id: 3,
          taJoueurId: 1,
          atelier: 'gardien_vitesse',
          nature: 'ABSENT',
          annuleId: null,
        },
        {
          id: 4,
          taJoueurId: 1,
          atelier: 'gardien_vitesse',
          nature: 'PRESENT',
          annuleId: null,
        },
        {
          id: 5,
          taJoueurId: 1,
          atelier: 'gardien_vitesse',
          nature: 'ANNULATION',
          annuleId: 4,
        },
        {
          id: 6,
          taJoueurId: 30,
          atelier: 'gardien_gammes',
          nature: 'ABSENT',
          annuleId: null,
        },
      ]);
      const r = await repo.dernieresSaisies(3, [1, 30]);
      expect(prisma.challengeSaisie.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { editionId: 3, taJoueurId: { in: [1, 30] } },
          orderBy: { id: 'asc' },
        }),
      );
      expect(r.get('1:gardien_gammes')).toEqual({
        nature: 'RESULTAT',
        saisieId: 2,
      });
      expect(r.get('1:gardien_vitesse')).toEqual({
        nature: 'ABSENT',
        saisieId: 3,
      });
      expect(r.get('30:gardien_gammes')).toEqual({
        nature: 'ABSENT',
        saisieId: 6,
      });
    });

    it('sans joueur : aucune requête', async () => {
      const { prisma, repo } = prismaFactice();
      expect((await repo.dernieresSaisies(3, [])).size).toBe(0);
      expect(prisma.challengeSaisie.findMany).not.toHaveBeenCalled();
    });
  });

  it('enregistrerPresence : une ligne ABSENT/PRESENT par atelier, rien si aucun atelier', async () => {
    const { prisma, repo } = prismaFactice();
    await repo.enregistrerPresence({
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 10,
      ateliers: ['gardien_gammes', 'gardien_vitesse'],
      absent: true,
      saisiPar: 5,
    });
    expect(prisma.challengeSaisie.createMany).toHaveBeenCalledWith({
      data: [
        {
          editionId: 3,
          taJoueurId: 1,
          taEquipeId: 10,
          atelier: 'gardien_gammes',
          nature: 'ABSENT',
          saisiPar: 5,
        },
        {
          editionId: 3,
          taJoueurId: 1,
          taEquipeId: 10,
          atelier: 'gardien_vitesse',
          nature: 'ABSENT',
          saisiPar: 5,
        },
      ],
    });
    await repo.enregistrerPresence({
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 10,
      ateliers: ['gardien_gammes'],
      absent: false,
      saisiPar: 5,
    });
    expect(
      prisma.challengeSaisie.createMany.mock.calls[1][0].data[0].nature,
    ).toBe('PRESENT');
    await repo.enregistrerPresence({
      editionId: 3,
      taJoueurId: 1,
      taEquipeId: 10,
      ateliers: [],
      absent: true,
      saisiPar: 5,
    });
    expect(prisma.challengeSaisie.createMany).toHaveBeenCalledTimes(2);
  });

  it('listerEquipes : tri par heure de challenge puis par nom, nombre de gardiens', async () => {
    const { prisma, repo } = prismaFactice();
    prisma.$queryRaw.mockResolvedValue([
      { ID: 3, EQUIPE: 'Brest', CHALLENGE_SQL: null },
      { ID: 1, EQUIPE: 'Rennes', CHALLENGE_SQL: '2027-05-22 10:00:00' },
      { ID: 2, EQUIPE: 'Angers', CHALLENGE_SQL: '2027-05-22 09:00:00' },
      { ID: 4, EQUIPE: 'Alençon', CHALLENGE_SQL: null },
    ]);
    prisma.taJoueur.findMany.mockResolvedValue([
      { equipeId: 1, position: 'G' },
      { equipeId: 1, position: 'g' },
      { equipeId: 1, position: 'ATT' },
      { equipeId: 2, position: 'G' },
    ]);
    const r = await repo.listerEquipes();
    expect(r.map((e) => [e.nom, e.nbGardiens])).toEqual([
      ['Angers', 1],
      ['Rennes', 2],
      ['Alençon', 0],
      ['Brest', 0],
    ]);
    expect(r[0].challengeA).toBe('2027-05-22T07:00:00.000Z');
    expect(r[2].challengeA).toBeNull();
  });

  it('lireEquipe / lireJoueur / listerJoueursEquipe', async () => {
    const { prisma, repo } = prismaFactice();
    prisma.taEquipe.findUnique
      .mockResolvedValueOnce({ id: 1, equipe: 'Rennes' })
      .mockResolvedValueOnce(null);
    await expect(repo.lireEquipe(1)).resolves.toEqual({ id: 1, nom: 'Rennes' });
    await expect(repo.lireEquipe(2)).resolves.toBeNull();
    prisma.taJoueur.findUnique.mockResolvedValue({ id: 1 });
    await expect(repo.lireJoueur(1)).resolves.toEqual({ id: 1 });
    prisma.taJoueur.findMany.mockResolvedValue([]);
    await repo.listerJoueursEquipe(10);
    expect(prisma.taJoueur.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { equipeId: 10 },
        orderBy: [{ numero: 'asc' }, { nom: 'asc' }],
      }),
    );
  });
});
