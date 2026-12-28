import {
  COLONNES_CHAMP,
  PrismaChallengeSaisieRepository,
  donneesResultatChamp,
} from './prisma-challenge-saisie.repository';
import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import type { SaisieTrace } from '../../domain/repositories/challenge-saisie.repository';

function prismaFactice() {
  const tx = {
    taJoueur: {
      update: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn(),
    },
    challengeSaisie: { create: jest.fn().mockResolvedValue({ id: 77 }) },
  };
  const prisma = {
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn().mockResolvedValue(1),
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    inscEdition: { count: jest.fn() },
    challengeSaisie: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    challengePassage: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn().mockResolvedValue({}),
    },
  };
  return {
    prisma,
    tx,
    repo: new PrismaChallengeSaisieRepository(
      prisma as unknown as PrismaService,
    ),
  };
}

const trace = (p: Partial<SaisieTrace> = {}): SaisieTrace => ({
  id: 9,
  editionId: 3,
  taJoueurId: 2,
  taEquipeId: 10,
  atelier: 'vitesse',
  nature: 'RESULTAT',
  saisiLe: new Date('2027-05-22T10:00:00.000Z'),
  tempsMs: 14_000,
  details: null,
  ...p,
});

describe('PrismaChallengeSaisieRepository : feature 1', () => {
  it('donneesResultatChamp : colonnes ta_joueurs par atelier', () => {
    expect(
      donneesResultatChamp({
        atelier: 'vitesse',
        tempsMs: 14_660,
        source: 'CHRONO',
      }),
    ).toEqual({
      timeVitesse: 14_660,
      tempsVitesse: '0:00:14:660',
    });
    expect(donneesResultatChamp({ atelier: 'tir', tirs: [0, 3, 2] })).toEqual({
      tir1: 0,
      tir2: 3,
      tir3: 2,
    });
    expect(
      donneesResultatChamp({
        atelier: 'glisse',
        tempsMs: 18_200,
        portes: 2,
        source: 'MANUEL',
      }),
    ).toEqual({
      timeSlalom: 18_200,
      tempsSlalom: '0:00:18:200',
      nbPortes: 2,
    });
    for (const a of ['vitesse', 'tir', 'glisse'] as const) {
      expect(
        Object.keys(
          donneesResultatChamp(
            a === 'tir'
              ? { atelier: a, tirs: [1, 1, 1] }
              : ({
                  atelier: a,
                  tempsMs: 9_000,
                  portes: 0,
                  source: 'CHRONO',
                } as never),
          ),
        ).sort(),
      ).toEqual([...COLONNES_CHAMP[a]].sort());
    }
  });

  it('lireJoueur / listerJoueursEquipe sélectionnent les colonnes de champ', async () => {
    const { prisma, repo } = prismaFactice();
    const taJoueur = {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    };
    (prisma as unknown as { taJoueur: typeof taJoueur }).taJoueur = taJoueur;
    await repo.lireJoueur(2);
    await repo.listerJoueursEquipe(10);
    for (const appel of [
      taJoueur.findUnique.mock.calls[0][0],
      taJoueur.findMany.mock.calls[0][0],
    ]) {
      expect(appel.select).toEqual(
        expect.objectContaining({
          timeVitesse: true,
          timeSlalom: true,
          nbPortes: true,
          tir1: true,
          tir2: true,
          tir3: true,
        }),
      );
    }
  });

  describe('enregistrerResultatChamp (une transaction)', () => {
    it('lit l’instantané avant, met à jour ta_joueurs et écrit la trace RESULTAT', async () => {
      const { prisma, tx, repo } = prismaFactice();
      tx.taJoueur.findUnique.mockResolvedValue({
        timeSlalom: 20_000,
        tempsSlalom: '0:00:20:000',
        nbPortes: 1,
      });
      const r = await repo.enregistrerResultatChamp({
        editionId: 3,
        taJoueurId: 2,
        taEquipeId: 10,
        resultat: {
          atelier: 'glisse',
          tempsMs: 18_200,
          portes: 2,
          source: 'CHRONO',
        },
        saisiPar: 5,
      });
      expect(r).toEqual({ saisieId: 77 });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.taJoueur.findUnique).toHaveBeenCalledWith({
        where: { id: 2 },
        select: { timeSlalom: true, tempsSlalom: true, nbPortes: true },
      });
      expect(tx.taJoueur.update).toHaveBeenCalledWith({
        where: { id: 2 },
        data: { timeSlalom: 18_200, tempsSlalom: '0:00:18:200', nbPortes: 2 },
      });
      const data = tx.challengeSaisie.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        editionId: 3,
        taJoueurId: 2,
        taEquipeId: 10,
        atelier: 'glisse',
        nature: 'RESULTAT',
        tempsMs: 18_200,
        saisiPar: 5,
      });
      expect(JSON.parse(data.detailsJson)).toEqual({
        avant: { timeSlalom: 20_000, tempsSlalom: '0:00:20:000', nbPortes: 1 },
        source: 'CHRONO',
        portes: 2,
      });
    });

    it('tir : tempsMs null, tirs dans la trace ; joueur sans ligne → avant vide', async () => {
      const { tx, repo } = prismaFactice();
      tx.taJoueur.findUnique.mockResolvedValue(null);
      await repo.enregistrerResultatChamp({
        editionId: 3,
        taJoueurId: 2,
        taEquipeId: 10,
        resultat: { atelier: 'tir', tirs: [1, 2, 3] },
        saisiPar: 5,
      });
      const data = tx.challengeSaisie.create.mock.calls[0][0].data;
      expect(data.tempsMs).toBeNull();
      expect(JSON.parse(data.detailsJson)).toEqual({
        avant: {},
        tirs: [1, 2, 3],
      });
    });

    it('une erreur annule la transaction (propagée)', async () => {
      const { tx, repo } = prismaFactice();
      tx.taJoueur.findUnique.mockResolvedValue({});
      tx.challengeSaisie.create.mockRejectedValue(new Error('db'));
      await expect(
        repo.enregistrerResultatChamp({
          editionId: 3,
          taJoueurId: 2,
          taEquipeId: 10,
          resultat: { atelier: 'vitesse', tempsMs: 9_000, source: 'CHRONO' },
          saisiPar: 5,
        }),
      ).rejects.toThrow('db');
    });
  });

  describe('lecture de la trace', () => {
    it('lireSaisie : désérialise details_json (illisible → null), null si absente', async () => {
      const { prisma, repo } = prismaFactice();
      const ligne = {
        id: 9,
        editionId: 3,
        taJoueurId: 2,
        taEquipeId: 10,
        atelier: 'vitesse',
        nature: 'RESULTAT',
        saisiLe: new Date(0),
        tempsMs: 14_000,
        detailsJson: '{"avant":{"timeVitesse":0}}',
      };
      prisma.challengeSaisie.findUnique
        .mockResolvedValueOnce(ligne)
        .mockResolvedValueOnce({
          ...ligne,
          detailsJson: '{oups',
          tempsMs: null,
        })
        .mockResolvedValueOnce(null);
      await expect(repo.lireSaisie(9)).resolves.toEqual({
        id: 9,
        editionId: 3,
        taJoueurId: 2,
        taEquipeId: 10,
        atelier: 'vitesse',
        nature: 'RESULTAT',
        saisiLe: new Date(0),
        tempsMs: 14_000,
        details: { avant: { timeVitesse: 0 } },
      });
      await expect(repo.lireSaisie(9)).resolves.toMatchObject({
        details: null,
        tempsMs: null,
      });
      await expect(repo.lireSaisie(9)).resolves.toBeNull();
    });

    it('estAnnulee : compte les ANNULATION qui visent la saisie', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.challengeSaisie.count
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0);
      expect(await repo.estAnnulee(9)).toBe(true);
      expect(await repo.estAnnulee(9)).toBe(false);
      expect(prisma.challengeSaisie.count).toHaveBeenCalledWith({
        where: { nature: 'ANNULATION', annuleId: 9 },
      });
    });

    it('resultatPrecedent : dernier RESULTAT non annulé avant la saisie', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.challengeSaisie.findMany.mockResolvedValue([
        { id: 2, nature: 'RESULTAT', annuleId: null },
        { id: 4, nature: 'RESULTAT', annuleId: null },
        { id: 5, nature: 'ANNULATION', annuleId: 4 },
        { id: 6, nature: 'ABSENT', annuleId: null },
      ]);
      prisma.challengeSaisie.findUnique.mockResolvedValue({
        id: 2,
        editionId: 3,
        taJoueurId: 2,
        taEquipeId: 10,
        atelier: 'gardien_gammes',
        nature: 'RESULTAT',
        saisiLe: new Date(0),
        tempsMs: 21_000,
        detailsJson: null,
      });
      await expect(
        repo.resultatPrecedent(trace({ id: 9, atelier: 'gardien_gammes' })),
      ).resolves.toMatchObject({ id: 2, tempsMs: 21_000 });
      expect(prisma.challengeSaisie.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            editionId: 3,
            taJoueurId: 2,
            atelier: 'gardien_gammes',
            id: { lt: 9 },
          },
        }),
      );
      prisma.challengeSaisie.findMany.mockResolvedValue([]);
      await expect(repo.resultatPrecedent(trace())).resolves.toBeNull();
    });
  });

  describe('annulerSaisie (une transaction)', () => {
    it('restaure les seules colonnes autorisées, puis écrit la ligne ANNULATION', async () => {
      const { tx, repo } = prismaFactice();
      await repo.annulerSaisie({
        saisie: trace(),
        restaurer: {
          timeVitesse: 14_000,
          tempsVitesse: '0:00:14:000',
          role: 'ADMIN',
          gardienNbBut: 9,
        },
        saisiPar: 6,
      });
      expect(tx.taJoueur.update).toHaveBeenCalledWith({
        where: { id: 2 },
        data: { timeVitesse: 14_000, tempsVitesse: '0:00:14:000' },
      });
      expect(tx.challengeSaisie.create).toHaveBeenCalledWith({
        data: {
          editionId: 3,
          taJoueurId: 2,
          taEquipeId: 10,
          atelier: 'vitesse',
          nature: 'ANNULATION',
          annuleId: 9,
          saisiPar: 6,
        },
      });
    });

    it('rien à restaurer (absence) : pas d’UPDATE', async () => {
      const { tx, repo } = prismaFactice();
      await repo.annulerSaisie({
        saisie: trace({ nature: 'ABSENT' }),
        restaurer: null,
        saisiPar: 6,
      });
      expect(tx.taJoueur.update).not.toHaveBeenCalled();
      expect(tx.challengeSaisie.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('passages', () => {
    it('passagesDisponibles : information_schema, mémorisé une fois présente', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.$queryRaw
        .mockResolvedValueOnce([{ n: 0n }])
        .mockResolvedValueOnce([{ n: 1 }]);
      expect(await repo.passagesDisponibles()).toBe(false);
      expect(await repo.passagesDisponibles()).toBe(true);
      expect(await repo.passagesDisponibles()).toBe(true);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('lirePassages : map par équipe', async () => {
      const { prisma, repo } = prismaFactice();
      const d = new Date();
      prisma.challengePassage.findMany.mockResolvedValue([
        { taEquipeId: 10, appeleeAt: d, termineeAt: null },
      ]);
      expect(await repo.lirePassages(3)).toEqual(
        new Map([[10, { appeleeA: d, termineeA: null }]]),
      );
      expect(prisma.challengePassage.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { editionId: 3 } }),
      );
    });

    it('appelerEquipe : upsert ; la première date d’appel est conservée', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.challengePassage.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ appeleeAt: new Date() });
      await repo.appelerEquipe(3, 10, 5);
      expect(prisma.challengePassage.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { editionId_taEquipeId: { editionId: 3, taEquipeId: 10 } },
          create: expect.objectContaining({
            editionId: 3,
            taEquipeId: 10,
            updatedBy: 5,
            appeleeAt: expect.any(Date),
          }),
        }),
      );
      await repo.appelerEquipe(3, 10, 6);
      expect(prisma.challengePassage.upsert).toHaveBeenCalledTimes(1);
    });

    it('terminerPassage : upsert de terminee_at', async () => {
      const { prisma, repo } = prismaFactice();
      await repo.terminerPassage(3, 10, 5);
      expect(prisma.challengePassage.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: { termineeAt: expect.any(Date), updatedBy: 5 },
          create: expect.objectContaining({ termineeAt: expect.any(Date) }),
        }),
      );
    });
  });

  describe('paramètres (SQL brut, colonnes hors modèle Prisma)', () => {
    it('lireParametres : valeurs, NULL → 5 s, bigint accepté', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.$queryRaw
        .mockResolvedValueOnce([{ porte: 3n, but: null }])
        .mockResolvedValueOnce([]);
      await expect(repo.lireParametres(3)).resolves.toEqual({
        penalitePorteS: 3,
        penaliteButS: 5,
      });
      await expect(repo.lireParametres(3)).resolves.toEqual({
        penalitePorteS: 5,
        penaliteButS: 5,
      });
    });

    it('lireParametres : colonne absente (migration non appliquée) → défauts, sans erreur', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.$queryRaw.mockRejectedValue(
        new Error("Unknown column 'challenge_penalite_porte_s'"),
      );
      await expect(repo.lireParametres(3)).resolves.toEqual({
        penalitePorteS: 5,
        penaliteButS: 5,
      });
    });

    it('ecrireParametres : un UPDATE par valeur fournie, puis relecture', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.$queryRaw.mockResolvedValue([{ porte: 3, but: 5 }]);
      await expect(
        repo.ecrireParametres(3, { penalitePorteS: 3 }),
      ).resolves.toEqual({ penalitePorteS: 3, penaliteButS: 5 });
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      await repo.ecrireParametres(3, { penalitePorteS: 3, penaliteButS: 5 });
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(3);
      await repo.ecrireParametres(3, {});
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(3);
    });

    it('parametresDisponibles : les 2 colonnes doivent exister', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.$queryRaw
        .mockResolvedValueOnce([{ n: 2n }])
        .mockResolvedValueOnce([{ n: 1 }])
        .mockResolvedValueOnce([]);
      expect(await repo.parametresDisponibles()).toBe(true);
      expect(await repo.parametresDisponibles()).toBe(false);
      expect(await repo.parametresDisponibles()).toBe(false);
    });

    it('editionExiste', async () => {
      const { prisma, repo } = prismaFactice();
      prisma.inscEdition.count
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0);
      expect(await repo.editionExiste(3)).toBe(true);
      expect(await repo.editionExiste(8)).toBe(false);
      expect(prisma.inscEdition.count).toHaveBeenCalledWith({
        where: { id: 3 },
      });
    });
  });
});
