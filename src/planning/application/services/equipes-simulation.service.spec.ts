import { EquipesSimulationService } from './equipes-simulation.service';
import {
  EQUIPES_REF_2027,
  affectationsCritere1,
  makeGraphe2027,
  placeId2027,
  GROUPE_A_2027,
  GROUPE_B_2027,
} from './__fixtures__/planning.fixtures';

type Inscription = { equipeRefId: number | null; statut: string };
type TaEquipe = { id: number; equipe: string; equipeRefId: number | null };
type Ref = { id: number; nom: string };

function makePrisma(
  overrides: {
    inscriptions?: Inscription[];
    taEquipes?: TaEquipe[];
    referentiel?: Ref[];
  } = {},
) {
  const filtrer = <T extends { equipeRefId?: number | null; id?: number }>(
    rows: T[],
    champ: 'equipeRefId' | 'id',
    where: any,
  ) => {
    // `{ equipeRefId: null }` : lignes ta_equipes non liées (B9, équipes libres).
    if (where && where[champ] === null) return rows.filter((r) => r[champ] == null);
    const ids: number[] | undefined = where?.[champ]?.in;
    return ids ? rows.filter((r) => ids.includes(r[champ] as number)) : rows;
  };
  return {
    inscInscription: {
      findMany: jest.fn().mockResolvedValue(overrides.inscriptions ?? []),
    },
    taEquipe: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: any) =>
          Promise.resolve(
            filtrer(overrides.taEquipes ?? [], 'equipeRefId', where),
          ),
        ),
    },
    inscEquipeReferentiel: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: any) =>
          Promise.resolve(filtrer(overrides.referentiel ?? [], 'id', where)),
        ),
    },
  };
}

const referentiel2027: Ref[] = EQUIPES_REF_2027.map((e) => ({
  id: e.id,
  nom: e.nom,
}));
const inscriptions2027: Inscription[] = EQUIPES_REF_2027.filter(
  (e) => e.statut != null,
).map((e) => ({ equipeRefId: e.id, statut: e.statut! }));

