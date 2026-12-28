import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ConfirmerPlanningUseCase } from './confirmer-planning.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import { AjusterActiviteSimulationUseCase } from './ajuster-activite-simulation.usecase';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { VerificationPlanningService } from '../services/verification-planning.service';
import {
  makeActiviteGeneree,
  makeEquipe,
  makeSimulationResult,
} from '../services/__fixtures__/planning.fixtures';

function makeUseCase(cache = new PlanningSimulationCacheService()) {
  const matchWriter = { ecrireMatchs: jest.fn().mockResolvedValue(2) };
  const creneauActiviteRepository = {
    findByEdition: jest.fn(),
    findLibresByEdition: jest.fn(),
    findConfirmesByEdition: jest.fn(),
    assignerEquipes: jest.fn().mockResolvedValue([{}, {}, {}]),
  };
  const confirmationRepository = { record: jest.fn().mockResolvedValue(undefined) };
  const useCase = new ConfirmerPlanningUseCase(
    cache,
    matchWriter as any,
    creneauActiviteRepository as any,
    confirmationRepository as any,
  );
  return { useCase, cache, matchWriter, creneauActiviteRepository, confirmationRepository };
}

describe('ConfirmerPlanningUseCase', () => {
  it("lève NotFoundException si aucune simulation n'est en cours pour l'édition", async () => {
    const { useCase } = makeUseCase();
    await expect(useCase.execute(1, {})).rejects.toThrow(NotFoundException);
  });

  it("lève BadRequestException si des équipes fictives sont présentes sans forcerEquipesFictives", async () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({
      editionId: 1,
      equipes: [makeEquipe({ ref: 'real:1' }), makeEquipe({ ref: 'fictive:1', fictive: true, equipeId: null })],
    }));
    const { useCase } = makeUseCase(cache);

    await expect(useCase.execute(1, {})).rejects.toThrow(BadRequestException);
  });

  it('autorise la confirmation avec des équipes fictives si forcerEquipesFictives=true', async () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({
      editionId: 1,
      equipes: [makeEquipe({ ref: 'real:1' }), makeEquipe({ ref: 'fictive:1', fictive: true, equipeId: null })],
    }));
    const { useCase } = makeUseCase(cache);

    await expect(
      useCase.execute(1, { forcerEquipesFictives: true }),
    ).resolves.toEqual({ nbMatchsCrees: 2, nbActivitesCrees: 3, nbSurfacagesCrees: 0 });
  });

  it('ne bloque pas la confirmation quand aucune équipe fictive n\'est présente', async () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ editionId: 1, equipes: [makeEquipe({ ref: 'real:1' })] }));
    const { useCase } = makeUseCase(cache);

    await expect(useCase.execute(1, {})).resolves.toEqual({ nbMatchsCrees: 2, nbActivitesCrees: 3, nbSurfacagesCrees: 0 });
  });

  it("n'écrit que les équipes réelles dans la map equipeIdByRef transmise au writer de matchs (D11)", async () => {
    const cache = new PlanningSimulationCacheService();
    const simulation = makeSimulationResult({
      editionId: 1,
      equipes: [
        makeEquipe({ ref: 'real:1', equipeId: 1 }),
        makeEquipe({ ref: 'fictive:1', fictive: true, equipeId: null }),
      ],
    });
    cache.set(1, simulation);
    const { useCase, matchWriter } = makeUseCase(cache);

    await useCase.execute(1, { forcerEquipesFictives: true });

    const mapArgWriter: Map<string, number> = matchWriter.ecrireMatchs.mock.calls[0][1];
    expect(mapArgWriter.has('real:1')).toBe(true);
    expect(mapArgWriter.has('fictive:1')).toBe(false);
  });

  it("n'assigne l'equipeId réel qu'aux créneaux d'une équipe réelle ; une équipe fictive/placeholder ne reçoit qu'un equipeLabel (D11 généralisée au modèle créneau)", async () => {
    const cache = new PlanningSimulationCacheService();
    const simulation = makeSimulationResult({
      editionId: 1,
      equipes: [
        makeEquipe({ ref: 'real:1', equipeId: 1 }),
        makeEquipe({ ref: 'fictive:1', nom: 'Fictive 1', fictive: true, equipeId: null }),
      ],
      activites: [
        makeActiviteGeneree({ creneauId: 1, equipeRef: 'real:1', equipeNom: 'Équipe 1' }),
        makeActiviteGeneree({ creneauId: 2, equipeRef: 'fictive:1', equipeNom: 'Fictive 1' }),
      ],
    });
    cache.set(1, simulation);
    const { useCase, creneauActiviteRepository } = makeUseCase(cache);

    await useCase.execute(1, { forcerEquipesFictives: true });

    const [editionIdArg, assignations] = creneauActiviteRepository.assignerEquipes.mock.calls[0];
    expect(editionIdArg).toBe(1);
    const reel = assignations.find((a: any) => a.creneauId === 1);
    const fictive = assignations.find((a: any) => a.creneauId === 2);
    expect(reel).toEqual({ creneauId: 1, equipeId: 1, equipeLabel: null, heureDebut: simulation.activites[0].debut });
    expect(fictive).toEqual({ creneauId: 2, equipeId: null, equipeLabel: 'Fictive 1', heureDebut: simulation.activites[1].debut });
  });

  it("critère 4 (violations 4/5) : après ajustement d'une activité, la confirmation écrit l'heure ajustée", async () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({
      id: 'sim-1',
      editionId: 1,
      equipes: [makeEquipe({ ref: 'real:1', equipeId: 1 })],
      activites: [
        makeActiviteGeneree({
          creneauId: 7,
          equipeRef: 'real:1',
          debut: new Date('2026-05-23T11:00:00.000Z'),
          fin: new Date('2026-05-23T11:40:00.000Z'),
        }),
      ],
    }));
    const ajuster = new AjusterActiviteSimulationUseCase(
      cache,
      new ReverificationAjustementService(cache, new VerificationPlanningService()),
    );
    ajuster.execute(1, 'sim-1', 7, 'real:1', { debut: new Date('2026-05-23T10:25:00.000Z') });
    const { useCase, creneauActiviteRepository } = makeUseCase(cache);

    await useCase.execute(1, {});

    const [, assignations] = creneauActiviteRepository.assignerEquipes.mock.calls[0];
    expect(assignations).toEqual([
      { creneauId: 7, equipeId: 1, equipeLabel: null, heureDebut: new Date('2026-05-23T10:25:00.000Z') },
    ]);
  });

  it('enregistre un audit de confirmation avec les compteurs et le forçage', async () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({
      editionId: 1,
      equipes: [makeEquipe({ ref: 'real:1' }), makeEquipe({ ref: 'fictive:1', fictive: true, equipeId: null })],
    }));
    const { useCase, confirmationRepository } = makeUseCase(cache);

    await useCase.execute(1, { forcerEquipesFictives: true });

    expect(confirmationRepository.record).toHaveBeenCalledWith({
      editionId: 1,
      nbMatchsCrees: 2,
      nbActivitesCrees: 3,
      forcageEquipesFictives: true,
    });
  });

  it("n'enregistre pas de forçage si aucune équipe fictive n'était présente (même avec le flag à true)", async () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ editionId: 1, equipes: [makeEquipe({ ref: 'real:1' })] }));
    const { useCase, confirmationRepository } = makeUseCase(cache);

    await useCase.execute(1, { forcerEquipesFictives: true });

    expect(confirmationRepository.record).toHaveBeenCalledWith(
      expect.objectContaining({ forcageEquipesFictives: false }),
    );
  });

  it('vide le cache de simulation de l\'édition après confirmation', async () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ editionId: 1, equipes: [makeEquipe({ ref: 'real:1' })] }));
    const { useCase } = makeUseCase(cache);

    await useCase.execute(1, {});

    expect(cache.get(1)).toBeNull();
  });

  it('O11 : transmet les surfaçages de la simulation au writer (même appel que les matchs) et les compte', async () => {
    const cache = new PlanningSimulationCacheService();
    const surfacages = [
      new SurfacageGenere(5, 1, 1, new Date('2027-05-29T10:48:00.000Z'), 20, 'BLOC'),
      new SurfacageGenere(10, 1, 1, new Date('2027-05-29T12:56:00.000Z'), 20, 'BLOC'),
    ];
    const simulation = makeSimulationResult({ editionId: 1, equipes: [makeEquipe({ ref: 'real:1' })], surfacages });
    cache.set(1, simulation);
    const { useCase, matchWriter } = makeUseCase(cache);

    await expect(useCase.execute(1, {})).resolves.toEqual({
      nbMatchsCrees: 2,
      nbActivitesCrees: 3,
      nbSurfacagesCrees: 2,
    });
    expect(matchWriter.ecrireMatchs).toHaveBeenCalledWith(simulation.matches, expect.any(Map), 1, surfacages);
  });
});

