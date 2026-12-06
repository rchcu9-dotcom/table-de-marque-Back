/**
 * Non-régression du tirage des poules (architecture A8) : une équipe placée
 * mais sans fiche ta_equipes (ref:<equipeRefId> ou libre:<placeId>) part en
 * EQUIPE_ID NULL avec son libellé, et un slot placeholder SANS pouleCode ni
 * numMatchSource est créé — que le résolveur automatique ignore.
 */
import { PrismaPlanningMatchWriter } from './prisma-planning-match-writer.repository';
import { makeMatchGenere } from '../../application/services/__fixtures__/planning.fixtures';

function makePrisma() {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    planningMatchSlot: { upsert: jest.fn().mockResolvedValue({}) },
    planningMatchGroupe: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    formatGroupe: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const prisma = {
    $transaction: jest.fn(async (cb: (t: typeof tx) => Promise<void>) =>
      cb(tx),
    ),
    $executeRaw: jest.fn().mockResolvedValue(1),
    taMatch: { findUnique: jest.fn() },
    taEquipe: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
    },
  };
  return { prisma, tx };
}

describe('PrismaPlanningMatchWriter — équipes du tirage non synchronisées', () => {
  it('ref:<id> et libre:<placeId> : un slot par côté, sans pouleCode ni numMatchSource', async () => {
    const { prisma, tx } = makePrisma();
    const writer = new PrismaPlanningMatchWriter(prisma as any);

    const count = await writer.ecrireMatchs(
      [
        makeMatchGenere({
          numMatch: 3,
          equipe1Ref: 'ref:4',
          equipe1Nom: 'Rennes',
          equipe2Ref: 'libre:204',
          equipe2Nom: 'Invités suisses',
        }),
      ],
      new Map(), // aucune équipe synchronisée
      2,
    );

    expect(count).toBe(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.planningMatchSlot.upsert).toHaveBeenCalledTimes(2);
    const crees = tx.planningMatchSlot.upsert.mock.calls.map(
      ([arg]: any) => arg.create,
    );
    expect(crees).toEqual([
      expect.objectContaining({
        editionId: 2,
        numMatch: 3,
        cote: 1,
        ref: 'ref:4',
        libellePlaceholder: 'Rennes',
        pouleCode: null,
        rangPoule: null,
        numMatchSource: null,
      }),
      expect.objectContaining({
        cote: 2,
        ref: 'libre:204',
        libellePlaceholder: 'Invités suisses',
        pouleCode: null,
        numMatchSource: null,
      }),
    ]);
  });

  it('une équipe synchronisée (real:) à côté d’une ref: : un seul slot', async () => {
    const { prisma, tx } = makePrisma();
    const writer = new PrismaPlanningMatchWriter(prisma as any);
    await writer.ecrireMatchs(
      [
        makeMatchGenere({
          numMatch: 4,
          equipe1Ref: 'real:9',
          equipe2Ref: 'ref:4',
          equipe2Nom: 'Rennes',
        }),
      ],
      new Map([['real:9', 9]]),
      2,
    );
    expect(tx.planningMatchSlot.upsert).toHaveBeenCalledTimes(1);
    expect(tx.planningMatchSlot.upsert.mock.calls[0][0].create).toMatchObject({
      cote: 2,
      ref: 'ref:4',
    });
  });
});
