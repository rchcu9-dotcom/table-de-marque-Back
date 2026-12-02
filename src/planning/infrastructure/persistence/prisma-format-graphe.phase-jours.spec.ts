/**
 * PrismaFormatGrapheRepository × tours par jour (spec planning-phase-sur-
 * plusieurs-jours, P9 et P10) : colonne format_phase_jours.nb_tours.
 */
import { PrismaFormatGrapheRepository } from './prisma-format-graphe.repository';

function makePrisma(phases: unknown[] = []) {
  return {
    formatPhaseJour: {
      upsert: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    formatPhase: {
      findMany: jest.fn().mockResolvedValue(phases),
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
    formatMeta: { findUnique: jest.fn().mockResolvedValue(null) },
  };
}

const repo = (prisma: ReturnType<typeof makePrisma>) =>
  new PrismaFormatGrapheRepository(prisma as any);

describe('PrismaFormatGrapheRepository — tours par jour', () => {
  describe('associerPhaseJour', () => {
    it('sans nbTours : création à NULL, association existante inchangée', async () => {
      const prisma = makePrisma();
      await repo(prisma).associerPhaseJour(5, 1);
      expect(prisma.formatPhaseJour.upsert).toHaveBeenCalledWith({
        where: { phaseId_editionJourId: { phaseId: 5, editionJourId: 1 } },
        update: {},
        create: { phaseId: 5, editionJourId: 1, nbTours: null },
      });
    });

    it('avec nbTours : création et mise à jour du nombre de tours', async () => {
      const prisma = makePrisma();
      await repo(prisma).associerPhaseJour(5, 1, 4);
      expect(prisma.formatPhaseJour.upsert).toHaveBeenCalledWith({
        where: { phaseId_editionJourId: { phaseId: 5, editionJourId: 1 } },
        update: { nbTours: 4 },
        create: { phaseId: 5, editionJourId: 1, nbTours: 4 },
      });
    });

    it('nbTours null explicite : remet l’association en automatique', async () => {
      const prisma = makePrisma();
      await repo(prisma).associerPhaseJour(5, 1, null);
      expect(prisma.formatPhaseJour.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: { nbTours: null },
          create: { phaseId: 5, editionJourId: 1, nbTours: null },
        }),
      );
    });
  });

  describe('modifierToursPhaseJour', () => {
    it('met à jour la ligne et renvoie vrai', async () => {
      const prisma = makePrisma();
      await expect(repo(prisma).modifierToursPhaseJour(5, 2, 1)).resolves.toBe(
        true,
      );
      expect(prisma.formatPhaseJour.updateMany).toHaveBeenCalledWith({
        where: { phaseId: 5, editionJourId: 2 },
        data: { nbTours: 1 },
      });
    });

    it('association absente : renvoie faux', async () => {
      const prisma = makePrisma();
      prisma.formatPhaseJour.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        repo(prisma).modifierToursPhaseJour(5, 9, null),
      ).resolves.toBe(false);
    });
  });

  describe('lecture : FormatPhase.jours', () => {
    it('getGraphe remplit jours (avec nb_tours) et garde joursIds', async () => {
      const prisma = makePrisma([
        {
          id: 5,
          editionId: 2,
          nom: 'Brassage',
          ordre: 1,
          jours: [
            { editionJourId: 1, nbTours: 4 },
            { editionJourId: 2, nbTours: null },
          ],
          groupes: [],
        },
      ]);
      const graphe = await repo(prisma).getGraphe(2);
      expect(graphe.phases[0].joursIds).toEqual([1, 2]);
      expect(graphe.phases[0].jours).toEqual([
        { editionJourId: 1, nbTours: 4 },
        { editionJourId: 2, nbTours: null },
      ]);
    });

    it('ligne sans nbTours (client ou base plus ancienne) : null', async () => {
      const prisma = makePrisma([
        {
          id: 5,
          editionId: 2,
          nom: 'Brassage',
          ordre: 1,
          jours: [{ editionJourId: 1 }],
          groupes: [],
        },
      ]);
      const graphe = await repo(prisma).getGraphe(2);
      expect(graphe.phases[0].jours).toEqual([
        { editionJourId: 1, nbTours: null },
      ]);
    });

    it('updatePhase renvoie les associations détaillées', async () => {
      const prisma = makePrisma();
      const ligne = {
        id: 5,
        editionId: 2,
        nom: 'Brassage',
        ordre: 1,
        jours: [{ editionJourId: 1, nbTours: 4 }],
      };
      prisma.formatPhase.findUnique.mockResolvedValue(ligne);
      prisma.formatPhase.update.mockResolvedValue({ ...ligne, nom: 'Poules' });
      const phase = await repo(prisma).updatePhase(5, 'Poules');
      expect(phase.joursIds).toEqual([1]);
      expect(phase.jours).toEqual([{ editionJourId: 1, nbTours: 4 }]);
    });

    it('createPhase : aucune association', async () => {
      const prisma = makePrisma();
      prisma.formatPhase.create.mockResolvedValue({
        id: 8,
        editionId: 2,
        nom: 'Nouvelle',
        ordre: 4,
        jours: [],
      });
      const phase = await repo(prisma).createPhase(2, 'Nouvelle', 4);
      expect(phase.joursIds).toEqual([]);
      expect(phase.jours).toEqual([]);
    });
  });
});
