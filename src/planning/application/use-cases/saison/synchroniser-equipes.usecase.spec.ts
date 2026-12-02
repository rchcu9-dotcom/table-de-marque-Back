import { ConflictException } from '@nestjs/common';
import {
  SynchroniserEquipesUseCase,
  volumesDuPlan,
} from './synchroniser-equipes.usecase';
import { SaisonTaGuardService } from '../../services/saison-ta-guard.service';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import { EquipeSimulation } from '../../../domain/entities/equipe-simulation.entity';
import { BasculeConcurrenteError } from '../../../domain/repositories/saison-ta.repository';
import {
  makeBascule,
  makeBasculeRepo,
  makeCaches,
  makeSaisonRepo,
} from './__fixtures__/saison.fixtures';
import { makeSimulationResult } from '../../services/__fixtures__/planning.fixtures';

const AUTEUR = { utilisateurId: 1, auteurEmail: 'orga@example.test' };

/** 12 équipes 2027 du référentiel (ids 100..111), placées sur les places 1..12. */
function resolution12() {
  const equipes = Array.from(
    { length: 12 },
    (_, i) =>
      new EquipeSimulation(
        `ref:${100 + i}`,
        `Nom simu ${i}`,
        false,
        null,
        100 + i,
      ),
  );
  return {
    equipes,
    nbReel: 12,
    nbFictif: 0,
    nbNonSynchronisees: 12,
    affectationParPlace: new Map(equipes.map((e, i) => [i + 1, e.ref])),
  };
}

type JoueurDossierRow = {
  id: number;
  nom: string;
  prenom: string;
  numero: number;
  poste: string;
};

function make() {
  const prisma = {
    inscEdition: {
      findUnique: jest.fn().mockResolvedValue({ etape: 'CLOTUREE' }),
    },
    inscInscription: {
      findMany: jest
        .fn()
        .mockResolvedValue(
          [] as {
            equipeRefId: number;
            dossier: { joueurs: JoueurDossierRow[] } | null;
          }[],
        ),
    },
    inscEquipeReferentiel: {
      findMany: jest
        .fn()
        .mockImplementation(async ({ where }) =>
          (where.id.in as number[]).map((id) => ({ id, nom: `Club ${id}` })),
        ),
    },
  };
  const basculeRepo = makeBasculeRepo();
  const saisonRepo = makeSaisonRepo();
  const guard = new SaisonTaGuardService(
    { findByEdition: jest.fn().mockResolvedValue([]) } as any,
    saisonRepo as any,
    basculeRepo as any,
  );
  const equipesSimulation = {
    resoudre: jest.fn().mockResolvedValue(resolution12()),
  };
  const getFormatGraphe = {
    execute: jest.fn().mockResolvedValue({ phases: [{ id: 1 }] }),
  };
  const getParametres = {
    execute: jest.fn().mockResolvedValue({ nbPlacesMax: 12 }),
  };
  const resoudreSlots = { resoudre: jest.fn().mockResolvedValue(0) };
  const caches = makeCaches();
  const simulationCache = new PlanningSimulationCacheService();
  basculeRepo.trouver.mockResolvedValue(makeBascule({ statut: 'PURGEE' }));
  const useCase = new SynchroniserEquipesUseCase(
    prisma as any,
    basculeRepo as any,
    saisonRepo as any,
    guard,
    equipesSimulation as any,
    getFormatGraphe as any,
    getParametres as any,
    resoudreSlots as any,
    caches as any,
    simulationCache,
  );
  return {
    useCase,
    prisma,
    basculeRepo,
    saisonRepo,
    equipesSimulation,
    getFormatGraphe,
    resoudreSlots,
    caches,
    simulationCache,
  };
}

async function codeRefus(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ConflictException);
    return ((e as ConflictException).getResponse() as { code: string }).code;
  }
  throw new Error('409 attendu');
}