describe('ConfirmerPlanningUseCase — garde-fou de saison (B3, B11)', () => {
  const { makeBascule, makeBasculeRepo } = jest.requireActual<
    typeof import('./saison/__fixtures__/saison.fixtures')
  >('./saison/__fixtures__/saison.fixtures');

  function makeAvecGarde(refus: Error | null = null) {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ editionId: 1, equipes: [makeEquipe({ ref: 'real:1' })] }));
    const matchWriter = { ecrireMatchs: jest.fn().mockResolvedValue(24) };
    const creneaux = { assignerEquipes: jest.fn().mockResolvedValue([{}]) };
    const confirmations = { record: jest.fn().mockResolvedValue({ id: 55 }) };
    const garde = {
      assertConfirmationAutorisee: refus
        ? jest.fn().mockRejectedValue(refus)
        : jest.fn().mockResolvedValue(undefined),
    };
    const basculeRepo = makeBasculeRepo();
    basculeRepo.avancer.mockResolvedValue(makeBascule({ statut: 'TERMINEE' }));
    const useCase = new ConfirmerPlanningUseCase(
      cache,
      matchWriter as any,
      creneaux as any,
      confirmations as any,
      garde as any,
      basculeRepo as any,
    );
    return { useCase, cache, matchWriter, garde, basculeRepo };
  }

  it('critère 1 : refus 409 avant toute lecture de la simulation et toute écriture', async () => {
    const conflit = new ConflictException({ code: 'SAISON_TA_MATCHS_HORS_SAISON' });
    const { useCase, matchWriter, garde, cache } = makeAvecGarde(conflit);
    const lecture = jest.spyOn(cache, 'get');
    await expect(useCase.execute(1, {})).rejects.toBe(conflit);
    expect(garde.assertConfirmationAutorisee).toHaveBeenCalledWith(1);
    expect(lecture).not.toHaveBeenCalled();
    expect(matchWriter.ecrireMatchs).not.toHaveBeenCalled();
  });

  it('forcerEquipesFictives ne contourne jamais le garde-fou', async () => {
    const { useCase, matchWriter } = makeAvecGarde(new ConflictException('refus'));
    await expect(useCase.execute(1, { forcerEquipesFictives: true })).rejects.toThrow(ConflictException);
    expect(matchWriter.ecrireMatchs).not.toHaveBeenCalled();
  });

  it('B11 : bascule EQUIPES_SYNCHRONISEES de l’édition → TERMINEE avec nbMatchsCrees et confirmationId', async () => {
    const { useCase, basculeRepo } = makeAvecGarde();
    basculeRepo.enCours.mockResolvedValue(makeBascule({ id: 7, editionId: 1, statut: 'EQUIPES_SYNCHRONISEES' }));
    await expect(useCase.execute(1, {})).resolves.toEqual({ nbMatchsCrees: 24, nbActivitesCrees: 1, nbSurfacagesCrees: 0 });
    expect(basculeRepo.avancer).toHaveBeenCalledWith(7, ['EQUIPES_SYNCHRONISEES'], 'TERMINEE', {
      nbMatchsCrees: 24,
      confirmationId: 55,
    });
  });

  it('ne touche pas une bascule d’une autre édition ou pas encore synchronisée', async () => {
    const { useCase, basculeRepo } = makeAvecGarde();
    basculeRepo.enCours.mockResolvedValue(makeBascule({ editionId: 9, statut: 'EQUIPES_SYNCHRONISEES' }));
    await useCase.execute(1, {});
    expect(basculeRepo.avancer).not.toHaveBeenCalled();
  });

  it('un échec du journal (statut changé) ne fait pas échouer la confirmation déjà écrite', async () => {
    const { useCase, basculeRepo } = makeAvecGarde();
    basculeRepo.enCours.mockResolvedValue(makeBascule({ editionId: 1, statut: 'EQUIPES_SYNCHRONISEES' }));
    basculeRepo.avancer.mockResolvedValue(null);
    await expect(useCase.execute(1, {})).resolves.toMatchObject({ nbMatchsCrees: 24 });
  });
});

