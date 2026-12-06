import { TournoiPublicController } from './tournoi-public.controller';

describe('TournoiPublicController — classements-groupes', () => {
  function make() {
    const structure = { editionId: 27, planningPublie: true, phases: [] };
    const getStructure = { execute: jest.fn().mockResolvedValue(structure) };
    const getCreneaux = { execute: jest.fn().mockResolvedValue([]) };
    const classements = [{ groupeId: 10, complet: false, equipes: [] }];
    const getClassementsGroupes = { execute: jest.fn().mockResolvedValue(classements) };
    const cache = {
      staleWhileRevalidate: jest.fn((_key: string, fn: () => Promise<unknown>) => fn()),
    };
    const controller = new TournoiPublicController(
      getStructure as any,
      getCreneaux as any,
      getClassementsGroupes as any,
      cache as any,
    );
    return { controller, structure, classements, getClassementsGroupes, cache };
  }

  it('lit la structure via le cache SWR et la passe au use case', async () => {
    const { controller, structure, classements, getClassementsGroupes, cache } = make();

    await expect(controller.classementsGroupes()).resolves.toBe(classements);

    expect(cache.staleWhileRevalidate).toHaveBeenCalledTimes(1);
    expect(cache.staleWhileRevalidate).toHaveBeenCalledWith('structure', expect.any(Function));
    expect(getClassementsGroupes.execute).toHaveBeenCalledWith(structure);
  });

  it("les classements eux-mêmes ne sont pas mis en cache", async () => {
    const { controller, cache } = make();
    await controller.classementsGroupes();
    const cles = cache.staleWhileRevalidate.mock.calls.map((c) => c[0]);
    expect(cles).not.toContain('classements-groupes');
  });
});
