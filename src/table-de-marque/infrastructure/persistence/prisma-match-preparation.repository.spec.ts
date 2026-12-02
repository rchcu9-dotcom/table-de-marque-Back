import { PrismaMatchPreparationRepository } from './prisma-match-preparation.repository';
import { MatchPreparation } from '../../domain/entities/match-preparation.entity';

const APPEL = new Date('2026-11-21T09:30:00.000Z');
const MAJ = new Date('2026-11-21T09:31:00.000Z');

const ROW = {
  numMatch: 29,
  equipe1AppeleeAt: APPEL,
  equipe2AppeleeAt: null,
  feuillesVerifiees: true,
  arbitresPresents: false,
  updatedBy: 7,
  createdAt: APPEL,
  updatedAt: MAJ,
};

function makeRepo() {
  const prisma = {
    matchPreparation: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    taMatch: { findUnique: jest.fn() },
  };
  return { repo: new PrismaMatchPreparationRepository(prisma as any), prisma };
}

describe('PrismaMatchPreparationRepository', () => {
  describe('findByNumMatch', () => {
    it('convertit la ligne en entité', async () => {
      const { repo, prisma } = makeRepo();
      prisma.matchPreparation.findUnique.mockResolvedValue(ROW);

      const prep = await repo.findByNumMatch(29);

      expect(prisma.matchPreparation.findUnique).toHaveBeenCalledWith({ where: { numMatch: 29 } });
      expect(prep).toBeInstanceOf(MatchPreparation);
      expect(prep).toMatchObject({
        numMatch: 29,
        equipe1AppeleeAt: APPEL,
        equipe2AppeleeAt: null,
        feuillesVerifiees: true,
        arbitresPresents: false,
        updatedBy: 7,
        updatedAt: MAJ,
      });
    });

    it('null si aucune ligne', async () => {
      const { repo, prisma } = makeRepo();
      prisma.matchPreparation.findUnique.mockResolvedValue(null);

      await expect(repo.findByNumMatch(29)).resolves.toBeNull();
    });
  });

  describe('upsert', () => {
    it('crée ou met à jour la ligne par num_match, sans écrire created_at/updated_at', async () => {
      const { repo, prisma } = makeRepo();
      prisma.matchPreparation.upsert.mockResolvedValue(ROW);

      const result = await repo.upsert(
        new MatchPreparation(29, APPEL, null, true, false, 7, new Date()),
      );

      const data = {
        equipe1AppeleeAt: APPEL,
        equipe2AppeleeAt: null,
        feuillesVerifiees: true,
        arbitresPresents: false,
        updatedBy: 7,
      };
      expect(prisma.matchPreparation.upsert).toHaveBeenCalledWith({
        where: { numMatch: 29 },
        create: { numMatch: 29, ...data },
        update: data,
      });
      expect(result.updatedAt).toEqual(MAJ);
    });
  });

  describe('findEquipesDuMatch', () => {
    it('renvoie les ids d’équipe de TA_MATCHS', async () => {
      const { repo, prisma } = makeRepo();
      prisma.taMatch.findUnique.mockResolvedValue({ equipeId1: 10, equipeId2: 20 });

      await expect(repo.findEquipesDuMatch(29)).resolves.toEqual({ equipeId1: 10, equipeId2: 20 });
      expect(prisma.taMatch.findUnique).toHaveBeenCalledWith({
        where: { numMatch: 29 },
        select: { equipeId1: true, equipeId2: true },
      });
    });

    it('place non résolue : id null', async () => {
      const { repo, prisma } = makeRepo();
      prisma.taMatch.findUnique.mockResolvedValue({ equipeId1: null, equipeId2: 20 });

      await expect(repo.findEquipesDuMatch(31)).resolves.toEqual({ equipeId1: null, equipeId2: 20 });
    });

    it('null si le N° est absent de TA_MATCHS', async () => {
      const { repo, prisma } = makeRepo();
      prisma.taMatch.findUnique.mockResolvedValue(null);

      await expect(repo.findEquipesDuMatch(999)).resolves.toBeNull();
    });
  });
});
