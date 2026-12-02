import { PrismaPlanningMatchSlotRepository } from './prisma-planning-match-slot.repository';

// Spec tdm-validation-resultat-et-impact, track A5 : lecture de toutes les places dépendantes
// (résolues ou non) et dé-résolution à la réouverture.

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  editionId: 2027,
  numMatch: 31,
  cote: 1,
  ref: 'placeholder:poule-A-rang-1',
  libellePlaceholder: '1er Poule A',
  numMatchSource: null,
  pouleCode: 'A',
  rangPoule: 1,
  resolu: true,
  equipeIdResolu: 1,
  equipeNomResolu: 'Rennes',
  resoluAt: new Date('2027-05-15T12:00:00Z'),
  resoluManuellement: false,
  role: 'VAINQUEUR',
  ...overrides,
});

function make() {
  const prisma = {
    planningMatchSlot: {
      findMany: jest.fn().mockResolvedValue([row()]),
      update: jest.fn().mockResolvedValue(row({ resolu: false })),
    },
  };
  const tx = { planningMatchSlot: { update: jest.fn().mockResolvedValue({}) } };
  return { prisma, tx, repo: new PrismaPlanningMatchSlotRepository(prisma as any) };
}

describe('PrismaPlanningMatchSlotRepository — validation du résultat', () => {
  it('findTousParNumMatchSource : sans filtre sur resolu, trié par match puis côté', async () => {
    const { prisma, repo } = make();

    const slots = await repo.findTousParNumMatchSource(41);

    expect(prisma.planningMatchSlot.findMany).toHaveBeenCalledWith({
      where: { numMatchSource: 41 },
      orderBy: [{ numMatch: 'asc' }, { cote: 'asc' }],
    });
    expect(slots[0]).toMatchObject({ id: 1, resolu: true, equipeNomResolu: 'Rennes' });
  });

  it('findByPoule : toutes les places de la poule (résolues ou non) pour l’édition', async () => {
    const { prisma, repo } = make();

    await repo.findByPoule(2027, 'A');

    expect(prisma.planningMatchSlot.findMany).toHaveBeenCalledWith({
      where: { editionId: 2027, pouleCode: 'A' },
      orderBy: [{ numMatch: 'asc' }, { cote: 'asc' }],
    });
  });

  it('marquerNonResolu : remet resolu, équipe, date et drapeau manuel à zéro, dans la transaction fournie', async () => {
    const { prisma, tx, repo } = make();

    await repo.marquerNonResolu(7, tx as any);

    expect(prisma.planningMatchSlot.update).not.toHaveBeenCalled();
    expect(tx.planningMatchSlot.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { resolu: false, equipeIdResolu: null, equipeNomResolu: null, resoluAt: null, resoluManuellement: false },
    });
  });

  it('marquerNonResolu sans tx : client du dépôt', async () => {
    const { prisma, repo } = make();
    await repo.marquerNonResolu(7);
    expect(prisma.planningMatchSlot.update).toHaveBeenCalledTimes(1);
  });
});
