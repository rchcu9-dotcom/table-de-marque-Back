import { PrismaCreneauActiviteRepository } from './prisma-creneau-activite.repository';

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    editionId: 1,
    activiteId: 10,
    date: new Date('2026-05-23T00:00:00.000Z'),
    heureDebut: new Date('2026-05-23T12:00:00.000Z'),
    dureeMin: 40,
    equipeId: null,
    equipeLabel: null,
    statut: 'LIBRE',
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makePrisma() {
  const tx = {
    creneauActivite: {
      update: jest.fn().mockResolvedValue(makeRow({ statut: 'CONFIRME' })),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (cb: (tx: typeof tx) => Promise<void>) => cb(tx)),
    creneauActivite: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue(makeRow()),
      update: jest.fn().mockResolvedValue(makeRow()),
      delete: jest.fn().mockResolvedValue(makeRow()),
    },
  };
  return { prisma, tx };
}

describe('PrismaCreneauActiviteRepository', () => {
  describe('findByEdition', () => {
    it('filtre par édition et trie par heureDebut croissante', async () => {
      const { prisma } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);

      await repo.findByEdition(1);

      expect(prisma.creneauActivite.findMany).toHaveBeenCalledWith({
        where: { editionId: 1 },
        orderBy: [{ heureDebut: 'asc' }],
      });
    });

    it('mappe les lignes en entités CreneauActivite', async () => {
      const { prisma } = makePrisma();
      prisma.creneauActivite.findMany.mockResolvedValue([makeRow({ id: 7 })]);
      const repo = new PrismaCreneauActiviteRepository(prisma as any);

      const [entity] = await repo.findByEdition(1);

      expect(entity.id).toBe(7);
    });
  });

  describe('findLibresByEdition', () => {
    it("filtre par édition et statut LIBRE", async () => {
      const { prisma } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);

      await repo.findLibresByEdition(1);

      expect(prisma.creneauActivite.findMany).toHaveBeenCalledWith({
        where: { editionId: 1, statut: 'LIBRE' },
        orderBy: [{ heureDebut: 'asc' }],
      });
    });
  });

  describe('findConfirmesByEdition', () => {
    it('filtre par édition et statut CONFIRME', async () => {
      const { prisma } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);

      await repo.findConfirmesByEdition(1);

      expect(prisma.creneauActivite.findMany).toHaveBeenCalledWith({
        where: { editionId: 1, statut: 'CONFIRME' },
        orderBy: [{ heureDebut: 'asc' }],
      });
    });
  });

  describe('create', () => {
    it("crée un créneau LIBRE (statut par défaut du schéma) rattaché à l'édition et à l'activité", async () => {
      const { prisma } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);
      const data = {
        activiteId: 10,
        date: new Date('2026-05-23T00:00:00.000Z'),
        heureDebut: new Date('2026-05-23T12:00:00.000Z'),
        dureeMin: 40,
      };

      await repo.create(1, data);

      expect(prisma.creneauActivite.create).toHaveBeenCalledWith({
        data: { editionId: 1, ...data },
      });
    });
  });

  describe('update', () => {
    it('met à jour la configuration du créneau (date/heureDebut/dureeMin/activiteId)', async () => {
      const { prisma } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);
      const data = {
        activiteId: 20,
        date: new Date('2026-05-24T00:00:00.000Z'),
        heureDebut: new Date('2026-05-24T13:00:00.000Z'),
        dureeMin: 30,
      };

      await repo.update(1, 1, data);

      expect(prisma.creneauActivite.update).toHaveBeenCalledWith({
        where: { id: 1 },
        data: { editionId: 1, ...data },
      });
    });
  });

  describe('delete', () => {
    it('supprime le créneau identifié par son id', async () => {
      const { prisma } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);

      await repo.delete(1, 1);

      expect(prisma.creneauActivite.delete).toHaveBeenCalledWith({ where: { id: 1 } });
    });
  });

  describe('assignerEquipes', () => {
    it('met à jour chaque créneau assigné (equipeId/equipeLabel, heureDebut, statut CONFIRME) dans une transaction, plus jamais un INSERT', async () => {
      const { prisma, tx } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);
      const h1 = new Date('2026-05-23T11:00:00.000Z');
      // Heure ajustée depuis l'écran (spec planning-violations-4, J4).
      const h2 = new Date('2026-05-23T10:25:00.000Z');

      await repo.assignerEquipes(1, [
        { creneauId: 1, equipeId: 42, equipeLabel: null, heureDebut: h1 },
        { creneauId: 2, equipeId: null, equipeLabel: '1er Poule A', heureDebut: h2 },
      ]);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.creneauActivite.update).toHaveBeenCalledTimes(2);
      expect(tx.creneauActivite.update).toHaveBeenNthCalledWith(1, {
        where: { id: 1 },
        data: { equipeId: 42, equipeLabel: null, heureDebut: h1, statut: 'CONFIRME' },
      });
      expect(tx.creneauActivite.update).toHaveBeenNthCalledWith(2, {
        where: { id: 2 },
        data: { equipeId: null, equipeLabel: '1er Poule A', heureDebut: h2, statut: 'CONFIRME' },
      });
    });

    it("n'écrit ni la date ni la durée du créneau (J4 : le jour ne change pas)", async () => {
      const { prisma, tx } = makePrisma();
      const repo = new PrismaCreneauActiviteRepository(prisma as any);

      await repo.assignerEquipes(1, [
        { creneauId: 1, equipeId: 42, equipeLabel: null, heureDebut: new Date('2026-05-23T11:00:00.000Z') },
      ]);

      const { data } = tx.creneauActivite.update.mock.calls[0][0];
      expect(Object.keys(data).sort()).toEqual(['equipeId', 'equipeLabel', 'heureDebut', 'statut']);
    });

    it('retourne les créneaux mis à jour, mappés en entités', async () => {
      const { prisma, tx } = makePrisma();
      tx.creneauActivite.update.mockResolvedValue(makeRow({ id: 1, equipeId: 42, statut: 'CONFIRME' }));
      const repo = new PrismaCreneauActiviteRepository(prisma as any);

      const result = await repo.assignerEquipes(1, [{ creneauId: 1, equipeId: 42, equipeLabel: null, heureDebut: new Date('2026-05-23T11:00:00.000Z') }]);

      expect(result).toHaveLength(1);
      expect(result[0].statut).toBe('CONFIRME');
      expect(result[0].equipeId).toBe(42);
    });
  });
});

