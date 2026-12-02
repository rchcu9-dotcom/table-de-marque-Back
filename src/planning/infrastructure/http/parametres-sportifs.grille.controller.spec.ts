import { ForbiddenException } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { ParametresSportifsController } from './parametres-sportifs.controller';

function make() {
  const generer = {
    apercu: jest.fn().mockResolvedValue({ creneaux: [] }),
    executer: jest.fn().mockResolvedValue({ creneaux: [], crees: [] }),
  };
  const autres = Array.from({ length: 13 }, () => ({}));
  const controller = new (ParametresSportifsController as any)(...autres, generer) as ParametresSportifsController;
  return { controller, generer };
}

const DTO = { activiteId: 10, jourId: 5, heureDebut: '2027-05-14T09:20:00.000Z' };

describe('ParametresSportifsController — grille de créneaux', () => {
  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it('réservé à l’organisateur, routes non publiques', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ParametresSportifsController)).toEqual(['ORGANISATEUR']);
    const proto = ParametresSportifsController.prototype;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto.apercuGrille)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto.genererGrille)).toBeUndefined();
  });

  it('aperçu : 200, délégué, autorisé même en lecture seule (aucune écriture)', async () => {
    process.env.API_READ_ONLY = 'true';
    const { controller, generer } = make();
    await controller.apercuGrille(2, DTO);
    expect(generer.apercu).toHaveBeenCalledWith(2, DTO);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, ParametresSportifsController.prototype.apercuGrille)).toBe(200);
  });

  it('génération : déléguée ; refusée en API lecture seule (403)', async () => {
    const { controller, generer } = make();
    await controller.genererGrille(2, DTO);
    expect(generer.executer).toHaveBeenCalledWith(2, DTO);

    process.env.API_READ_ONLY = 'true';
    expect(() => controller.genererGrille(2, DTO)).toThrow(ForbiddenException);
    expect(generer.executer).toHaveBeenCalledTimes(1);
  });

  it('routes déclarées sous creneaux-activite/grille', () => {
    const proto = ParametresSportifsController.prototype;
    expect(Reflect.getMetadata('path', proto.apercuGrille)).toBe(':editionId/creneaux-activite/grille/apercu');
    expect(Reflect.getMetadata('path', proto.genererGrille)).toBe(':editionId/creneaux-activite/grille');
  });
});
