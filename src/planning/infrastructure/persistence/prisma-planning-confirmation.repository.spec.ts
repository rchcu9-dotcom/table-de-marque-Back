import { PrismaPlanningConfirmationRepository } from './prisma-planning-confirmation.repository';

describe('PrismaPlanningConfirmationRepository', () => {
  function monter(ligne: unknown = null) {
    const planningConfirmation = {
      create: jest.fn().mockResolvedValue({ id: 31 }),
      findFirst: jest.fn().mockResolvedValue(ligne),
    };
    const repo = new PrismaPlanningConfirmationRepository({ planningConfirmation } as any);
    return { repo, planningConfirmation };
  }

  it("record : crée la ligne et rend son id (journal de bascule)", async () => {
    const { repo, planningConfirmation } = monter();
    const data = { editionId: 2, nbMatchsCrees: 66, nbActivitesCrees: 40, forcageEquipesFictives: false };
    await expect(repo.record(data)).resolves.toEqual({ id: 31 });
    expect(planningConfirmation.create).toHaveBeenCalledWith({ data });
  });

  it("derniere : la plus récente de l'édition (confirmedAt puis id décroissants), champs utiles seulement", async () => {
    const ligne = { confirmedAt: new Date('2027-04-02T09:00:00Z'), nbMatchsCrees: 66, forcageEquipesFictives: true };
    const { repo, planningConfirmation } = monter(ligne);

    await expect(repo.derniere(2)).resolves.toBe(ligne);
    expect(planningConfirmation.findFirst).toHaveBeenCalledWith({
      where: { editionId: 2 },
      orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
      select: { confirmedAt: true, nbMatchsCrees: true, forcageEquipesFictives: true },
    });
  });

  it('derniere : null sans confirmation', async () => {
    const { repo } = monter(null);
    await expect(repo.derniere(2)).resolves.toBeNull();
  });
});