describe('SynchroniserEquipesUseCase (étape 3, B8–B9)', () => {
  it('critère 3 : après purge, crée les 12 équipes 2027 (noms du référentiel) et avance la bascule', async () => {
    const {
      useCase,
      saisonRepo,
      basculeRepo,
      caches,
      simulationCache,
      equipesSimulation,
    } = make();
    simulationCache.set(2, makeSimulationResult({ editionId: 2 }));
    basculeRepo.trouver
      .mockResolvedValueOnce(makeBascule({ statut: 'PURGEE' }))
      .mockResolvedValueOnce(makeBascule({ statut: 'EQUIPES_SYNCHRONISEES' }));

    const dto = await useCase.executerEtape(2, 7, AUTEUR);

    expect(equipesSimulation.resoudre).toHaveBeenCalledWith(2, 12, {
      phases: [{ id: 1 }],
    });
    const [plan, , journal] = saisonRepo.appliquerSynchro.mock.calls[0];
    expect(plan.creer).toHaveLength(12);
    expect(plan.creer[0]).toMatchObject({
      id: 1,
      equipe: 'Club 100',
      equipeRefId: 100,
      cle: 'ref:100',
    });
    expect(journal).toMatchObject({
      basculeId: 7,
      auteur: AUTEUR,
      volumes: { creees: 12, supprimees: 0 },
    });
    expect(basculeRepo.majChamps).toHaveBeenCalledWith(7, {
      nbSlotsResolus: 0,
    });
    expect(caches.invaliderTout).toHaveBeenCalled();
    expect(simulationCache.get(2)).toBeNull();
    expect(dto.statut).toBe('EQUIPES_SYNCHRONISEES');
  });

  it('résout les slots avec la table clé → ta_equipes.ID et les noms écrits', async () => {
    const { useCase, resoudreSlots } = make();
    resoudreSlots.resoudre.mockResolvedValue(3);
    await useCase.executerEtape(2, 7, AUTEUR);
    const [editionId, taIdParCle, nomParTaId] =
      resoudreSlots.resoudre.mock.calls[0];
    expect(editionId).toBe(2);
    expect(taIdParCle.get('ref:100')).toBe(1);
    expect(nomParTaId.get(1)).toBe('Club 100');
  });

  it('équipes libres (clé libre:<placeId>) et moteur legacy sans graphe', async () => {
    const { useCase, saisonRepo, equipesSimulation, getFormatGraphe } = make();
    getFormatGraphe.execute.mockResolvedValue({ phases: [] });
    equipesSimulation.resoudre.mockResolvedValue({
      equipes: [
        new EquipeSimulation('ref:100', 'X', false, null, 100),
        new EquipeSimulation('libre:9', 'Invités', false, null),
        new EquipeSimulation('real:3', 'Sélection', false, 3),
        new EquipeSimulation('fictive:1', 'Équipe 1', true, null),
      ],
      affectationParPlace: new Map([
        [9, 'libre:9'],
        [10, 'real:3'],
        [11, 'fictive:1'],
      ]),
    });
    await useCase.executerEtape(2, 7, AUTEUR);
    expect(equipesSimulation.resoudre).toHaveBeenCalledWith(2, 12, null);
    const [plan] = saisonRepo.appliquerSynchro.mock.calls[0];
    const cles = [...plan.taIdParCle.keys()].sort();
    expect(cles).toEqual(['libre:10', 'libre:9', 'ref:100']);
  });

  it('409 BASCULE_ETAPE_HORS_ORDRE avant la purge', async () => {
    const { useCase, basculeRepo, saisonRepo } = make();
    basculeRepo.trouver.mockResolvedValue(makeBascule({ statut: 'DUMP_OK' }));
    expect(await codeRefus(useCase.executerEtape(2, 7, AUTEUR))).toBe(
      'BASCULE_ETAPE_HORS_ORDRE',
    );
    expect(saisonRepo.appliquerSynchro).not.toHaveBeenCalled();
  });

  it('changement concurrent pendant la transaction → 409, pas de résolution de slots', async () => {
    const { useCase, saisonRepo, resoudreSlots } = make();
    saisonRepo.appliquerSynchro.mockRejectedValue(
      new BasculeConcurrenteError('x'),
    );
    expect(await codeRefus(useCase.executerEtape(2, 7, AUTEUR))).toBe(
      'BASCULE_ETAPE_HORS_ORDRE',
    );
    expect(resoudreSlots.resoudre).not.toHaveBeenCalled();
  });

  describe('joueurs des dossiers (spec cloture-1)', () => {
    it('CA1 : crée les joueurs des dossiers des équipes ref:, avec EQUIPE_ID, numéro et poste ; même transaction que les équipes', async () => {
      const { useCase, prisma, saisonRepo } = make();
      prisma.inscInscription.findMany.mockResolvedValue([
        {
          equipeRefId: 100,
          dossier: {
            joueurs: [
              { id: 1, nom: 'Durand', prenom: 'Léo', numero: 7, poste: 'ATT' },
              { id: 2, nom: 'Petit', prenom: 'Max', numero: 1, poste: 'G' },
            ],
          },
        },
        {
          equipeRefId: 101,
          dossier: {
            joueurs: [
              { id: 3, nom: 'Roux', prenom: 'Tom', numero: 4, poste: 'DEF' },
            ],
          },
        },
        { equipeRefId: 102, dossier: null },
      ]);

      await useCase.executerEtape(2, 7, AUTEUR);

      expect(prisma.inscInscription.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            editionId: 2,
            equipeRefId: {
              in: Array.from({ length: 12 }, (_, i) => 100 + i),
            },
          },
        }),
      );
      const [plan, planJoueurs, journal] =
        saisonRepo.appliquerSynchro.mock.calls[0];
      const taId100 = plan.taIdParCle.get('ref:100');
      const taId101 = plan.taIdParCle.get('ref:101');
      // Équipes dans l'ordre du plan, joueurs par numéro ; ID = max(0) + 1, + 2, + 3.
      expect(planJoueurs.creer).toEqual([
        { id: 1, equipeId: taId100, numero: 1, position: 'G', nom: 'Petit', prenom: 'Max' },
        { id: 2, equipeId: taId100, numero: 7, position: 'A', nom: 'Durand', prenom: 'Léo' },
        { id: 3, equipeId: taId101, numero: 4, position: 'D', nom: 'Roux', prenom: 'Tom' },
      ]);
      expect(journal.volumes.joueurs).toEqual({
        crees: 3,
        misAJour: 0,
        supprimes: 0,
        conservesAvecPerformances: 0,
        postesInconnus: 0,
        total: 3,
      });
    });

    it('les équipes libre: ne sont pas cherchées dans les dossiers', async () => {
      const { useCase, prisma, equipesSimulation, saisonRepo } = make();
      equipesSimulation.resoudre.mockResolvedValue({
        equipes: [new EquipeSimulation('libre:9', 'Invités', false, null)],
        affectationParPlace: new Map([[9, 'libre:9']]),
      });
      await useCase.executerEtape(2, 7, AUTEUR);
      expect(prisma.inscInscription.findMany).not.toHaveBeenCalled();
      const [, planJoueurs] = saisonRepo.appliquerSynchro.mock.calls[0];
      expect(planJoueurs.creer).toEqual([]);
    });

    it('les lignes ta_joueurs existantes sont rapprochées et transmises au plan (CA2)', async () => {
      const { useCase, prisma, saisonRepo, basculeRepo } = make();
      basculeRepo.derniereTerminee.mockResolvedValue(
        makeBascule({ editionId: 2, statut: 'TERMINEE' }),
      );
      saisonRepo.listerEquipes.mockResolvedValue([
        { id: 1, equipe: 'Club 100', equipeRefId: 100 },
      ]);
      saisonRepo.listerJoueurs.mockResolvedValue([
        {
          id: 50,
          equipeId: 1,
          numero: 9,
          position: 'A',
          nom: 'DURAND',
          prenom: 'leo',
          aPerformances: false,
        },
        {
          id: 51,
          equipeId: 1,
          numero: 3,
          position: 'D',
          nom: 'Parti',
          prenom: 'Sans perf',
          aPerformances: false,
        },
        {
          id: 52,
          equipeId: 1,
          numero: 4,
          position: 'D',
          nom: 'Parti',
          prenom: 'Avec perf',
          aPerformances: true,
        },
      ]);
      prisma.inscInscription.findMany.mockResolvedValue([
        {
          equipeRefId: 100,
          dossier: {
            joueurs: [
              { id: 1, nom: 'Durand', prenom: 'Léo', numero: 7, poste: 'ATT' },
            ],
          },
        },
      ]);
      const r = await useCase.executerRejouable(2, AUTEUR);
      const [, planJoueurs] = saisonRepo.appliquerSynchro.mock.calls[0];
      expect(planJoueurs.mettreAJour).toEqual([
        { id: 50, numero: 7, position: 'A', nom: 'Durand', prenom: 'Léo' },
      ]);
      expect(planJoueurs.supprimer).toEqual([51]);
      expect(planJoueurs.conserver).toEqual([52]);
      expect(r.volumes.joueurs).toMatchObject({
        misAJour: 1,
        supprimes: 1,
        conservesAvecPerformances: 1,
        total: 2,
      });
    });

    it('CA5 : édition TOURNOI_DEMARRE → 409 SYNCHRO_TOURNOI_DEMARRE, rien lu ni écrit', async () => {
      const { useCase, prisma, saisonRepo, equipesSimulation, basculeRepo } =
        make();
      prisma.inscEdition.findUnique.mockResolvedValue({
        etape: 'TOURNOI_DEMARRE',
      });
      expect(await codeRefus(useCase.executerEtape(2, 7, AUTEUR))).toBe(
        'SYNCHRO_TOURNOI_DEMARRE',
      );
      basculeRepo.derniereTerminee.mockResolvedValue(
        makeBascule({ editionId: 2, statut: 'TERMINEE' }),
      );
      expect(await codeRefus(useCase.executerRejouable(2, AUTEUR))).toBe(
        'SYNCHRO_TOURNOI_DEMARRE',
      );
      expect(equipesSimulation.resoudre).not.toHaveBeenCalled();
      expect(saisonRepo.listerJoueurs).not.toHaveBeenCalled();
      expect(saisonRepo.appliquerSynchro).not.toHaveBeenCalled();
    });
  });

  describe('mode rejouable', () => {
    it('édition propriétaire (bascule terminée) : synchronise sans journal de bascule', async () => {
      const { useCase, basculeRepo, saisonRepo } = make();
      basculeRepo.derniereTerminee.mockResolvedValue(
        makeBascule({ editionId: 2, statut: 'TERMINEE' }),
      );
      saisonRepo.listerEquipes.mockResolvedValue([
        { id: 1, equipe: 'Club 100', equipeRefId: 100 },
      ]);
      saisonRepo.idsEquipesReferencees.mockResolvedValue(new Set([1]));
      const r = await useCase.executerRejouable(2, AUTEUR);
      expect(saisonRepo.appliquerSynchro.mock.calls[0][2]).toBeNull();
      expect(basculeRepo.majChamps).not.toHaveBeenCalled();
      expect(r).toMatchObject({
        editionId: 2,
        basculeId: null,
        volumes: { creees: 11, misesAJour: 1 },
      });
    });

    it('bascule de l’édition déjà purgée : passe par la bascule en cours', async () => {
      const { useCase, basculeRepo, saisonRepo } = make();
      basculeRepo.enCours.mockResolvedValue(
        makeBascule({ id: 7, editionId: 2, statut: 'EQUIPES_SYNCHRONISEES' }),
      );
      const r = await useCase.executerRejouable(2, AUTEUR);
      expect(saisonRepo.appliquerSynchro.mock.calls[0][2]).toMatchObject({
        basculeId: 7,
      });
      expect(r.basculeId).toBe(7);
    });

    it('régime legacy (aucune bascule) → 409 SAISON_TA_AUTRE_EDITION (decisions.json)', async () => {
      const { useCase, saisonRepo } = make();
      expect(await codeRefus(useCase.executerRejouable(2, AUTEUR))).toBe(
        'SAISON_TA_AUTRE_EDITION',
      );
      expect(saisonRepo.appliquerSynchro).not.toHaveBeenCalled();
    });

    it('autre édition propriétaire → 409 SAISON_TA_AUTRE_EDITION', async () => {
      const { useCase, basculeRepo } = make();
      basculeRepo.derniereTerminee.mockResolvedValue(
        makeBascule({ editionId: 1, statut: 'TERMINEE' }),
      );
      expect(await codeRefus(useCase.executerRejouable(2, AUTEUR))).toBe(
        'SAISON_TA_AUTRE_EDITION',
      );
    });
  });
});