describe('PrismaCreneauActiviteRepository.remplacerGrille (G6)', () => {
  const DATE = new Date('2027-05-14T00:00:00.000Z');
  const data = (hhmm: string) => ({
    activiteId: 10,
    date: DATE,
    heureDebut: new Date(`2027-05-14T${hhmm}:00.000Z`),
    dureeMin: 40,
  });

  function makeTx() {
    let id = 100;
    const tx = {
      creneauActivite: {
        deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
        create: jest.fn().mockImplementation(async ({ data: d }) => makeRow({ ...d, id: id++ })),
      },
    };
    const prisma = { $transaction: jest.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) };
    return { tx, prisma, repo: new PrismaCreneauActiviteRepository(prisma as any) };
  }

  it('critère 3 : supprime seulement les LIBRE de l’activité, à cette date, puis crée, en une transaction', async () => {
    const { tx, prisma, repo } = makeTx();
    const r = await repo.remplacerGrille(2, { activiteId: 10, date: DATE }, true, [data('11:20'), data('11:25')]);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.creneauActivite.deleteMany).toHaveBeenCalledWith({
      where: { editionId: 2, activiteId: 10, date: DATE, statut: 'LIBRE' },
    });
    expect(tx.creneauActivite.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.creneauActivite.create.mock.invocationCallOrder[0],
    );
    expect(tx.creneauActivite.create).toHaveBeenCalledWith({
      data: { editionId: 2, activiteId: 10, date: DATE, heureDebut: data('11:20').heureDebut, dureeMin: 40 },
    });
    expect(r.supprimes).toBe(3);
    expect(r.crees.map((c) => c.id)).toEqual([100, 101]);
    expect(r.crees[1].heureDebut).toEqual(data('11:25').heureDebut);
  });

  it('sans remplacer : aucune suppression', async () => {
    const { tx, repo } = makeTx();
    const r = await repo.remplacerGrille(2, { activiteId: 10, date: DATE }, false, [data('11:20')]);
    expect(tx.creneauActivite.deleteMany).not.toHaveBeenCalled();
    expect(r).toMatchObject({ supprimes: 0 });
    expect(r.crees).toHaveLength(1);
  });

  it('une erreur de création fait échouer la transaction', async () => {
    const { tx, repo } = makeTx();
    tx.creneauActivite.create.mockRejectedValueOnce(new Error('contrainte'));
    await expect(
      repo.remplacerGrille(2, { activiteId: 10, date: DATE }, true, [data('11:20')]),
    ).rejects.toThrow('contrainte');
  });
});
