import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';
import { verrouAutorise, verrouRefuse } from '../../../../test/support/edition-verrou.mock';
import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { UpdateParametresSportifsUseCase } from './update-parametres-sportifs.usecase';

function makePrisma(existing: unknown = { id: 1 }) {
  return {
    inscEdition: {
      findUnique: jest.fn().mockResolvedValue(existing),
      update: jest.fn().mockResolvedValue({}),
    },
  };
}

function makeGetUseCase() {
  return { execute: jest.fn().mockResolvedValue({ editionId: 1 }) };
}

describe('UpdateParametresSportifsUseCase', () => {
  it("lève NotFoundException si l'édition n'existe pas", async () => {
    // Le 404 vient désormais du garde d'étape (EditionVerrouService réel).
    const prisma = makePrisma(null);
    const useCase = new UpdateParametresSportifsUseCase(
      prisma as any,
      makeGetUseCase() as any,
      new EditionVerrouService(prisma as any),
    );
    await expect(useCase.execute(999, {})).rejects.toThrow(NotFoundException);
  });

  it('met à jour les champs scalaires tels quels', async () => {
    const prisma = makePrisma();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);

    await useCase.execute(1, { nbPoules: 4, dureeRepasMin: 45 });

    expect(prisma.inscEdition.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { nbPoules: 4, dureeRepasMin: 45 },
    });
  });

  it('convertit un delaiMinActivite explicitement null en Prisma.JsonNull', async () => {
    const prisma = makePrisma();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);

    await useCase.execute(1, { delaiMinActivite: null });

    expect(prisma.inscEdition.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { delaiMinActivite: Prisma.JsonNull },
    });
  });

  it('transmet un delaiMinActivite fourni tel quel (objet JSON)', async () => {
    const prisma = makePrisma();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);
    const matrice = { match: { match: 60 } };

    await useCase.execute(1, { delaiMinActivite: matrice });

    expect(prisma.inscEdition.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { delaiMinActivite: matrice },
    });
  });

  it("n'inclut pas delaiMinActivite/reglesTieBreak dans la mise à jour si absents du DTO", async () => {
    const prisma = makePrisma();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);

    await useCase.execute(1, { nbPoules: 4 });

    const data = prisma.inscEdition.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('delaiMinActivite');
    expect(data).not.toHaveProperty('reglesTieBreak');
  });

  it('retourne les paramètres relus après mise à jour', async () => {
    const getUseCase = makeGetUseCase();
    const useCase = new UpdateParametresSportifsUseCase(makePrisma() as any, getUseCase as any, verrouAutorise() as any);

    const result = await useCase.execute(1, { nbPoules: 4 });

    expect(getUseCase.execute).toHaveBeenCalledWith(1);
    expect(result).toEqual({ editionId: 1 });
  });
});

// docs/specs/tdm-saisie-ergonomique-et-controles.md §2.3 — durées de pénalité par édition.
describe('UpdateParametresSportifsUseCase — dureesPenaliteSecondes', () => {
  function makePrismaDurees() {
    return {
      inscEdition: { findUnique: jest.fn().mockResolvedValue({ id: 1 }), update: jest.fn().mockResolvedValue({}) },
      matchTypePenalite: {
        findMany: jest.fn().mockResolvedValue([{ code: 'mineure' }, { code: 'majeure' }, { code: 'meconduite' }]),
      },
      matchTypePenaliteEdition: { upsert: jest.fn().mockResolvedValue({}) },
    };
  }

  it('upsert par type dans match_types_penalite_edition, hors des colonnes d’insc_editions', async () => {
    const prisma = makePrismaDurees();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);

    await useCase.execute(1, { dureesPenaliteSecondes: { mineure: 60, majeure: 300 } });

    expect(prisma.matchTypePenaliteEdition.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.matchTypePenaliteEdition.upsert).toHaveBeenCalledWith({
      where: { editionId_typePenaliteCode: { editionId: 1, typePenaliteCode: 'mineure' } },
      create: { editionId: 1, typePenaliteCode: 'mineure', dureeSecondes: 60 },
      update: { dureeSecondes: 60 },
    });
    expect(prisma.inscEdition.update).toHaveBeenCalledWith({ where: { id: 1 }, data: {} });
  });

  it('absent du DTO : aucune lecture des types ni écriture des durées', async () => {
    const prisma = makePrismaDurees();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);
    await useCase.execute(1, { nbPoules: 4 });
    expect(prisma.matchTypePenalite.findMany).not.toHaveBeenCalled();
    expect(prisma.matchTypePenaliteEdition.upsert).not.toHaveBeenCalled();
  });

  it.each([
    [{ inconnue: 60 }, /Type de pénalité inconnu/],
    [{ mineure: 45 }, /Durée de pénalité invalide/],
    [{ mineure: 0 }, /Durée de pénalité invalide/],
    [{ mineure: 1500 }, /Durée de pénalité invalide/],
    [{ mineure: '60' }, /Durée de pénalité invalide/],
  ])('%p → 400, rien n’est écrit', async (durees, message) => {
    const prisma = makePrismaDurees();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);

    await expect(useCase.execute(1, { dureesPenaliteSecondes: durees as any })).rejects.toThrow(message);
    expect(prisma.matchTypePenaliteEdition.upsert).not.toHaveBeenCalled();
    expect(prisma.inscEdition.update).not.toHaveBeenCalled();
  });

  it('formule figée (tournoi lancé) : 409 du verrou, aucune durée écrite', async () => {
    const prisma = makePrismaDurees();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouRefuse() as any);
    await expect(useCase.execute(1, { dureesPenaliteSecondes: { mineure: 60 } })).rejects.toThrow('figé');
    expect(prisma.matchTypePenaliteEdition.upsert).not.toHaveBeenCalled();
  });
});

describe('UpdateParametresSportifsUseCase — ordonnancement sur la patinoire (O13)', () => {
  it('écrit les 3 paramètres dans insc_editions, null compris', async () => {
    const prisma = makePrisma();
    const useCase = new UpdateParametresSportifsUseCase(prisma as any, makeGetUseCase() as any, verrouAutorise() as any);

    await useCase.execute(2, { surfacageTousLesNMatchs: 4, surfacageAvantFinale: true, delaiClotureClassementMin: null });

    expect(prisma.inscEdition.update).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { surfacageTousLesNMatchs: 4, surfacageAvantFinale: true, delaiClotureClassementMin: null },
    });
  });

  it('formule figée : 409, rien n’est écrit', async () => {
    const prisma = makePrisma();
    const useCase = new UpdateParametresSportifsUseCase(
      prisma as any,
      makeGetUseCase() as any,
      verrouRefuse('La formule sportive n’est plus modifiable') as any,
    );
    await expect(useCase.execute(2, { surfacageTousLesNMatchs: 4 })).rejects.toThrow();
    expect(prisma.inscEdition.update).not.toHaveBeenCalled();
  });
});