describe('volumesDuPlan', () => {
  it('ajoute le bloc joueurs quand le plan joueurs est fourni (J9)', () => {
    const v = volumesDuPlan(
      { creer: [], mettreAJour: [], supprimer: [], taIdParCle: new Map() },
      {
        creer: [{ id: 1, equipeId: 1, numero: 1, position: 'G', nom: 'A', prenom: 'B' }],
        mettreAJour: [{ id: 2, numero: 2, position: 'A', nom: 'C', prenom: 'D' }],
        supprimer: [3, 4],
        conserver: [5],
        postesInconnus: 2,
        total: 7,
      },
    );
    expect(v.joueurs).toEqual({
      crees: 1,
      misAJour: 1,
      supprimes: 2,
      conservesAvecPerformances: 1,
      postesInconnus: 2,
      total: 7,
    });
  });

  it('distingue créées, liées par nom et mises à jour', () => {
    const v = volumesDuPlan({
      creer: [{ id: 3, equipe: 'C', image: 'c', equipeRefId: 1, cle: 'ref:1' }],
      mettreAJour: [
        { id: 1, equipe: 'A', equipeRefId: 2, cle: 'ref:2', lieeParNom: true },
        { id: 2, equipe: 'B', equipeRefId: 3, cle: 'ref:3', lieeParNom: false },
      ],
      supprimer: [4, 5],
      taIdParCle: new Map(),
    });
    expect(v).toEqual({
      creees: 1,
      liees: 1,
      misesAJour: 1,
      supprimees: 2,
      equipes: [
        { cle: 'ref:1', taEquipeId: 3, nom: 'C', action: 'CREEE' },
        { cle: 'ref:2', taEquipeId: 1, nom: 'A', action: 'LIEE' },
        { cle: 'ref:3', taEquipeId: 2, nom: 'B', action: 'MISE_A_JOUR' },
      ],
    });
  });
});