describe('EquipesSimulationService', () => {
  describe('sans graphe (moteur legacy)', () => {
    it('résout une équipe réelle liée à ta_equipes en real:<id>, et complète en fictives', async () => {
      const prisma = makePrisma({
        inscriptions: [{ equipeRefId: 10, statut: 'VALIDEE' }],
        taEquipes: [{ id: 5, equipe: 'Les Aigles', equipeRefId: 10 }],
        referentiel: [{ id: 10, nom: 'Aigles (réf.)' }],
      });
      const service = new EquipesSimulationService(prisma as any);

      const {
        equipes,
        nbReel,
        nbFictif,
        nbNonSynchronisees,
        affectationParPlace,
      } = await service.resoudre(1, 4);

      expect(nbReel).toBe(1);
      expect(nbFictif).toBe(3);
      expect(nbNonSynchronisees).toBe(0);
      expect(affectationParPlace.size).toBe(0);
      const reelle = equipes.find((e) => !e.fictive)!;
      expect(reelle.ref).toBe('real:5');
      expect(reelle.nom).toBe('Les Aigles'); // nom ta_equipes prioritaire
      expect(reelle.equipeId).toBe(5);
      expect(reelle.equipeRefId).toBe(10);
    });

    it('complète avec des fictives numérotées quand aucune équipe n’est retenue', async () => {
      const service = new EquipesSimulationService(makePrisma() as any);
      const { equipes, nbReel, nbFictif } = await service.resoudre(1, 3);
      expect(nbReel).toBe(0);
      expect(nbFictif).toBe(3);
      expect(equipes.map((e) => e.ref)).toEqual([
        'fictive:1',
        'fictive:2',
        'fictive:3',
      ]);
      expect(equipes.map((e) => e.nom)).toEqual([
        'Équipe 1',
        'Équipe 2',
        'Équipe 3',
      ]);
    });

    it('inscription retenue sans ta_equipes : ref:<equipeRefId>, nom du référentiel, comptée non synchronisée', async () => {
      const prisma = makePrisma({
        inscriptions: [{ equipeRefId: 11, statut: 'CANDIDATE' }],
        referentiel: [{ id: 11, nom: 'Tours' }],
      });
      const service = new EquipesSimulationService(prisma as any);
      const { equipes, nbReel, nbFictif, nbNonSynchronisees } =
        await service.resoudre(1, 2);
      expect(equipes[0]).toMatchObject({
        ref: 'ref:11',
        nom: 'Tours',
        fictive: false,
        equipeId: null,
        equipeRefId: 11,
      });
      expect(nbReel).toBe(1);
      expect(nbFictif).toBe(1);
      expect(nbNonSynchronisees).toBe(1);
    });

    it('exclut LISTE_ATTENTE et REFUSEE, retient tous les autres statuts', async () => {
      const statuts = [
        'CANDIDATE',
        'RESERVEE',
        'LISTE_ATTENTE',
        'PAIEMENT_ATTENDU',
        'VALIDEE',
        'DOSSIER_EN_COURS',
        'DOSSIER_COMPLET',
        'REFUSEE',
      ];
      const prisma = makePrisma({
        inscriptions: statuts.map((statut, i) => ({
          equipeRefId: i + 1,
          statut,
        })),
        referentiel: statuts.map((s, i) => ({ id: i + 1, nom: s })),
      });
      const service = new EquipesSimulationService(prisma as any);
      const { equipes } = await service.resoudre(1, 0);
      expect(equipes.map((e) => e.nom).sort()).toEqual(
        statuts.filter((s) => s !== 'LISTE_ATTENTE' && s !== 'REFUSEE').sort(),
      );
    });

    it('ne génère pas de fictives en négatif quand les retenues dépassent la cible', async () => {
      const prisma = makePrisma({
        inscriptions: [1, 2, 3].map((id) => ({
          equipeRefId: id,
          statut: 'VALIDEE',
        })),
        referentiel: [1, 2, 3].map((id) => ({ id, nom: `E${id}` })),
      });
      const service = new EquipesSimulationService(prisma as any);
      const { equipes, nbFictif } = await service.resoudre(1, 2);
      expect(nbFictif).toBe(0);
      expect(equipes).toHaveLength(3);
    });

    it('interroge les inscriptions de l’édition liées au référentiel, par ordre d’inscription', async () => {
      const prisma = makePrisma();
      const service = new EquipesSimulationService(prisma as any);
      await service.resoudre(42, 4);
      expect(prisma.inscInscription.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { editionId: 42, equipeRefId: { not: null } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      );
      // Aucun id utile : pas de requête ta_equipes / référentiel.
      expect(prisma.taEquipe.findMany).not.toHaveBeenCalled();
    });

    it('plusieurs ta_equipes pour un même référentiel : la plus récente (id max) gagne', async () => {
      const prisma = makePrisma({
        inscriptions: [{ equipeRefId: 10, statut: 'VALIDEE' }],
        taEquipes: [
          { id: 3, equipe: 'Aigles 2026', equipeRefId: 10 },
          { id: 9, equipe: 'Aigles 2027', equipeRefId: 10 },
        ],
        referentiel: [{ id: 10, nom: 'Aigles' }],
      });
      const service = new EquipesSimulationService(prisma as any);
      const { equipes } = await service.resoudre(1, 1);
      expect(equipes[0].ref).toBe('real:9');
    });
  });

  describe('avec graphe (tirage des poules)', () => {
    it('critère 1 : les 12 équipes placées occupent leur place, aucune fictive', async () => {
      const prisma = makePrisma({
        inscriptions: inscriptions2027,
        referentiel: referentiel2027,
      });
      const service = new EquipesSimulationService(prisma as any);
      const graphe = makeGraphe2027(affectationsCritere1());

      const res = await service.resoudre(2, 16, graphe);

      expect(res.nbFictif).toBe(0);
      expect(res.nbReel).toBe(12);
      expect(res.equipes).toHaveLength(12);
      expect(res.affectationParPlace.size).toBe(12);
      expect(res.affectationParPlace.get(placeId2027(GROUPE_A_2027, 4))).toBe(
        'ref:4',
      ); // Rennes
      expect(res.affectationParPlace.get(placeId2027(GROUPE_B_2027, 6))).toBe(
        'ref:12',
      ); // Meyrin
      expect(res.nbNonSynchronisees).toBe(12); // aucune fiche ta_equipes 2027
    });

    it('critère 2 : Rennes, non inscrite, placée à la main, est retenue', async () => {
      const prisma = makePrisma({
        inscriptions: [],
        referentiel: referentiel2027,
      });
      const service = new EquipesSimulationService(prisma as any);
      const graphe = makeGraphe2027(new Map([[101, 4]]));
      const res = await service.resoudre(2, 0, graphe);
      const rennes = res.equipes.find((e) => e.ref === 'ref:4')!;
      expect(rennes).toMatchObject({
        nom: 'Rennes',
        fictive: false,
        equipeRefId: 4,
      });
      expect(res.affectationParPlace.get(101)).toBe('ref:4');
    });

    it('une équipe placée en liste d’attente reste retenue (placée à la main)', async () => {
      const prisma = makePrisma({
        inscriptions: [{ equipeRefId: 5, statut: 'LISTE_ATTENTE' }],
        referentiel: referentiel2027,
      });
      const service = new EquipesSimulationService(prisma as any);
      const res = await service.resoudre(
        2,
        0,
        makeGraphe2027(new Map([[103, 5]])),
      );
      expect(res.affectationParPlace.get(103)).toBe('ref:5');
    });

    it('équipe libre : ref libre:<placeId>, nom = libellé, non synchronisée', async () => {
      const service = new EquipesSimulationService(makePrisma() as any);
      const res = await service.resoudre(
        2,
        0,
        makeGraphe2027(new Map([[202, 'Invités suisses']])),
      );
      expect(res.affectationParPlace.get(202)).toBe('libre:202');
      const libre = res.equipes.find((e) => e.ref === 'libre:202')!;
      expect(libre).toMatchObject({
        nom: 'Invités suisses',
        fictive: false,
        equipeId: null,
      });
      expect(res.nbNonSynchronisees).toBe(1);
    });

    it('B9 : équipe libre dont le nom existe dans ta_equipes non liée → real:<id>, synchronisée', async () => {
      const prisma = makePrisma({
        taEquipes: [
          { id: 30, equipe: 'Invités  SUISSES', equipeRefId: null },
          { id: 31, equipe: 'Invités suisses', equipeRefId: 77 },
        ],
      });
      const service = new EquipesSimulationService(prisma as any);
      const res = await service.resoudre(
        2,
        0,
        makeGraphe2027(new Map([[202, 'Invités suisses']])),
      );
      expect(prisma.taEquipe.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { equipeRefId: null } }),
      );
      expect(res.affectationParPlace.get(202)).toBe('real:30');
      expect(res.equipes.find((e) => e.ref === 'real:30')).toMatchObject({
        nom: 'Invités  SUISSES',
        equipeId: 30,
        fictive: false,
      });
      expect(res.nbNonSynchronisees).toBe(0);
    });

    it('B9 : sans place libre, aucune lecture des ta_equipes non liées', async () => {
      const prisma = makePrisma({ referentiel: referentiel2027 });
      const service = new EquipesSimulationService(prisma as any);
      await service.resoudre(2, 0, makeGraphe2027(new Map([[103, 5]])));
      expect(prisma.taEquipe.findMany).not.toHaveBeenCalledWith(
        expect.objectContaining({ where: { equipeRefId: null } }),
      );
    });

    it('places vides : retenues non placées (ordre d’inscription) puis fictives', async () => {
      const prisma = makePrisma({
        inscriptions: [
          { equipeRefId: 9, statut: 'VALIDEE' },
          { equipeRefId: 1, statut: 'VALIDEE' }, // placée à la main : pas en doublon
          { equipeRefId: 10, statut: 'CANDIDATE' },
          { equipeRefId: 11, statut: 'LISTE_ATTENTE' }, // exclue
        ],
        referentiel: referentiel2027,
      });
      const service = new EquipesSimulationService(prisma as any);
      const res = await service.resoudre(
        2,
        99,
        makeGraphe2027(new Map([[103, 1]])),
      );

      expect(res.affectationParPlace.get(103)).toBe('ref:1');
      expect(res.affectationParPlace.get(101)).toBe('ref:9');
      expect(res.affectationParPlace.get(102)).toBe('ref:10');
      expect(res.affectationParPlace.get(104)).toBe('fictive:1');
      // 12 places : 3 réelles + 9 fictives (nbEquipesCible ignoré avec un graphe).
      expect(res.nbReel).toBe(3);
      expect(res.nbFictif).toBe(9);
      expect(res.equipes).toHaveLength(12);
      expect(res.equipes.filter((e) => e.ref === 'ref:1')).toHaveLength(1);
      expect(res.equipes.some((e) => e.ref === 'ref:11')).toBe(false);
    });

    it('équipe liée à ta_equipes : ref real:<id> sur sa place', async () => {
      const prisma = makePrisma({
        taEquipes: [{ id: 77, equipe: 'Meudon 2027', equipeRefId: 1 }],
        referentiel: referentiel2027,
      });
      const service = new EquipesSimulationService(prisma as any);
      const res = await service.resoudre(
        2,
        0,
        makeGraphe2027(new Map([[101, 1]])),
      );
      expect(res.affectationParPlace.get(101)).toBe('real:77');
      expect(res.equipes.find((e) => e.ref === 'real:77')!.equipeId).toBe(77);
    });

    it('retenues en surnombre : elles ne jouent pas, aucune place en double', async () => {
      const ids = Array.from({ length: 14 }, (_, i) => i + 1);
      const prisma = makePrisma({
        inscriptions: ids.map((id) => ({ equipeRefId: id, statut: 'VALIDEE' })),
        referentiel: ids.map((id) => ({ id, nom: `E${id}` })),
      });
      const service = new EquipesSimulationService(prisma as any);
      const res = await service.resoudre(2, 0, makeGraphe2027());
      expect(res.equipes).toHaveLength(12);
      expect(res.nbFictif).toBe(0);
      expect(new Set(res.affectationParPlace.values()).size).toBe(12);
    });

    it('les places LIEE (phase 2) ne reçoivent jamais d’équipe', async () => {
      const service = new EquipesSimulationService(makePrisma() as any);
      const res = await service.resoudre(2, 0, makeGraphe2027());
      expect(res.affectationParPlace.has(301)).toBe(false);
      expect(res.affectationParPlace.size).toBe(12);
    });

    it('une ref placée absente du référentiel est ignorée (place complétée)', async () => {
      const service = new EquipesSimulationService(makePrisma() as any);
      const res = await service.resoudre(
        2,
        0,
        makeGraphe2027(new Map([[101, 999]])),
      );
      expect(res.affectationParPlace.get(101)).toBe('fictive:1');
    });
  });
});