describe('ConfirmerPlanningUseCase — notifications push (ADR-010)', () => {
  function monter(equipes = [makeEquipe({ ref: 'real:1' })]) {
    const cache = new PlanningSimulationCacheService();
    cache.set(4, makeSimulationResult({ editionId: 4, equipes }));
    const matchWriter = { ecrireMatchs: jest.fn().mockResolvedValue(2) };
    const notifications = { oublierAppelsVestiaire: jest.fn().mockResolvedValue(undefined) };
    const useCase = new ConfirmerPlanningUseCase(
      cache,
      matchWriter as any,
      { assignerEquipes: jest.fn().mockResolvedValue([]) } as any,
      { record: jest.fn().mockResolvedValue({ id: 5 }) } as any,
      undefined,
      undefined,
      undefined,
      notifications as any,
    );
    return { useCase, matchWriter, notifications };
  }

  it('oublie les appels au vestiaire une fois les matchs réécrits', async () => {
    const { useCase, matchWriter, notifications } = monter();
    await useCase.execute(4, {});
    expect(notifications.oublierAppelsVestiaire.mock.calls).toEqual([[4]]);
    expect(matchWriter.ecrireMatchs.mock.invocationCallOrder[0]).toBeLessThan(
      notifications.oublierAppelsVestiaire.mock.invocationCallOrder[0],
    );
  });

  it('confirmation refusée : les appels sont conservés', async () => {
    const { useCase, notifications } = monter([
      makeEquipe({ ref: 'fictive:1', fictive: true, equipeId: null }),
    ]);
    await expect(useCase.execute(4, {})).rejects.toThrow(BadRequestException);
    expect(notifications.oublierAppelsVestiaire).not.toHaveBeenCalled();
  });
});

