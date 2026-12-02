import { ProposerAffectationsUseCase } from './proposer-affectations.usecase';
import {
  EQUIPES_REF_2027,
  FINALISTES_PRECEDENTS_2027,
  GROUPE_A_2027,
  GROUPE_B_2027,
  makeGraphe2027,
} from '../../services/__fixtures__/planning.fixtures';
import type { EquipeCandidateDto } from '../../dto/affectation/equipe-candidate.dto';

const IDF = 'Île-de-France';

function candidates2027(
  placees: Map<number, number> = new Map(),
): EquipeCandidateDto[] {
  const placeParRef = new Map(
    [...placees].map(([placeId, ref]) => [ref, placeId]),
  );
  return EQUIPES_REF_2027.map((e) => ({
    equipeRefId: e.id,
    nom: e.nom,
    nomComplet: null,
    logoUrl: null,
    groupeRegional: e.groupeRegional,
    statutInscription: e.statut,
    retenue: e.statut != null || placeParRef.has(e.id),
    taEquipeId: null,
    placeId: placeParRef.get(e.id) ?? null,
  }));
}

function setup(graphe = makeGraphe2027(), candidates = candidates2027()) {
  const repo = {
    getGraphe: jest.fn().mockResolvedValue(graphe),
    remplacerAffectationsPhase1: jest.fn(),
    affecterEquipe: jest.fn(),
  };
  const getCandidates = { execute: jest.fn().mockResolvedValue(candidates) };
  return {
    useCase: new ProposerAffectationsUseCase(repo as any, getCandidates as any),
    repo,
    getCandidates,
  };
}

describe('ProposerAffectationsUseCase', () => {
  it('ne persiste rien (suggestion modifiable)', async () => {
    const { useCase, repo } = setup();
    await useCase.execute(2, {});
    expect(repo.remplacerAffectationsPhase1).not.toHaveBeenCalled();
    expect(repo.affecterEquipe).not.toHaveBeenCalled();
  });

  it('graine par défaut = editionId ; même graine → même proposition', async () => {
    const { useCase } = setup();
    const a = await useCase.execute(2, {});
    const b = await useCase.execute(2, { graine: 2 });
    expect(a.graine).toBe(2);
    expect(b).toEqual(a);
  });

  it('les équipes non retenues (Rennes non inscrite et non placée) ne sont pas proposées', async () => {
    const { useCase } = setup();
    const res = await useCase.execute(2, {});
    expect(res.affectations).toHaveLength(11);
    expect(res.affectations.some((a) => a.equipeRefId === 4)).toBe(false);
  });

  it('critère 3 : Rennes placée + têtes de série → 3/2 franciliens et finalistes séparés', async () => {
    const graphe = makeGraphe2027(new Map([[104, 4]]));
    const { useCase } = setup(graphe, candidates2027(new Map([[104, 4]])));
    const res = await useCase.execute(2, {
      tetesDeSerie: FINALISTES_PRECEDENTS_2027,
    });

    expect(res.affectations).toHaveLength(12);
    expect(res.affectations).toContainEqual({
      placeId: 104,
      groupeId: GROUPE_A_2027,
      equipeRefId: 4,
      equipeLibelle: null,
      nom: 'Rennes',
    });
    expect(Object.values(res.repartitionRegionale[IDF]).sort()).toEqual([2, 3]);
    expect(res.tetesDeSerie).toEqual([
      { equipeRefId: 1, groupeId: GROUPE_A_2027 },
      { equipeRefId: 7, groupeId: GROUPE_B_2027 },
    ]);
    expect(res.avertissements).toEqual([]);
  });

  it('conserverAffectationsExistantes=false : les places enregistrées peuvent bouger', async () => {
    const placees = new Map([[101, 12]]); // Meyrin figée en A1 si conservée
    const graphe = makeGraphe2027(placees);
    const resultats = new Set<number | null>();
    for (let graine = 1; graine <= 15; graine++) {
      const { useCase } = setup(graphe, candidates2027(placees));
      const res = await useCase.execute(2, {
        graine,
        conserverAffectationsExistantes: false,
      });
      resultats.add(
        res.affectations.find((a) => a.placeId === 101)?.equipeRefId ?? null,
      );
    }
    expect(resultats.size).toBeGreaterThan(1);

    const { useCase } = setup(graphe, candidates2027(placees));
    for (let graine = 1; graine <= 5; graine++) {
      const res = await useCase.execute(2, { graine });
      expect(res.affectations.find((a) => a.placeId === 101)!.equipeRefId).toBe(
        12,
      );
    }
  });

  it('une équipe libre enregistrée est conservée avec son libellé', async () => {
    const graphe = makeGraphe2027(new Map([[206, 'Invités suisses']]));
    const { useCase } = setup(graphe);
    const res = await useCase.execute(2, {});
    expect(res.affectations).toContainEqual({
      placeId: 206,
      groupeId: GROUPE_B_2027,
      equipeRefId: null,
      equipeLibelle: 'Invités suisses',
      nom: 'Invités suisses',
    });
  });

  it('plus de retenues que de places : nonPlacees et avertissement', async () => {
    const candidates = [
      ...candidates2027(),
      ...[13, 14].map((id) => ({
        ...candidates2027()[0],
        equipeRefId: id,
        nom: `Extra ${id}`,
        groupeRegional: null,
      })),
    ];
    const { useCase } = setup(makeGraphe2027(), candidates);
    const res = await useCase.execute(2, {});
    expect(res.affectations).toHaveLength(12);
    expect(res.nonPlacees).toHaveLength(1);
    expect(res.avertissements[0]).toMatch(/13 équipes pour 12 places/);
  });

  it('un rang en double dans tetesDeSerie garde le premier', async () => {
    const { useCase } = setup();
    const res = await useCase.execute(2, { tetesDeSerie: [1, 1, 7] });
    expect(res.tetesDeSerie.map((t) => t.equipeRefId)).toEqual([1, 7]);
  });
});
