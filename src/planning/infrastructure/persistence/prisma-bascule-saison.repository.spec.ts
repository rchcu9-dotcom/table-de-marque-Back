import { PrismaBasculeSaisonRepository } from './prisma-bascule-saison.repository';

const ligne = (over: Record<string, unknown> = {}) => ({
  id: 7,
  editionId: 2,
  editionSortanteId: null,
  statut: 'DUMP_OK',
  utilisateurId: 1,
  auteurEmail: 'orga@example.test',
  dumpId: 30,
  dumpNomFichier: 'dump.json',
  dumpTailleOctets: 120,
  dumpSha256: 'a'.repeat(64),
  volumesPurges: null,
  volumesEquipes: null,
  nbSlotsResolus: null,
  nbMatchsCrees: null,
  confirmationId: null,
  dumpAt: new Date('2026-11-22T10:00:00Z'),
  purgeAt: null,
  synchroAt: null,
  termineeAt: null,
  abandonneeAt: null,
  ...over,
});

function makePrisma() {
  const tx = {
    planningBasculeDump: {
      create: jest.fn().mockResolvedValue({ id: 31 }),
      delete: jest.fn().mockResolvedValue({}),
    },
    planningBasculeSaison: {
      create: jest.fn().mockImplementation(async ({ data }) => ligne(data)),
      update: jest.fn().mockImplementation(async ({ data }) => ligne(data)),
      findUniqueOrThrow: jest.fn().mockResolvedValue(ligne()),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    planningBasculeSaison: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  return { prisma, tx, repo: new PrismaBasculeSaisonRepository(prisma as any) };
}

const DUMP = {
  contenu: Buffer.from([1, 2, 3]),
  sha256: 'b'.repeat(64),
  taille: 3,
  compteurs: { TA_MATCHS: 1 } as any,
  nomFichier: 'dump-2.json',
};

describe('PrismaBasculeSaisonRepository', () => {
  it('enCours : statuts non terminés, plus récente d’abord ; mappe en entité', async () => {
    const { repo, prisma } = makePrisma();
    prisma.planningBasculeSaison.findFirst.mockResolvedValue(
      ligne({ statut: 'PURGEE' }),
    );
    const b = await repo.enCours();
    expect(prisma.planningBasculeSaison.findFirst).toHaveBeenCalledWith({
      where: { statut: { in: ['DUMP_OK', 'PURGEE', 'EQUIPES_SYNCHRONISEES'] } },
      orderBy: { id: 'desc' },
    });
    expect(b).toMatchObject({
      id: 7,
      statut: 'PURGEE',
      dump: { id: 30, nomFichier: 'dump.json', tailleOctets: 120 },
    });
  });

  it('derniereTerminee : TERMINEE la plus récente ; null sans bascule', async () => {
    const { repo, prisma } = makePrisma();
    expect(await repo.derniereTerminee()).toBeNull();
    expect(prisma.planningBasculeSaison.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { statut: 'TERMINEE' } }),
    );
  });

  it('entité sans dump : dump null', async () => {
    const { repo, prisma } = makePrisma();
    prisma.planningBasculeSaison.findUnique.mockResolvedValue(
      ligne({ dumpId: null }),
    );
    expect((await repo.trouver(7))?.dump).toBeNull();
  });

  it('creerAvecDump : blob puis ligne de bascule en DUMP_OK, en une transaction', async () => {
    const { repo, tx } = makePrisma();
    const b = await repo.creerAvecDump({
      editionId: 2,
      editionSortanteId: 1,
      utilisateurId: 1,
      auteurEmail: 'x',
      dump: DUMP,
    });
    expect(tx.planningBasculeDump.create).toHaveBeenCalledWith({
      data: {
        contenu: expect.any(Uint8Array),
        sha256: DUMP.sha256,
        taille: 3,
        compteurs: DUMP.compteurs,
      },
    });
    expect(tx.planningBasculeSaison.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        editionId: 2,
        editionSortanteId: 1,
        statut: 'DUMP_OK',
        dumpId: 31,
        dumpNomFichier: 'dump-2.json',
        dumpTailleOctets: 3,
        dumpSha256: DUMP.sha256,
      }),
    });
    expect(b.statut).toBe('DUMP_OK');
  });

  it('remplacerDump : nouveau blob, ligne mise à jour, ancien blob supprimé', async () => {
    const { repo, tx } = makePrisma();
    await repo.remplacerDump(7, DUMP, { utilisateurId: 2, auteurEmail: 'y' });
    expect(tx.planningBasculeSaison.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: expect.objectContaining({
        dumpId: 31,
        dumpSha256: DUMP.sha256,
        dumpAt: expect.any(Date),
        utilisateurId: 2,
      }),
    });
    expect(tx.planningBasculeDump.delete).toHaveBeenCalledWith({
      where: { id: 30 },
    });
  });

  it('lireDump : Buffer, ou null sans dump', async () => {
    const { repo, prisma } = makePrisma();
    expect(await repo.lireDump(7)).toBeNull();
    prisma.planningBasculeSaison.findUnique.mockResolvedValue({
      ...ligne(),
      dump: { contenu: new Uint8Array([1, 2]), sha256: 'c', taille: 2 },
    });
    const d = await repo.lireDump(7);
    expect(Buffer.isBuffer(d?.contenu)).toBe(true);
    expect(d).toMatchObject({
      sha256: 'c',
      taille: 2,
      nomFichier: 'dump.json',
    });
  });

  it('avancer : conditionné au statut d’origine, date d’étape renseignée ; null si concurrent', async () => {
    const { repo, prisma } = makePrisma();
    prisma.planningBasculeSaison.findUnique.mockResolvedValue(
      ligne({ statut: 'TERMINEE' }),
    );
    const b = await repo.avancer(7, ['EQUIPES_SYNCHRONISEES'], 'TERMINEE', {
      nbMatchsCrees: 24,
      confirmationId: 55,
    });
    expect(prisma.planningBasculeSaison.updateMany).toHaveBeenCalledWith({
      where: { id: 7, statut: { in: ['EQUIPES_SYNCHRONISEES'] } },
      data: {
        statut: 'TERMINEE',
        termineeAt: expect.any(Date),
        nbMatchsCrees: 24,
        confirmationId: 55,
      },
    });
    expect(b?.statut).toBe('TERMINEE');

    prisma.planningBasculeSaison.updateMany.mockResolvedValue({ count: 0 });
    expect(await repo.avancer(7, ['DUMP_OK'], 'ABANDONNEE')).toBeNull();
  });

  it('majChamps et journal', async () => {
    const { repo, prisma } = makePrisma();
    await repo.majChamps(7, { nbSlotsResolus: 2 });
    expect(prisma.planningBasculeSaison.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { nbSlotsResolus: 2 },
    });
    prisma.planningBasculeSaison.findMany.mockResolvedValue([
      ligne({ id: 2 }),
      ligne({ id: 1 }),
    ]);
    expect((await repo.journal(2)).map((b) => b.id)).toEqual([2, 1]);
    expect(prisma.planningBasculeSaison.findMany).toHaveBeenCalledWith({
      where: { editionId: 2 },
      orderBy: { id: 'desc' },
    });
  });
});