describe('ConfirmerPlanningUseCase — planning publié (spec cloture-2, G4 / C9)', () => {
  function monter(edition: { etape: string; affichagePlanningPublic: boolean } | null) {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ editionId: 1, equipes: [makeEquipe({ ref: 'real:1' })] }));
    const matchWriter = { ecrireMatchs: jest.fn().mockResolvedValue(2) };
    const creneaux = { assignerEquipes: jest.fn().mockResolvedValue([]) };
    const confirmations = { record: jest.fn().mockResolvedValue({ id: 5 }) };
    const saisonGuard = { assertConfirmationAutorisee: jest.fn().mockResolvedValue(undefined) };
    const prisma = { inscEdition: { findUnique: jest.fn().mockResolvedValue(edition) } };
    const useCase = new ConfirmerPlanningUseCase(
      cache,
      matchWriter as any,
      creneaux as any,
      confirmations as any,
      saisonGuard as any,
      undefined,
      prisma as any,
    );
    return { useCase, matchWriter, saisonGuard, prisma };
  }

  it("CLOTUREE publiée : 409 PLANNING_PUBLIE « Dépubliez d'abord le planning », avant le garde-fou de saison et sans écriture (CA5)", async () => {
    const { useCase, matchWriter, saisonGuard, prisma } = monter({
      etape: 'CLOTUREE',
      affichagePlanningPublic: true,
    });

    const erreur = await useCase.execute(1, {}).catch((e: unknown) => e);

    expect(erreur).toBeInstanceOf(ConflictException);
    expect((erreur as ConflictException).getResponse()).toMatchObject({
      statusCode: 409,
      code: 'PLANNING_PUBLIE',
      message: "Dépubliez d'abord le planning.",
    });
    expect(prisma.inscEdition.findUnique).toHaveBeenCalledWith({
      where: { id: 1 },
      select: { etape: true, affichagePlanningPublic: true },
    });
    expect(saisonGuard.assertConfirmationAutorisee).not.toHaveBeenCalled();
    expect(matchWriter.ecrireMatchs).not.toHaveBeenCalled();
  });

  it.each([
    ['CLOTUREE dépubliée', { etape: 'CLOTUREE', affichagePlanningPublic: false }],
    ['TOURNOI_DEMARRE (comportement inchangé)', { etape: 'TOURNOI_DEMARRE', affichagePlanningPublic: true }],
    ['INSCRIPTIONS_OUVERTES', { etape: 'INSCRIPTIONS_OUVERTES', affichagePlanningPublic: false }],
  ])('%s : la confirmation passe', async (_cas, edition) => {
    const { useCase, matchWriter } = monter(edition);
    await expect(useCase.execute(1, {})).resolves.toMatchObject({ nbMatchsCrees: 2 });
    expect(matchWriter.ecrireMatchs).toHaveBeenCalled();
  });
});
