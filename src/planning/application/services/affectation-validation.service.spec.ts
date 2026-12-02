import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  AffectationValidationService,
  cleLibelle,
} from './affectation-validation.service';
import { makeGraphe2027 } from './__fixtures__/planning.fixtures';

function makeService(refsExistantes: number[] = [1, 2, 3, 4, 5]) {
  const prisma = {
    inscEquipeReferentiel: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: any) =>
          Promise.resolve(
            (where.id.in as number[])
              .filter((id) => refsExistantes.includes(id))
              .map((id) => ({ id })),
          ),
        ),
    },
  };
  return { service: new AffectationValidationService(prisma as any), prisma };
}

describe('AffectationValidationService (invariants A2)', () => {
  describe('cleLibelle', () => {
    it('ignore la casse, les accents et les espaces de bord', () => {
      expect(cleLibelle('  Équipe Invitée ')).toBe(
        cleLibelle('equipe invitee'),
      );
    });
  });

  describe('normaliser', () => {
    const { service } = makeService();

    it('équipe du référentiel', () => {
      expect(service.normaliser({ placeId: 101, equipeRefId: 4 })).toEqual({
        placeId: 101,
        type: 'REFERENTIEL',
        equipeRefId: 4,
      });
    });

    it('libellé libre rogné', () => {
      expect(
        service.normaliser({ placeId: 101, equipeLibelle: '  Invités  ' }),
      ).toEqual({
        placeId: 101,
        type: 'LIBRE',
        equipeLibelle: 'Invités',
      });
    });

    it.each([
      {},
      { equipeRefId: null, equipeLibelle: null },
      { equipeLibelle: '   ' },
    ])(
      'les deux absents (ou libellé blanc) = libérer la place (%p)',
      (champs) => {
        expect(service.normaliser({ placeId: 101, ...champs })).toBeNull();
      },
    );

    it('XOR : les deux renseignés → 400', () => {
      expect(() =>
        service.normaliser({
          placeId: 101,
          equipeRefId: 4,
          equipeLibelle: 'X',
        }),
      ).toThrow(BadRequestException);
    });

    it('libellé de plus de 100 caractères → 400', () => {
      expect(() =>
        service.normaliser({ placeId: 101, equipeLibelle: 'x'.repeat(101) }),
      ).toThrow(BadRequestException);
      expect(
        service.normaliser({ placeId: 101, equipeLibelle: 'x'.repeat(100) }),
      ).not.toBeNull();
    });
  });

  describe('assertPlaceAffectable', () => {
    const { service } = makeService();
    const graphe = makeGraphe2027();

    it('place ALIAS de la phase 1 : acceptée', () => {
      expect(() => service.assertPlaceAffectable(graphe, 101)).not.toThrow();
    });

    it('place LIEE de la phase 2 → 400', () => {
      expect(() => service.assertPlaceAffectable(graphe, 301)).toThrow(
        BadRequestException,
      );
    });

    it('place hors de la formule de l’édition → 404', () => {
      expect(() => service.assertPlaceAffectable(graphe, 9999)).toThrow(
        NotFoundException,
      );
    });
  });

  describe('affectationsCourantes', () => {
    it('lit les affectations enregistrées de la phase 1', () => {
      const { service } = makeService();
      const graphe = makeGraphe2027(
        new Map<number, number | string>([
          [101, 4],
          [205, 'Invités'],
        ]),
      );
      expect(service.affectationsCourantes(graphe)).toEqual([
        { placeId: 101, type: 'REFERENTIEL', equipeRefId: 4 },
        { placeId: 205, type: 'LIBRE', equipeLibelle: 'Invités' },
      ]);
    });
  });

  describe('validerEnsemble', () => {
    const graphe = makeGraphe2027();

    it('accepte un ensemble valide et vérifie l’existence des refs en une requête', async () => {
      const { service, prisma } = makeService();
      await expect(
        service.validerEnsemble(graphe, [
          { placeId: 101, type: 'REFERENTIEL', equipeRefId: 1 },
          { placeId: 102, type: 'REFERENTIEL', equipeRefId: 2 },
          { placeId: 201, type: 'LIBRE', equipeLibelle: 'Invités' },
        ]),
      ).resolves.toBeUndefined();
      expect(prisma.inscEquipeReferentiel.findMany).toHaveBeenCalledTimes(1);
    });

    it('ensemble vide : aucune requête', async () => {
      const { service, prisma } = makeService();
      await service.validerEnsemble(graphe, []);
      expect(prisma.inscEquipeReferentiel.findMany).not.toHaveBeenCalled();
    });

    it('même équipe dans deux poules → 409', async () => {
      const { service } = makeService();
      await expect(
        service.validerEnsemble(graphe, [
          { placeId: 101, type: 'REFERENTIEL', equipeRefId: 1 },
          { placeId: 201, type: 'REFERENTIEL', equipeRefId: 1 },
        ]),
      ).rejects.toThrow(ConflictException);
    });

    it('même libellé libre (casse/accents) deux fois → 409', async () => {
      const { service } = makeService();
      await expect(
        service.validerEnsemble(graphe, [
          { placeId: 101, type: 'LIBRE', equipeLibelle: 'Équipe Invitée' },
          { placeId: 201, type: 'LIBRE', equipeLibelle: 'equipe invitee' },
        ]),
      ).rejects.toThrow(ConflictException);
    });

    it('même place affectée deux fois → 400', async () => {
      const { service } = makeService();
      await expect(
        service.validerEnsemble(graphe, [
          { placeId: 101, type: 'REFERENTIEL', equipeRefId: 1 },
          { placeId: 101, type: 'REFERENTIEL', equipeRefId: 2 },
        ]),
      ).rejects.toThrow(BadRequestException);
    });

    it('place non affectable → 400', async () => {
      const { service } = makeService();
      await expect(
        service.validerEnsemble(graphe, [
          { placeId: 302, type: 'REFERENTIEL', equipeRefId: 1 },
        ]),
      ).rejects.toThrow(BadRequestException);
    });

    it('équipe absente du référentiel → 404 avec son id', async () => {
      const { service } = makeService([1]);
      await expect(
        service.validerEnsemble(graphe, [
          { placeId: 101, type: 'REFERENTIEL', equipeRefId: 1 },
          { placeId: 102, type: 'REFERENTIEL', equipeRefId: 42 },
        ]),
      ).rejects.toThrow(/42/);
    });
  });
});
