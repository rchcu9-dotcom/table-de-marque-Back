import { Equipe } from '@/domain/equipe/entities/equipe.entity';
import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import { ImpactResultatService, versPlaceImpact } from './impact-resultat.service';

// Spec tdm-validation-resultat-et-impact §2.3 (onglet « Impact »), track A4.5.

const equipe = (nom: string, rang: number, joues = 2, points = 2) =>
  new Equipe(nom, nom, null, 'A', 'Poule A', rang, joues, 0, 0, 0, points, 0, 0, 0);

const slot = (id: number, resolu: boolean, nom: string | null = null) =>
  new PlanningMatchSlot(id, 2027, 30 + id, 1, 'ref', `${id}e Poule A`, null, 'A', id, resolu, resolu ? id : null, nom, null, false);

function make(classements: (Equipe[] | null)[], relus: Map<number, PlanningMatchSlot> = new Map()) {
  const equipeRepo = {
    findClassementByPoule: jest.fn(),
  };
  for (const c of classements) {
    equipeRepo.findClassementByPoule.mockResolvedValueOnce(c ? { pouleCode: 'A', pouleName: 'Poule A', equipes: c } : null);
  }
  const slotRepo = { findById: jest.fn(async (id: number) => relus.get(id) ?? null) };
  return { service: new ImpactResultatService(equipeRepo as any, slotRepo as any), equipeRepo, slotRepo };
}

describe('ImpactResultatService', () => {
  it('versPlaceImpact : équipe null tant que non résolue, raison facultative', () => {
    expect(versPlaceImpact(slot(1, false))).toEqual({ slotId: 1, numMatch: 31, cote: 1, libellePlaceholder: '1e Poule A', equipeNom: null });
    expect(versPlaceImpact(slot(2, true, 'Rennes'), 'r')).toMatchObject({ equipeNom: 'Rennes', raison: 'r' });
  });

  it('photographier : classement trié par rang pour un match de poule ; rien hors poule', async () => {
    const { service, equipeRepo } = make([[equipe('B', 2), equipe('A', 1)]]);

    const photo = await service.photographier('A', []);
    expect(photo.classement!.map((e) => e.name)).toEqual(['A', 'B']);

    const horsPoule = await service.photographier(null, []);
    expect(horsPoule).toEqual({ pouleCode: null, classement: null, slots: [] });
    expect(equipeRepo.findClassementByPoule).toHaveBeenCalledTimes(1);
  });

  it('comparer : rangs avant/après et variations (nom normalisé)', async () => {
    const { service } = make([
      [equipe('Rennes', 1), equipe('Brest', 2), equipe('Nantes', 3)],
      [equipe('Brest', 1, 3, 4), equipe('RENNES ', 2, 3, 2), equipe('Nantes', 3), equipe('Vannes', 4)],
    ]);
    const avant = await service.photographier('A', []);

    const impact = await service.comparer(29, avant, [], null);

    expect(impact.classement).toEqual([
      expect.objectContaining({ equipeNom: 'Brest', rangAvant: 2, rangApres: 1, variation: 'monte', joues: 3, points: 4 }),
      expect.objectContaining({ equipeNom: 'RENNES ', rangAvant: 1, rangApres: 2, variation: 'descend' }),
      expect.objectContaining({ equipeNom: 'Nantes', rangAvant: 3, rangApres: 3, variation: 'stable' }),
      expect.objectContaining({ equipeNom: 'Vannes', rangAvant: null, rangApres: 4, variation: 'nouveau' }),
    ]);
    expect(impact).toMatchObject({ numMatch: 29, pouleCode: 'A', erreurResolution: null });
  });

  it("comparer : places attribuées (non résolues avant, résolues après), en attente avec raison d'ambiguïté, déjà résolues ignorées", async () => {
    const avantSlots = [slot(1, false), slot(2, false), slot(3, true, 'Nantes'), slot(4, false)];
    const relus = new Map([
      [1, slot(1, true, 'Rennes')],
      [2, slot(2, false)],
      [3, slot(3, true, 'Nantes')],
      // 4 : introuvable à la relecture → photo d'avant
    ]);
    const { service } = make([], relus);

    const impact = await service.comparer(
      29,
      { pouleCode: null, classement: null, slots: avantSlots },
      [{ slot: slot(2, false), ambigu: true, raison: 'Égalité non départagée' }],
      'erreur',
    );

    expect(impact.classement).toEqual([]);
    expect(impact.placesAttribuees).toEqual([expect.objectContaining({ slotId: 1, equipeNom: 'Rennes' })]);
    expect(impact.placesEnAttente).toEqual([
      expect.objectContaining({ slotId: 2, equipeNom: null, raison: 'Égalité non départagée' }),
      expect.objectContaining({ slotId: 4, equipeNom: null }),
    ]);
    expect(impact.placesEnAttente[1]).not.toHaveProperty('raison');
    expect(impact.erreurResolution).toBe('erreur');
  });

  it('classement introuvable après : classement vide', async () => {
    const { service } = make([[equipe('A', 1)], null]);
    const avant = await service.photographier('A', []);
    expect((await service.comparer(29, avant, [], null)).classement).toEqual([]);
  });
});
