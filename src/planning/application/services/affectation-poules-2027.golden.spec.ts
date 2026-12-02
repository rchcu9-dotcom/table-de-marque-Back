/**
 * Test « golden » du tirage des poules (spec planning-affectation-equipes-aux-poules,
 * critère 1 ; sert aussi à la feature 2) : la chaîne réelle EquipesSimulationService
 * → GenerationMatchsGrapheService, sur la formule 2027 et les affectations du
 * critère 1, montre les 12 noms attendus dans leurs poules et aucune équipe fictive.
 */
import { EquipesSimulationService } from './equipes-simulation.service';
import { GenerationMatchsGrapheService } from './generation-matchs-graphe.service';
import { NumeroMatchAllocator } from './numero-match-allocator';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import {
  EQUIPES_REF_2027,
  POULE_A_2027,
  POULE_B_2027,
  affectationsCritere1,
  makeGraphe2027,
} from './__fixtures__/planning.fixtures';

function prisma2027() {
  const ref = EQUIPES_REF_2027;
  return {
    inscInscription: {
      // Rennes (statut null) n'est pas inscrite.
      findMany: jest
        .fn()
        .mockResolvedValue(
          ref
            .filter((e) => e.statut)
            .map((e) => ({ equipeRefId: e.id, statut: e.statut })),
        ),
    },
    taEquipe: { findMany: jest.fn().mockResolvedValue([]) }, // aucune fiche saison 2027
    inscEquipeReferentiel: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: any) =>
          Promise.resolve(
            ref
              .filter((e) => where.id.in.includes(e.id))
              .map((e) => ({ id: e.id, nom: e.nom })),
          ),
        ),
    },
  };
}

const jour = new InscEditionJour(
  1,
  2,
  1,
  new Date('2027-05-22T00:00:00.000Z'),
  new Date('2027-05-22T08:00:00.000Z'),
  new Date('2027-05-22T22:00:00.000Z'),
  '5V5',
);

async function simuler() {
  const graphe = makeGraphe2027(affectationsCritere1());
  const resolution = await new EquipesSimulationService(
    prisma2027() as any,
  ).resoudre(2, 16, graphe);
  const sortie = new GenerationMatchsGrapheService().genere({
    graphe,
    equipes: resolution.equipes,
    joursParPhase: new Map([
      [1, [jour]],
      [2, [jour]],
    ]),
    dureeMatchPouleMin: 20,
    dureeMatchFinalMin: 25,
    dureeSurfacageMin: 5,
    dureeInterMatchMin: 0,
    nbPatinoires: 1,
    allocator: new NumeroMatchAllocator(0, 100),
    affectationParPlace: resolution.affectationParPlace,
  });
  return { resolution, sortie };
}

describe('Golden — tirage 2027 (critère 1)', () => {
  it('aucune équipe fictive, 12 équipes réelles', async () => {
    const { resolution } = await simuler();
    expect(resolution.nbFictif).toBe(0);
    expect(resolution.equipes.map((e) => e.nom).sort()).toEqual(
      [...POULE_A_2027, ...POULE_B_2027].sort(),
    );
  });

  it('poule A et poule B contiennent exactement les équipes attendues, dans l’ordre des places', async () => {
    const { resolution, sortie } = await simuler();
    const nomParRef = new Map(resolution.equipes.map((e) => [e.ref, e.nom]));
    const poules = [...sortie.poules.entries()].map(([code, refs]) => [
      code,
      refs.map((r) => nomParRef.get(r)),
    ]);
    expect(poules).toEqual([
      ['A', POULE_A_2027],
      ['B', POULE_B_2027],
    ]);
  });

  it('round-robin complet : 15 matchs par poule de 6, uniquement entre équipes de la même poule', async () => {
    const { sortie } = await simuler();
    const matchsPoule = sortie.matches.filter(
      (m) => m.poule === 'A' || m.poule === 'B',
    );
    expect(matchsPoule.filter((m) => m.poule === 'A')).toHaveLength(15);
    expect(matchsPoule.filter((m) => m.poule === 'B')).toHaveLength(15);
    for (const m of matchsPoule) {
      const attendus = m.poule === 'A' ? POULE_A_2027 : POULE_B_2027;
      expect(attendus).toContain(m.equipe1Nom);
      expect(attendus).toContain(m.equipe2Nom);
    }
    expect(matchsPoule.some((m) => /^Équipe \d+$/.test(m.equipe1Nom))).toBe(
      false,
    );
  });

  it('les équipes sans fiche saison partent en refs ref:<id> (slot à la confirmation)', async () => {
    const { resolution, sortie } = await simuler();
    expect(resolution.nbNonSynchronisees).toBe(12);
    const refs = new Set(
      sortie.matches.flatMap((m) => [m.equipe1Ref, m.equipe2Ref]),
    );
    for (const r of refs) {
      if (!r.startsWith('placeholder:')) expect(r).toMatch(/^ref:\d+$/);
    }
  });

  it('sans affectationParPlace, le moteur garde l’ordre historique de la liste', async () => {
    const graphe = makeGraphe2027();
    const { equipes } = await new EquipesSimulationService(
      prisma2027() as any,
    ).resoudre(2, 12);
    const sortie = new GenerationMatchsGrapheService().genere({
      graphe,
      equipes,
      joursParPhase: new Map([[1, [jour]]]),
      dureeMatchPouleMin: 20,
      dureeMatchFinalMin: 25,
      dureeSurfacageMin: 5,
      dureeInterMatchMin: 0,
      nbPatinoires: 1,
      allocator: new NumeroMatchAllocator(0, 100),
    });
    expect(sortie.poules.get('A')).toEqual(
      equipes.slice(0, 6).map((e) => e.ref),
    );
    expect(sortie.poules.get('B')).toEqual(
      equipes.slice(6, 12).map((e) => e.ref),
    );
  });
});
