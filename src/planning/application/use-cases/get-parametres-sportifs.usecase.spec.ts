import { NotFoundException } from '@nestjs/common';
import { GetParametresSportifsUseCase } from './get-parametres-sportifs.usecase';

function makeEditionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    dureeSurfacageMin: 20,
    dureeMatchPouleMin: 27,
    dureeMatchFinalMin: 33,
    dureeInterMatchMin: null,
    delaiMinActivite: null,
    nbPatinoires: null,
    nbPoules: null,
    nbEquipesParPoule: null,
    nbEquipesQualifieesParPoule: null,
    formatPhaseFinale: null,
    reglesTieBreak: null,
    nbPlacesMax: 16,
    ...overrides,
  };
}

const TYPES_PENALITE = [
  { code: 'mineure', libelle: 'Mineure', dureeMinutesDefaut: 2, actif: true },
  { code: 'majeure', libelle: 'Majeure', dureeMinutesDefaut: 5, actif: true },
  { code: 'meconduite', libelle: 'Méconduite', dureeMinutesDefaut: 10, actif: true },
];

function makePrisma(
  edition: unknown = makeEditionRow(),
  reglages: { typePenaliteCode: string; dureeSecondes: number }[] = [],
) {
  return {
    inscEdition: { findUnique: jest.fn().mockResolvedValue(edition) },
    matchTypePenalite: { findMany: jest.fn().mockResolvedValue(TYPES_PENALITE) },
    matchTypePenaliteEdition: { findMany: jest.fn().mockResolvedValue(reglages) },
  };
}

describe('GetParametresSportifsUseCase', () => {
  it("lève NotFoundException si l'édition n'existe pas", async () => {
    const useCase = new GetParametresSportifsUseCase(makePrisma(null) as any);
    await expect(useCase.execute(999)).rejects.toThrow(NotFoundException);
  });

  it("mappe les champs de l'édition vers ParametresSportifs, avec null par défaut pour les champs sportifs non configurés", async () => {
    const useCase = new GetParametresSportifsUseCase(makePrisma() as any);
    const result = await useCase.execute(1);

    expect(result.editionId).toBe(1);
    expect(result.dureeSurfacageMin).toBe(20);
    expect(result.dureeMatchPouleMin).toBe(27);
    expect(result.dureeMatchFinalMin).toBe(33);
    expect(result.dureeInterMatchMin).toBeNull();
    expect(result.nbPoules).toBeNull();
    expect(result.formatPhaseFinale).toBeNull();
    expect(result.reglesTieBreak).toBeNull();
    expect(result.nbPlacesMax).toBe(16);
  });

  it('reporte les valeurs configurées (non nulles) telles quelles', async () => {
    const useCase = new GetParametresSportifsUseCase(
      makePrisma(
        makeEditionRow({
          nbPoules: 4,
          nbEquipesQualifieesParPoule: 2,
          formatPhaseFinale: 'POULES_FINALES',
          reglesTieBreak: ['points', 'difference_buts'],
          nbPatinoires: 3,
        }),
      ) as any,
    );
    const result = await useCase.execute(1);

    expect(result.nbPoules).toBe(4);
    expect(result.nbEquipesQualifieesParPoule).toBe(2);
    expect(result.formatPhaseFinale).toBe('POULES_FINALES');
    expect(result.reglesTieBreak).toEqual(['points', 'difference_buts']);
    expect(result.nbPatinoires).toBe(3);
  });

  it('interroge inscEdition.findUnique avec l\'id demandé', async () => {
    const prisma = makePrisma();
    const useCase = new GetParametresSportifsUseCase(prisma as any);
    await useCase.execute(42);
    expect(prisma.inscEdition.findUnique).toHaveBeenCalledWith({ where: { id: 42 } });
  });

  // docs/specs/tdm-saisie-ergonomique-et-controles.md §2.3
  describe('dureesPenaliteSecondes', () => {
    it("sans réglage de l'édition : défaut de chaque type actif (× 60)", async () => {
      const prisma = makePrisma();
      const result = await new GetParametresSportifsUseCase(prisma as any).execute(1);

      expect(result.dureesPenaliteSecondes).toEqual({ mineure: 120, majeure: 300, meconduite: 600 });
      expect(prisma.matchTypePenalite.findMany).toHaveBeenCalledWith({
        where: { actif: true },
        orderBy: { dureeMinutesDefaut: 'asc' },
      });
      expect(prisma.matchTypePenaliteEdition.findMany).toHaveBeenCalledWith({ where: { editionId: 1 } });
    });

    it("réglage de l'édition prioritaire (mineure U11 = 60 s), autres types par défaut", async () => {
      const prisma = makePrisma(makeEditionRow(), [{ typePenaliteCode: 'mineure', dureeSecondes: 60 }]);
      const result = await new GetParametresSportifsUseCase(prisma as any).execute(1);
      expect(result.dureesPenaliteSecondes).toEqual({ mineure: 60, majeure: 300, meconduite: 600 });
    });

    it('un réglage pour un type devenu inactif est ignoré', async () => {
      const prisma = makePrisma(makeEditionRow(), [{ typePenaliteCode: 'ancien', dureeSecondes: 90 }]);
      const result = await new GetParametresSportifsUseCase(prisma as any).execute(1);
      expect(result.dureesPenaliteSecondes).not.toHaveProperty('ancien');
    });
  });
});

describe('GetParametresSportifsUseCase — ordonnancement sur la patinoire (O13)', () => {
  it('colonnes absentes ou nulles : N null, pas de surfaçage avant finale, délai null', async () => {
    const result = await new GetParametresSportifsUseCase(makePrisma() as any).execute(1);
    expect(result.surfacageTousLesNMatchs).toBeNull();
    expect(result.surfacageAvantFinale).toBe(false);
    expect(result.delaiClotureClassementMin).toBeNull();
  });

  it('reporte les valeurs 2027 (N = 4, avant finale, délai 43)', async () => {
    const result = await new GetParametresSportifsUseCase(
      makePrisma(
        makeEditionRow({ surfacageTousLesNMatchs: 4, surfacageAvantFinale: true, delaiClotureClassementMin: 43 }),
      ) as any,
    ).execute(1);
    expect(result).toMatchObject({
      surfacageTousLesNMatchs: 4,
      surfacageAvantFinale: true,
      delaiClotureClassementMin: 43,
    });
  });
});
