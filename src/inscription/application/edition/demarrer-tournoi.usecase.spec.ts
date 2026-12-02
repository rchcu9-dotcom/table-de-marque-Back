import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DemarrerTournoiUseCase } from './demarrer-tournoi.usecase';
import type { InscriptionPrismaService } from '../../infrastructure/persistence/inscription-prisma.service';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRawEdition(overrides: { id?: number; etape?: string } = {}) {
  return {
    id: overrides.id ?? 1,
    nom: 'RCHC U11 2026',
    categorie: 'U11',
    annee: 2026,
    etape: overrides.etape ?? 'CLOTUREE',
    dateDebut: new Date('2026-01-15'),
    dateFinDebut: new Date('2026-01-15'),
    dateFinFin: new Date('2026-01-16'),
    fraisInscription: 100,
    prixRepas: 15,
    nbPlacesMax: 16,
    imageUrl: null,
    imageDossierUrl: null,
    imageRibUrl: null,
    contactEmail: null,
    contactPhone: null,
    dureeSurfacageMin: 20,
    dureeMatchPouleMin: 27,
    dureeMatchFinalMin: 33,
    affichagePlanningPublic: false,
    msgBienvenue: null,
    msgFaisonsConnaissance: null,
    msgSelectionEquipe: null,
    msgAjoutEquipe: null,
    msgInscriptionEnCours: null,
    msgInscriptionValidee: null,
    msgLancerDemande: null,
    msgDemandeSoumise: null,
    msgListeAttente: null,
    msgPaiementAttendu: null,
    msgChequeInfo1: null,
    msgChequeInfo2: null,
    msgInscriptionConfirmee: null,
    msgRenseigneJoueurs: null,
    anneesAge: [],
    createdAt: new Date('2025-12-01'),
    updatedAt: new Date('2026-01-01'),
  };
}

function makePrisma(
  overrides: {
    findUnique?: jest.Mock;
    updateMany?: jest.Mock;
    findUniqueOrThrow?: jest.Mock;
  } = {},
) {
  const inscEdition = {
    findUnique: overrides.findUnique ?? jest.fn(),
    updateMany: overrides.updateMany ?? jest.fn(),
    findUniqueOrThrow: overrides.findUniqueOrThrow ?? jest.fn(),
    update: jest.fn(),
  };
  return {
    prisma: { inscEdition } as unknown as InscriptionPrismaService,
    inscEdition,
  };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('DemarrerTournoiUseCase', () => {
  it("lève NotFoundException quand l'édition n'existe pas", async () => {
    const { prisma } = makePrisma({ findUnique: jest.fn().mockResolvedValue(null) });
    const useCase = new DemarrerTournoiUseCase(prisma);

    await expect(useCase.execute(999)).rejects.toThrow(NotFoundException);
  });

  it.each(['CREEE', 'INSCRIPTIONS_OUVERTES', 'TOURNOI_DEMARRE'])(
    "lève BadRequestException quand l'étape courante est %s (pas CLOTUREE) et n'écrit rien",
    async (etape) => {
      const { prisma, inscEdition } = makePrisma({
        findUnique: jest.fn().mockResolvedValue(makeRawEdition({ etape })),
      });
      const useCase = new DemarrerTournoiUseCase(prisma);

      await expect(useCase.execute(1)).rejects.toThrow(BadRequestException);
      expect(inscEdition.updateMany).not.toHaveBeenCalled();
      expect(inscEdition.update).not.toHaveBeenCalled();
    },
  );

  it("transitionne CLOTUREE -> TOURNOI_DEMARRE (planning publié, mise à jour conditionnelle) et retourne l'édition mappée", async () => {
    const { prisma, inscEdition } = makePrisma({
      findUnique: jest
        .fn()
        .mockResolvedValue({ ...makeRawEdition({ id: 1, etape: 'CLOTUREE' }), affichagePlanningPublic: true }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue(makeRawEdition({ id: 1, etape: 'TOURNOI_DEMARRE' })),
    });
    const useCase = new DemarrerTournoiUseCase(prisma);

    const result = await useCase.execute(1);

    expect(inscEdition.updateMany).toHaveBeenCalledWith({
      where: { id: 1, etape: 'CLOTUREE', affichagePlanningPublic: true },
      data: { etape: 'TOURNOI_DEMARRE' },
    });
    expect(inscEdition.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 1 },
      include: { anneesAge: true },
    });
    expect(result.etape).toBe('TOURNOI_DEMARRE');
    expect(result.id).toBe(1);
  });

  // G1 (spec cloture-2, C6) : défense en profondeur, y compris en cas de dépublication concurrente.
  it('409 PLANNING_NON_PUBLIE quand le planning n\'est pas publié (count = 0), sans relire', async () => {
    const { prisma, inscEdition } = makePrisma({
      findUnique: jest.fn().mockResolvedValue(makeRawEdition({ etape: 'CLOTUREE' })),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    });
    const useCase = new DemarrerTournoiUseCase(prisma);

    const erreur = await useCase.execute(1).catch((e: unknown) => e);

    expect(erreur).toBeInstanceOf(ConflictException);
    expect((erreur as ConflictException).getResponse()).toMatchObject({
      statusCode: 409,
      code: 'PLANNING_NON_PUBLIE',
      message: "Publiez d'abord le planning.",
    });
    expect(inscEdition.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});
