import {
  PrismaMatchPenaliteRepository,
  colonnesDuree,
  lireDureeSecondes,
} from './prisma-match-penalite.repository';

const ROW = {
  id: 8,
  numMatch: 29,
  equipeId: 10,
  joueurId: 101,
  typePenaliteCode: 'mineure',
  dureeMinutes: 1,
  dureeSecondes: 60,
  tempsJeuDebut: 240,
  createdAt: new Date('2027-05-22T08:00:00Z'),
};

function makeRepo() {
  const prisma = {
    matchPenalite: {
      create: jest.fn().mockResolvedValue(ROW),
      update: jest.fn().mockResolvedValue(ROW),
      delete: jest.fn().mockResolvedValue(ROW),
      findUnique: jest.fn().mockResolvedValue(ROW),
      findMany: jest.fn().mockResolvedValue([ROW]),
    },
  };
  return { repo: new PrismaMatchPenaliteRepository(prisma as any), prisma };
}

describe('colonnesDuree / lireDureeSecondes (migration 20261122000000)', () => {
  it.each([
    [30, 1],
    [60, 1],
    [90, 2],
    [120, 2],
    [600, 10],
    [1200, 20],
  ])('%i s → duree_secondes %i et duree_minutes héritée arrondie au supérieur (%i)', (s, min) => {
    expect(colonnesDuree(s)).toEqual({ dureeSecondes: s, dureeMinutes: min });
  });

  it('lecture : duree_secondes si renseignée', () => {
    expect(lireDureeSecondes({ dureeSecondes: 90, dureeMinutes: 2 })).toBe(90);
  });

  it('ligne antérieure à la migration (duree_secondes NULL) : duree_minutes × 60', () => {
    expect(lireDureeSecondes({ dureeSecondes: null, dureeMinutes: 2 })).toBe(120);
  });
});

describe('PrismaMatchPenaliteRepository', () => {
  const params = { equipeId: 10, joueurId: 101, typePenaliteCode: 'mineure', dureeSecondes: 90, tempsJeuDebut: 240 };

  it('create écrit les deux colonnes de durée', async () => {
    const { repo, prisma } = makeRepo();
    const p = await repo.create({ numMatch: 29, ...params });
    expect(prisma.matchPenalite.create).toHaveBeenCalledWith({
      data: { numMatch: 29, ...params, dureeSecondes: 90, dureeMinutes: 2 },
    });
    expect(p.dureeSecondes).toBe(60);
    expect(p).not.toHaveProperty('dureeMinutes');
  });

  it('update conserve l’id et écrit les deux colonnes', async () => {
    const { repo, prisma } = makeRepo();
    await repo.update(8, params);
    expect(prisma.matchPenalite.update).toHaveBeenCalledWith({
      where: { id: 8 },
      data: { ...params, dureeSecondes: 90, dureeMinutes: 2 },
    });
  });

  it('findById : entité, ou null', async () => {
    const { repo, prisma } = makeRepo();
    expect((await repo.findById(8))?.id).toBe(8);
    expect(prisma.matchPenalite.findUnique).toHaveBeenCalledWith({ where: { id: 8 } });
    prisma.matchPenalite.findUnique.mockResolvedValueOnce(null);
    expect(await repo.findById(9)).toBeNull();
  });

  it('findByNumMatch : lignes héritées converties en secondes', async () => {
    const { repo, prisma } = makeRepo();
    prisma.matchPenalite.findMany.mockResolvedValueOnce([ROW, { ...ROW, id: 9, dureeSecondes: null, dureeMinutes: 5 }]);
    const res = await repo.findByNumMatch(29);
    expect(prisma.matchPenalite.findMany).toHaveBeenCalledWith({ where: { numMatch: 29 }, orderBy: { createdAt: 'asc' } });
    expect(res.map((p) => p.dureeSecondes)).toEqual([60, 300]);
  });

  it('delete', async () => {
    const { repo, prisma } = makeRepo();
    await repo.delete(8);
    expect(prisma.matchPenalite.delete).toHaveBeenCalledWith({ where: { id: 8 } });
  });
});
