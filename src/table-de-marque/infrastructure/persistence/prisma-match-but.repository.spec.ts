import { PrismaMatchButRepository } from './prisma-match-but.repository';

const ROW = {
  id: 42,
  numMatch: 29,
  equipeId: 10,
  buteurId: 101,
  assist1Id: null,
  assist2Id: null,
  tempsJeuSecondes: 300,
  createdAt: new Date(),
};

function makeRepo() {
  const prisma = {
    matchBut: {
      update: jest.fn().mockResolvedValue({ ...ROW, buteurId: 777 }),
      findUnique: jest.fn().mockResolvedValue(ROW),
    },
  };
  return { repo: new PrismaMatchButRepository(prisma as any), prisma };
}

describe('PrismaMatchButRepository — correction (feature 3)', () => {
  it('update : même id, remplacement complet (passeurs absents → null)', async () => {
    const { repo, prisma } = makeRepo();
    const but = await repo.update(42, { equipeId: 10, buteurId: 777, tempsJeuSecondes: 310 });
    expect(prisma.matchBut.update).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { equipeId: 10, buteurId: 777, assist1Id: null, assist2Id: null, tempsJeuSecondes: 310 },
    });
    expect(but.id).toBe(42);
    expect(but.buteurId).toBe(777);
  });

  it('findById : entité, ou null', async () => {
    const { repo, prisma } = makeRepo();
    expect((await repo.findById(42))?.numMatch).toBe(29);
    prisma.matchBut.findUnique.mockResolvedValueOnce(null);
    expect(await repo.findById(43)).toBeNull();
  });
});
