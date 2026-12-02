/**
 * PrismaFormatGrapheRepository — affectation des équipes aux places de la
 * phase 1 (spec planning-affectation-equipes-aux-poules, architecture A4) :
 * lecture des colonnes, écriture unitaire et en bloc, purge au
 * réordonnancement, report au regénéré de preset.
 */
import { PrismaFormatGrapheRepository } from './prisma-format-graphe.repository';
import { FormatGraphePropose } from '../../domain/repositories/format-graphe.repository';

function makePrisma() {
  const tx = {
    formatPhase: {
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    formatPhaseJour: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    formatGroupe: {
      create: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    formatPlace: {
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    formatLien: {
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    formatMeta: {
      upsert: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue(null),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
    formatPhase: { findMany: jest.fn().mockResolvedValue([]) },
    formatMeta: { findUnique: jest.fn().mockResolvedValue(null) },
    formatPlace: { update: jest.fn() },
  };
  return { prisma, tx };
}

const placeBrute = (over: Record<string, unknown>) => ({
  id: 100,
  groupeId: 10,
  position: 1,
  origine: 'ALIAS',
  aliasLabel: 'Place 1',
  equipeRefId: null,
  equipeLibelle: null,
  equipeRef: null,
  lienEntrant: null,
  ...over,
});

describe('PrismaFormatGrapheRepository — affectations', () => {
  describe('getGraphe', () => {
    it('mappe equipeRefId, equipeLibelle et le nom résolu (référentiel, sinon libellé)', async () => {
      const { prisma } = makePrisma();
      prisma.formatPhase.findMany.mockResolvedValue([
        {
          id: 1,
          editionId: 2,
          nom: 'Poules',
          ordre: 1,
          jours: [],
          groupes: [
            {
              id: 10,
              phaseId: 1,
              nom: 'Poule A',
              ordre: 1,
              places: [
                placeBrute({
                  id: 101,
                  equipeRefId: 4,
                  equipeRef: { nom: 'Rennes' },
                }),
                placeBrute({ id: 102, position: 2, equipeLibelle: 'Invités' }),
                placeBrute({ id: 103, position: 3 }),
              ],
              liensSortants: [],
            },
          ],
        },
      ]);
      const repo = new PrismaFormatGrapheRepository(prisma as any);
      const graphe = await repo.getGraphe(2);
      const [p1, p2, p3] = graphe.groupes[0].places;

      expect(p1).toMatchObject({
        equipeRefId: 4,
        equipeLibelle: null,
        equipeNom: 'Rennes',
      });
      expect(p1.affectee).toBe(true);
      expect(p2).toMatchObject({
        equipeRefId: null,
        equipeLibelle: 'Invités',
        equipeNom: 'Invités',
      });
      expect(p3).toMatchObject({
        equipeRefId: null,
        equipeLibelle: null,
        equipeNom: null,
      });
      expect(p3.affectee).toBe(false);
      // Le nom du référentiel est chargé avec les places.
      const include = prisma.formatPhase.findMany.mock.calls[0][0].include;
      expect(include.groupes.include.places.include.equipeRef).toEqual({
        select: { nom: true },
      });
    });
  });

  describe('affecterEquipe', () => {
    it('équipe du référentiel : equipeRefId écrit, libellé effacé', async () => {
      const { prisma } = makePrisma();
      prisma.formatPlace.update.mockResolvedValue(
        placeBrute({ id: 101, equipeRefId: 4, equipeRef: { nom: 'Rennes' } }),
      );
      const repo = new PrismaFormatGrapheRepository(prisma as any);
      const place = await repo.affecterEquipe(101, {
        placeId: 101,
        type: 'REFERENTIEL',
        equipeRefId: 4,
      });
      expect(prisma.formatPlace.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 101 },
          data: { equipeRefId: 4, equipeLibelle: null },
        }),
      );
      expect(place.equipeNom).toBe('Rennes');
    });

    it('équipe libre : libellé écrit, ref effacée', async () => {
      const { prisma } = makePrisma();
      prisma.formatPlace.update.mockResolvedValue(
        placeBrute({ equipeLibelle: 'Invités' }),
      );
      const repo = new PrismaFormatGrapheRepository(prisma as any);
      await repo.affecterEquipe(101, {
        placeId: 101,
        type: 'LIBRE',
        equipeLibelle: 'Invités',
      });
      expect(prisma.formatPlace.update.mock.calls[0][0].data).toEqual({
        equipeRefId: null,
        equipeLibelle: 'Invités',
      });
    });

    it('null : libère la place', async () => {
      const { prisma } = makePrisma();
      prisma.formatPlace.update.mockResolvedValue(placeBrute({}));
      const repo = new PrismaFormatGrapheRepository(prisma as any);
      const place = await repo.affecterEquipe(101, null);
      expect(prisma.formatPlace.update.mock.calls[0][0].data).toEqual({
        equipeRefId: null,
        equipeLibelle: null,
      });
      expect(place.affectee).toBe(false);
    });
  });

  describe('remplacerAffectationsPhase1', () => {
    it('en une transaction : vide toutes les places de l’édition, puis écrit chaque affectation', async () => {
      const { prisma, tx } = makePrisma();
      const repo = new PrismaFormatGrapheRepository(prisma as any);
      await repo.remplacerAffectationsPhase1(2, [
        { placeId: 101, type: 'REFERENTIEL', equipeRefId: 4 },
        { placeId: 201, type: 'LIBRE', equipeLibelle: 'Invités' },
      ]);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.formatPlace.updateMany).toHaveBeenCalledWith({
        where: {
          groupe: { phase: { editionId: 2 } },
          OR: [
            { equipeRefId: { not: null } },
            { equipeLibelle: { not: null } },
          ],
        },
        data: { equipeRefId: null, equipeLibelle: null },
      });
      expect(tx.formatPlace.update).toHaveBeenNthCalledWith(1, {
        where: { id: 101 },
        data: { equipeRefId: 4, equipeLibelle: null },
      });
      expect(tx.formatPlace.update).toHaveBeenNthCalledWith(2, {
        where: { id: 201 },
        data: { equipeRefId: null, equipeLibelle: 'Invités' },
      });
      // Le vidage précède les écritures.
      expect(
        tx.formatPlace.updateMany.mock.invocationCallOrder[0],
      ).toBeLessThan(tx.formatPlace.update.mock.invocationCallOrder[0]);
    });

    it('liste vide : vide seulement', async () => {
      const { prisma, tx } = makePrisma();
      await new PrismaFormatGrapheRepository(
        prisma as any,
      ).remplacerAffectationsPhase1(2, []);
      expect(tx.formatPlace.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.formatPlace.update).not.toHaveBeenCalled();
    });
  });

  describe('reordonnerPhases (A4)', () => {
    it('vide, dans la même transaction, les places qui ne sont plus en phase 1', async () => {
      const { prisma, tx } = makePrisma();
      tx.formatPhase.findFirst.mockResolvedValue({ id: 3 });
      const repo = new PrismaFormatGrapheRepository(prisma as any);
      await repo.reordonnerPhases(2, [3, 1]);

      expect(tx.formatPhase.update).toHaveBeenCalledTimes(2);
      expect(tx.formatPhase.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { editionId: 2 },
          orderBy: { ordre: 'asc' },
        }),
      );
      expect(tx.formatPlace.updateMany).toHaveBeenCalledWith({
        where: {
          groupe: { phase: { editionId: 2, id: { not: 3 } } },
          OR: [
            { equipeRefId: { not: null } },
            { equipeLibelle: { not: null } },
          ],
        },
        data: { equipeRefId: null, equipeLibelle: null },
      });
    });
  });

  describe('remplacerGrapheComplet (A4 : report des affectations)', () => {
    const propose = (
      nbPlacesA: number,
      nbPlacesB: number,
    ): FormatGraphePropose => ({
      phases: [
        {
          nom: 'Poules',
          ordre: 1,
          groupes: [
            { nom: 'Poule A', ordre: 1, nbPlaces: nbPlacesA },
            { nom: 'Poule B', ordre: 2, nbPlaces: nbPlacesB },
          ],
        },
        {
          nom: 'Finales',
          ordre: 2,
          groupes: [{ nom: 'Finale', ordre: 1, nbPlaces: 2 }],
        },
      ],
      liens: [],
    });

    function setupExistant() {
      const { prisma, tx } = makePrisma();
      tx.formatPhase.findMany.mockResolvedValue([
        {
          id: 1,
          ordre: 1,
          jours: [],
          groupes: [
            {
              id: 10,
              ordre: 1,
              liensSortants: [],
              places: [
                placeBrute({ id: 101, position: 1, equipeRefId: 1 }),
                placeBrute({ id: 103, position: 3, equipeRefId: 3 }),
              ],
            },
            {
              id: 20,
              ordre: 2,
              liensSortants: [],
              places: [
                placeBrute({ id: 201, position: 1, equipeLibelle: 'Invités' }),
                placeBrute({ id: 206, position: 6, equipeRefId: 12 }),
              ],
            },
          ],
        },
        {
          id: 2,
          ordre: 2,
          jours: [],
          groupes: [
            {
              id: 30,
              ordre: 1,
              liensSortants: [],
              // Une affectation hors phase 1 (incohérente) ne doit jamais être reportée.
              places: [placeBrute({ id: 301, position: 1, equipeRefId: 99 })],
            },
          ],
        },
      ]);
      let id = 1000;
      tx.formatPhase.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: id++, ...data }),
      );
      tx.formatGroupe.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: id++, ...data }),
      );
      tx.formatPlace.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: id++, ...data }),
      );
      return { prisma, tx };
    }

    const placesCreees = (tx: ReturnType<typeof makePrisma>['tx']) =>
      tx.formatPlace.create.mock.calls.map(([{ data }]: any) => data);

    it('reporte les affectations par (ordre du groupe, position) sur la nouvelle phase 1', async () => {
      const { prisma, tx } = setupExistant();
      await new PrismaFormatGrapheRepository(
        prisma as any,
      ).remplacerGrapheComplet(2, propose(6, 6));

      const affectees = placesCreees(tx).filter(
        (d: any) => d.equipeRefId != null || d.equipeLibelle != null,
      );
      const groupeA = tx.formatGroupe.create.mock.results[0].value;
      const groupeB = tx.formatGroupe.create.mock.results[1].value;
      const [a, b] = await Promise.all([groupeA, groupeB]);
      expect(affectees).toEqual([
        expect.objectContaining({
          groupeId: a.id,
          position: 1,
          equipeRefId: 1,
          equipeLibelle: null,
        }),
        expect.objectContaining({
          groupeId: a.id,
          position: 3,
          equipeRefId: 3,
        }),
        expect.objectContaining({
          groupeId: b.id,
          position: 1,
          equipeLibelle: 'Invités',
        }),
        expect.objectContaining({
          groupeId: b.id,
          position: 6,
          equipeRefId: 12,
        }),
      ]);
    });

    it('critère 4 : une affectation sans place cible (poule réduite) est libérée, les autres restent', async () => {
      const { prisma, tx } = setupExistant();
      await new PrismaFormatGrapheRepository(
        prisma as any,
      ).remplacerGrapheComplet(2, propose(6, 4));
      const refs = placesCreees(tx)
        .map((d: any) => d.equipeRefId)
        .filter((x: number | null) => x != null);
      expect(refs).toEqual([1, 3]); // Meyrin (B6) libérée : la poule B n'a plus que 4 places
      expect(
        placesCreees(tx).some((d: any) => d.equipeLibelle === 'Invités'),
      ).toBe(true);
    });

    it('n’affecte jamais les places des phases suivantes', async () => {
      const { prisma, tx } = setupExistant();
      await new PrismaFormatGrapheRepository(
        prisma as any,
      ).remplacerGrapheComplet(2, propose(6, 6));
      const phase2 = await tx.formatGroupe.create.mock.results[2].value;
      const placesPhase2 = placesCreees(tx).filter(
        (d: any) => d.groupeId === phase2.id,
      );
      expect(placesPhase2).toHaveLength(2);
      expect(
        placesPhase2.every(
          (d: any) => d.equipeRefId == null && d.equipeLibelle == null,
        ),
      ).toBe(true);
    });
  });
});
