import { PrismaTournoiPublicReader } from './prisma-tournoi-public.reader';
import { construireStructure } from '../../domain/structure/structure-tournoi';
import { buildTeamLogoUrl } from '@/infrastructure/persistence/mysql/mysql-utils';

const tableAbsente = () =>
  Object.assign(
    new Error('The table `planning_match_groupes` does not exist'),
    {
      code: 'P2021',
    },
  );

function makePrisma() {
  return {
    $queryRaw: jest.fn().mockResolvedValue([]),
    inscEditionJour: { findMany: jest.fn().mockResolvedValue([]) },
    activiteCatalogue: { findMany: jest.fn().mockResolvedValue([]) },
    creneauActivite: { findMany: jest.fn().mockResolvedValue([]) },
    formatPhase: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn(),
    },
    formatLien: { findMany: jest.fn().mockResolvedValue([]) },
    planningMatchGroupe: { findMany: jest.fn().mockResolvedValue([]) },
    matchLive: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

describe('PrismaTournoiPublicReader — formule sportive (ADR-008)', () => {
  describe('lireStructure', () => {
    const phases = [
      {
        id: 1,
        nom: 'Poules',
        ordre: 1,
        jours: [{ editionJourId: 11 }],
        groupes: [
          {
            id: 10,
            phaseId: 1,
            nom: 'Poule A',
            ordre: 1,
            formule: 'CHAMPIONNAT',
            _count: { places: 3 },
          },
          {
            id: 11,
            phaseId: 1,
            nom: 'Poule B',
            ordre: 2,
            formule: 'CHAMPIONNAT',
            _count: { places: 3 },
          },
        ],
      },
      {
        id: 2,
        nom: 'Finales',
        ordre: 2,
        jours: [{ editionJourId: 12 }],
        groupes: [
          {
            id: 20,
            phaseId: 2,
            nom: 'Finale',
            ordre: 1,
            formule: 'CHAMPIONNAT',
            _count: { places: 2 },
          },
        ],
      },
    ];
    const liens = [
      { groupeSourceId: 10, rangSource: 1, etat: 'LIE', groupeCibleId: 20 },
      { groupeSourceId: 11, rangSource: 1, etat: 'LIE', groupeCibleId: 20 },
      {
        groupeSourceId: 10,
        rangSource: 2,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
      {
        groupeSourceId: 10,
        rangSource: 3,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
      {
        groupeSourceId: 11,
        rangSource: 2,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
      {
        groupeSourceId: 11,
        rangSource: 3,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
    ];

    it('lit nbPlaces, formule, liens et le premier code de poule par groupe', async () => {
      const prisma = makePrisma();
      prisma.formatPhase.findMany.mockResolvedValue(phases);
      prisma.formatLien.findMany.mockResolvedValue(liens);
      prisma.planningMatchGroupe.findMany.mockResolvedValue([
        { groupeId: 10, codePoule: 'A' },
        { groupeId: 10, codePoule: 'Z' },
        { groupeId: 11, codePoule: 'B' },
      ]);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireStructure(27);

      expect(prisma.formatLien.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { groupeSource: { phase: { editionId: 27 } } },
        }),
      );
      expect(prisma.planningMatchGroupe.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { editionId: 27, codePoule: { not: null } },
        }),
      );
      expect(res.graphe?.groupes).toEqual([
        {
          id: 10,
          phaseId: 1,
          nom: 'Poule A',
          ordre: 1,
          nbPlaces: 3,
          formule: 'CHAMPIONNAT',
        },
        {
          id: 11,
          phaseId: 1,
          nom: 'Poule B',
          ordre: 2,
          nbPlaces: 3,
          formule: 'CHAMPIONNAT',
        },
        {
          id: 20,
          phaseId: 2,
          nom: 'Finale',
          ordre: 1,
          nbPlaces: 2,
          formule: 'CHAMPIONNAT',
        },
      ]);
      expect(res.graphe?.liens).toBe(liens);
      expect([...res.codesParGroupe]).toEqual([
        [10, 'A'],
        [11, 'B'],
      ]);
      expect(res.legacy).toBeNull();

      // Bout en bout domaine : la structure expose nature, formule et places.
      const structure = construireStructure({
        ...res,
        edition: {
          id: 27,
          etape: 'TOURNOI_DEMARRE',
          affichagePlanningPublic: true,
          dureeMatchPouleMin: 20,
          dureeMatchFinalMin: 25,
        },
      });
      const groupes = structure.phases.flatMap((p) => p.groupes);
      expect(groupes.find((g) => g.id === 10)).toMatchObject({
        code: 'A',
        nature: 'POULE',
        formule: 'CHAMPIONNAT',
        nbPlaces: 3,
        placeMin: 1,
        placeMax: 6,
      });
      expect(groupes.find((g) => g.id === 20)).toMatchObject({
        code: null,
        nature: 'FINALE',
        formule: 'MATCH_UNIQUE',
        nbPlaces: 2,
        placeMin: 1,
        placeMax: 2,
      });
    });

    it('table planning_match_groupes absente : aucun code, structure lue quand même', async () => {
      const prisma = makePrisma();
      prisma.formatPhase.findMany.mockResolvedValue(phases);
      prisma.formatLien.findMany.mockResolvedValue(liens);
      prisma.planningMatchGroupe.findMany.mockRejectedValue(tableAbsente());
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireStructure(27);

      expect(res.codesParGroupe.size).toBe(0);
      expect(res.matchsParGroupe?.size).toBe(0);
      expect(res.graphe?.groupes).toHaveLength(3);
    });

    it('compte les matchs rattachés par groupe, toutes lignes de l’édition (ux-infos-coherence-avec-formule, D1)', async () => {
      const prisma = makePrisma();
      prisma.formatPhase.findMany.mockResolvedValue(phases);
      prisma.formatLien.findMany.mockResolvedValue(liens);
      prisma.planningMatchGroupe.findMany.mockImplementation(
        (args: { where: { codePoule?: unknown } }) =>
          Promise.resolve(
            args.where.codePoule
              ? []
              : [
                  ...[1, 2, 3].map(() => ({ groupeId: 10 })),
                  ...[1, 2, 3].map(() => ({ groupeId: 11 })),
                  { groupeId: 20 },
                ],
          ),
      );
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireStructure(27);

      expect(prisma.planningMatchGroupe.findMany).toHaveBeenCalledWith({
        where: { editionId: 27 },
        select: { groupeId: true },
      });
      expect([...(res.matchsParGroupe ?? new Map())]).toEqual([
        [10, 3],
        [11, 3],
        [20, 1],
      ]);

      // Bout en bout : poule de 3 (2 matchs), finale pour le 1er → 2 à 3 matchs.
      const structure = construireStructure({
        ...res,
        edition: {
          id: 27,
          etape: 'TOURNOI_DEMARRE',
          affichagePlanningPublic: true,
          dureeMatchPouleMin: 20,
          dureeMatchFinalMin: 25,
        },
      });
      expect(structure.matchsParEquipe).toEqual({ min: 2, max: 3 });
    });

    it('ni graphe ni créneau (archive 2026) : repli legacy, dates SQL invalides ou nulles ignorées (CA9)', async () => {
      const prisma = makePrisma();
      prisma.$queryRaw
        // TA_MATCHS
        .mockResolvedValueOnce([
          { NUM_MATCH: BigInt(1), DATEHEURE_SQL: '2026-05-23 09:00:00' },
          { NUM_MATCH: 2, DATEHEURE_SQL: 'pas une date' },
          { NUM_MATCH: 3, DATEHEURE_SQL: null },
        ])
        // colonnes legacy de ta_classement
        .mockResolvedValueOnce([
          {
            ID: BigInt(5),
            EQUIPE: ' Rennes ',
            REPAS_SAMEDI: '2026-05-23 12:30:00',
            REPAS_DIMANCHE: null,
            REPAS_LUNDI: 'invalide',
            CHALLENGE_SAMEDI: '2026-05-23 15:00:00',
          },
        ]);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireStructure(26);

      expect(res.graphe).toBeNull();
      expect(res.matchs.map((m) => m.numMatch)).toEqual([1]);
      expect(res.legacy?.matchs).toBe(res.matchs);
      expect(res.legacy?.equipes).toHaveLength(1);
      const rennes = res.legacy!.equipes[0];
      expect(rennes.id).toBe(5);
      expect(rennes.nom).toBe('Rennes');
      expect(rennes.repas.map((d) => d != null)).toEqual([true, false, false]);
      expect(rennes.challenge).toBeInstanceOf(Date);
    });

    it('des créneaux affectés sans graphe : pas de repli legacy', async () => {
      const prisma = makePrisma();
      prisma.creneauActivite.findMany.mockResolvedValue([
        { activiteId: 1, date: new Date('2027-05-15T00:00:00Z') },
      ]);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireStructure(27);

      expect(res.graphe).toBeNull();
      expect(res.legacy).toBeNull();
      // Seule la lecture TA_MATCHS passe par du SQL brut.
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    });
  });

  describe('lireCreneaux', () => {
    function prismaCreneaux() {
      const prisma = makePrisma() as ReturnType<typeof makePrisma> & {
        planningMatchSlot: { findMany: jest.Mock };
        inscEdition: { findUnique: jest.Mock };
      };
      prisma.planningMatchSlot = { findMany: jest.fn().mockResolvedValue([]) };
      prisma.inscEdition = {
        findUnique: jest
          .fn()
          .mockResolvedValue({
            dureeMatchFinalMin: 33,
            dureeMatchPouleMin: 27,
          }),
      };
      return prisma;
    }

    it('lit les matchs à équipe non déterminée avec la durée majorante (R2 repas)', async () => {
      const prisma = prismaCreneaux();
      prisma.$queryRaw
        .mockResolvedValueOnce([]) // ta_equipes
        .mockResolvedValueOnce([
          { NUM_MATCH: 37, DATEHEURE_SQL: '2027-05-30 11:02:00' },
          { NUM_MATCH: 38, DATEHEURE_SQL: null },
        ]);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireCreneaux(2);

      const sql = (
        prisma.$queryRaw.mock.calls[1][0] as TemplateStringsArray
      ).join('?');
      expect(sql).toContain('EQUIPE_ID1 IS NULL OR EQUIPE_ID2 IS NULL');
      expect(res.matchsEnAttente).toHaveLength(1);
      const [m] = res.matchsEnAttente!;
      expect((m.fin.getTime() - m.debut.getTime()) / 60_000).toBe(33);
    });

    it("résout un libellé d'attente par le premier slot résolu, nom du slot sinon nom de l'équipe", async () => {
      const prisma = prismaCreneaux();
      prisma.creneauActivite.findMany.mockResolvedValue([
        {
          id: 1,
          activiteId: 7,
          date: new Date('2027-05-16T00:00:00Z'),
          heureDebut: new Date(),
          dureeMin: 40,
          equipeId: null,
          equipeLabel: '1er Poule A',
        },
      ]);
      prisma.activiteCatalogue.findMany.mockResolvedValue([
        { id: 7, label: 'Repas' },
      ]);
      prisma.$queryRaw.mockResolvedValueOnce([
        { ID: BigInt(3), EQUIPE: ' Brest ' },
      ]);
      prisma.planningMatchSlot.findMany.mockResolvedValue([
        {
          libellePlaceholder: '1er Poule A',
          equipeIdResolu: 3,
          equipeNomResolu: '  ',
        },
        {
          libellePlaceholder: '1er Poule A',
          equipeIdResolu: 9,
          equipeNomResolu: 'Autre',
        },
        {
          libellePlaceholder: '2e Poule A',
          equipeIdResolu: 4,
          equipeNomResolu: null,
        },
      ]);
      prisma.formatPhase.count.mockResolvedValue(2);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireCreneaux(27);

      expect(res.legacy).toBeNull();
      expect([...res.activites]).toEqual([[7, 'Repas']]);
      expect(res.nomParEquipeId.get(3)).toBe('Brest');
      expect([...res.resolutionParLibelle.values()]).toEqual([
        { equipeId: 3, nom: 'Brest' },
        { equipeId: 4, nom: '2e Poule A' },
      ]);
    });

    it('ni créneau ni phase : repli legacy', async () => {
      const prisma = prismaCreneaux();
      prisma.formatPhase.count.mockResolvedValue(0);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireCreneaux(26);

      expect(res.legacy).toEqual({ matchs: [], equipes: [] });
    });
  });

  describe('lireClassementsGroupes', () => {
    it('joint TA_MATCHS, applique la règle du score retenu et indexe les équipes', async () => {
      const prisma = makePrisma();
      prisma.$queryRaw
        .mockResolvedValueOnce([
          // terminé sans live → compte
          {
            NUM_MATCH: BigInt(1),
            GROUPE_ID: BigInt(10),
            EQUIPE1: ' Lions ',
            EQUIPE2: 'Tigres',
            EQUIPE_ID1: 1,
            EQUIPE_ID2: BigInt(2),
            SCORE1: 3,
            SCORE2: 1,
            ETAT: 'X',
          },
          // terminé mais live non validé → ne compte pas
          {
            NUM_MATCH: 2,
            GROUPE_ID: 10,
            EQUIPE1: 'Lions',
            EQUIPE2: 'Ours',
            EQUIPE_ID1: 1,
            EQUIPE_ID2: 3,
            SCORE1: 2,
            SCORE2: 2,
            ETAT: 'x',
          },
          // live validé → score du cache
          {
            NUM_MATCH: 3,
            GROUPE_ID: 10,
            EQUIPE1: 'Tigres',
            EQUIPE2: 'Ours',
            EQUIPE_ID1: 2,
            EQUIPE_ID2: 3,
            SCORE1: null,
            SCORE2: null,
            ETAT: '',
          },
          // placeholder non résolu
          {
            NUM_MATCH: 4,
            GROUPE_ID: 20,
            EQUIPE1: null,
            EQUIPE2: '1er Poule A',
            EQUIPE_ID1: null,
            EQUIPE_ID2: null,
            SCORE1: null,
            SCORE2: null,
            ETAT: null,
          },
        ])
        .mockResolvedValueOnce([
          { ID: BigInt(1), EQUIPE: ' Lions ' },
          { ID: 2, EQUIPE: null },
        ]);
      prisma.matchLive.findMany.mockResolvedValue([
        { numMatch: 2, etat: 'TERMINE', score1Cache: 2, score2Cache: 2 },
        { numMatch: 3, etat: 'VALIDE', score1Cache: 5, score2Cache: 0 },
      ]);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireClassementsGroupes(27);

      const sql = (
        prisma.$queryRaw.mock.calls[0][0] as TemplateStringsArray
      ).join('?');
      expect(sql).toMatch(/FROM planning_match_groupes g/);
      expect(sql).toMatch(/JOIN TA_MATCHS m/);
      expect(sql).toMatch(/SURFACAGE/);
      expect(prisma.$queryRaw.mock.calls[0][1]).toBe(27);

      expect(res.matchs).toEqual([
        {
          numMatch: 1,
          groupeId: 10,
          equipeId1: 1,
          equipeId2: 2,
          libelle1: 'Lions',
          libelle2: 'Tigres',
          score: { scoreA: 3, scoreB: 1 },
        },
        {
          numMatch: 2,
          groupeId: 10,
          equipeId1: 1,
          equipeId2: 3,
          libelle1: 'Lions',
          libelle2: 'Ours',
          score: null,
        },
        {
          numMatch: 3,
          groupeId: 10,
          equipeId1: 2,
          equipeId2: 3,
          libelle1: 'Tigres',
          libelle2: 'Ours',
          score: { scoreA: 5, scoreB: 0 },
        },
        {
          numMatch: 4,
          groupeId: 20,
          equipeId1: null,
          equipeId2: null,
          libelle1: '',
          libelle2: '1er Poule A',
          score: null,
        },
      ]);
      expect([...res.nomParEquipeId]).toEqual([
        [1, 'Lions'],
        [2, ''],
      ]);
      expect(res.logoParNom('Lions')).toEqual(buildTeamLogoUrl('Lions'));
    });

    it('table absente : aucun match (repli)', async () => {
      const prisma = makePrisma();
      prisma.$queryRaw
        .mockRejectedValueOnce(tableAbsente())
        .mockResolvedValueOnce([]);
      const reader = new PrismaTournoiPublicReader(prisma as any);

      const res = await reader.lireClassementsGroupes(27);

      expect(res.matchs).toEqual([]);
    });
  });
});
