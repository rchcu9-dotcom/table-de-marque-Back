import { PrismaMatchTypePenaliteRepository } from './prisma-match-type-penalite.repository';

const TYPES = [
  { code: 'mineure', libelle: 'Mineure', dureeMinutesDefaut: 2, actif: true },
  { code: 'majeure', libelle: 'Majeure', dureeMinutesDefaut: 5, actif: true },
];

function makeRepo(reglages: { typePenaliteCode: string; dureeSecondes: number }[] = []) {
  const prisma = {
    matchTypePenalite: {
      findMany: jest.fn().mockResolvedValue(TYPES),
      findUnique: jest.fn().mockResolvedValue(TYPES[0]),
    },
    matchTypePenaliteEdition: { findMany: jest.fn().mockResolvedValue(reglages) },
  };
  return { repo: new PrismaMatchTypePenaliteRepository(prisma as any), prisma };
}

describe('PrismaMatchTypePenaliteRepository', () => {
  it('findAllPourEdition : réglage de l’édition (mineure U11 = 60 s), sinon défaut du type × 60', async () => {
    const { repo, prisma } = makeRepo([{ typePenaliteCode: 'mineure', dureeSecondes: 60 }]);

    const types = await repo.findAllPourEdition(7);

    expect(prisma.matchTypePenalite.findMany).toHaveBeenCalledWith({
      where: { actif: true },
      orderBy: { dureeMinutesDefaut: 'asc' },
    });
    expect(prisma.matchTypePenaliteEdition.findMany).toHaveBeenCalledWith({
      where: { editionId: 7 },
      select: { typePenaliteCode: true, dureeSecondes: true },
    });
    expect(types.map((t) => [t.code, t.dureeSecondesDefaut])).toEqual([
      ['mineure', 60],
      ['majeure', 300],
    ]);
  });

  it('edition null (findAll) : défauts des types, sans lire les réglages', async () => {
    const { repo, prisma } = makeRepo();
    const types = await repo.findAll();
    expect(prisma.matchTypePenaliteEdition.findMany).not.toHaveBeenCalled();
    expect(types.map((t) => t.dureeSecondesDefaut)).toEqual([120, 300]);
  });

  it('findByCode : défaut du type en secondes, ou null', async () => {
    const { repo, prisma } = makeRepo();
    expect((await repo.findByCode('mineure'))?.dureeSecondesDefaut).toBe(120);
    prisma.matchTypePenalite.findUnique.mockResolvedValueOnce(null);
    expect(await repo.findByCode('xxx')).toBeNull();
  });
});
