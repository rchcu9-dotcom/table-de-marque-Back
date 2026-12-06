import { ClassementPouleEngine } from '@/domain/equipe/services/classement-poule.engine';
import { GetClassementsGroupesUseCase } from './get-classements-groupes.usecase';
import type { StructureTournoi } from '../../../domain/structure/structure-tournoi';
import type { DonneesClassementsGroupes } from '../../../domain/repositories/tournoi-public.reader';

const structure = (o: Partial<StructureTournoi> = {}): StructureTournoi =>
  ({
    editionId: 27,
    planningPublie: true,
    phases: [
      {
        id: 1,
        nom: 'Brassage',
        ordre: 1,
        groupes: [
          { id: 10, nom: 'Poule A', ordre: 1, nature: 'POULE' },
          { id: 11, nom: 'Finale', ordre: 2, nature: 'FINALE' },
        ],
      },
    ],
    ...o,
  }) as unknown as StructureTournoi;

const donnees = (o: Partial<DonneesClassementsGroupes> = {}): DonneesClassementsGroupes => ({
  matchs: [
    {
      numMatch: 1,
      groupeId: 10,
      equipeId1: 1,
      equipeId2: 2,
      libelle1: 'Lions',
      libelle2: 'Tigres',
      score: { scoreA: 2, scoreB: 1 },
    },
  ],
  nomParEquipeId: new Map([
    [1, 'Lions'],
    [2, 'Tigres'],
  ]),
  logoParNom: () => null,
  ...o,
});

function make(edition: { id: number; reglesTieBreak?: unknown } = { id: 27 }) {
  const editions = { getEditionActive: jest.fn().mockResolvedValue(edition) };
  const reader = { lireClassementsGroupes: jest.fn().mockResolvedValue(donnees()) };
  const useCase = new GetClassementsGroupesUseCase(editions as any, reader as any);
  return { useCase, editions, reader };
}

describe('GetClassementsGroupesUseCase', () => {
  it('classe les groupes de poule de l\'édition active', async () => {
    const { useCase, reader } = make();

    const res = await useCase.execute(structure());

    expect(reader.lireClassementsGroupes).toHaveBeenCalledWith(27);
    expect(res).toHaveLength(1);
    expect(res[0].groupeId).toBe(10);
    expect(res[0].equipes.map((l) => l.nom)).toEqual(['Lions', 'Tigres']);
  });

  it('planning non publié : [] sans aucune lecture', async () => {
    const { useCase, editions, reader } = make();
    expect(await useCase.execute(structure({ planningPublie: false }))).toEqual([]);
    expect(editions.getEditionActive).not.toHaveBeenCalled();
    expect(reader.lireClassementsGroupes).not.toHaveBeenCalled();
  });

  it('structure sans groupe du graphe (legacy, ids ≤ 0) : []', async () => {
    const { useCase, reader } = make();
    const legacy = structure({
      phases: [
        { id: -1, nom: 'Brassage', ordre: 1, groupes: [{ id: -1, nom: 'A', ordre: 1, nature: null }] },
      ] as any,
    });
    expect(await useCase.execute(legacy)).toEqual([]);
    expect(reader.lireClassementsGroupes).not.toHaveBeenCalled();
  });

  it('édition active différente de celle de la structure : []', async () => {
    const { useCase, reader } = make({ id: 28 });
    expect(await useCase.execute(structure())).toEqual([]);
    expect(reader.lireClassementsGroupes).not.toHaveBeenCalled();
  });

  it('aucun match rattaché : []', async () => {
    const { useCase, reader } = make();
    reader.lireClassementsGroupes.mockResolvedValue(donnees({ matchs: [] }));
    expect(await useCase.execute(structure())).toEqual([]);
  });

  it("passe les règles de départage de l'édition si c'est un tableau", async () => {
    const spy = jest.spyOn(ClassementPouleEngine.prototype, 'compute');
    const { useCase } = make({ id: 27, reglesTieBreak: ['DIFF'] });
    await useCase.execute(structure());
    expect(spy).toHaveBeenLastCalledWith([1, 2], expect.any(Array), ['DIFF']);

    const { useCase: sansRegles } = make({ id: 27, reglesTieBreak: 'invalide' });
    await sansRegles.execute(structure());
    expect(spy).toHaveBeenLastCalledWith([1, 2], expect.any(Array), null);
    spy.mockRestore();
  });
});
