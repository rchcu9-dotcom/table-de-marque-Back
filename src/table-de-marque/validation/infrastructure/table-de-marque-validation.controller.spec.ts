import { ForbiddenException } from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA, HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { TableDeMarqueValidationController } from './table-de-marque-validation.controller';

// Spec tdm-validation-resultat-et-impact, track A4.7 : 3 routes privées, opérateurs seulement.

function make() {
  const getValidation = { execute: jest.fn().mockResolvedValue({ etat: 'TERMINE' }) };
  const validerResultat = { execute: jest.fn().mockResolvedValue({}) };
  const rouvrirResultat = { execute: jest.fn().mockResolvedValue({}) };
  const controller = new TableDeMarqueValidationController(getValidation as any, validerResultat as any, rouvrirResultat as any);
  return { controller, getValidation, validerResultat, rouvrirResultat };
}

const UTILISATEUR = { id: 11, providerUid: 'uid', email: 'x@x.fr', role: 'TABLE_DE_MARQUE' } as any;

describe('TableDeMarqueValidationController', () => {
  const proto = TableDeMarqueValidationController.prototype;

  it('préfixe table-de-marque/matches', () => {
    expect(Reflect.getMetadata(PATH_METADATA, TableDeMarqueValidationController)).toBe('table-de-marque/matches');
  });

  it.each([
    ['validation', ':numMatch/validation', RequestMethod.GET],
    ['valider', ':numMatch/valider', RequestMethod.POST],
    ['rouvrir', ':numMatch/rouvrir', RequestMethod.POST],
  ] as const)('%s : %s, rôles TABLE_DE_MARQUE et ORGANISATEUR, jamais @Public', (methode, chemin, verbe) => {
    expect(Reflect.getMetadata(PATH_METADATA, proto[methode])).toBe(chemin);
    expect(Reflect.getMetadata(METHOD_METADATA, proto[methode])).toBe(verbe);
    expect(Reflect.getMetadata(ROLES_KEY, proto[methode])).toEqual(['TABLE_DE_MARQUE', 'ORGANISATEUR']);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto[methode])).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, TableDeMarqueValidationController)).toBeUndefined();
  });

  it('rouvrir répond 200 (et non 201)', () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, proto.rouvrir)).toBe(200);
  });

  it("transmet l'id de l'utilisateur connecté pour l'audit (null sans utilisateur)", async () => {
    const { controller, validerResultat, rouvrirResultat } = make();
    delete process.env.API_READ_ONLY;

    await controller.valider(29, { initiales: 'JD' }, UTILISATEUR);
    await controller.rouvrir(29, { motif: 'abcde' }, undefined as any);

    expect(validerResultat.execute).toHaveBeenCalledWith(29, { initiales: 'JD' }, 11);
    expect(rouvrirResultat.execute).toHaveBeenCalledWith(29, { motif: 'abcde' }, null);
  });

  it('API_READ_ONLY : valider et rouvrir refusés sans appeler les cas d’usage ; lecture permise', async () => {
    const { controller, validerResultat, rouvrirResultat, getValidation } = make();
    process.env.API_READ_ONLY = 'true';
    try {
      await expect(controller.valider(29, { initiales: 'JD' }, UTILISATEUR)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.rouvrir(29, { motif: 'abcde' }, UTILISATEUR)).rejects.toBeInstanceOf(ForbiddenException);
      expect(validerResultat.execute).not.toHaveBeenCalled();
      expect(rouvrirResultat.execute).not.toHaveBeenCalled();
      await controller.validation(29);
      expect(getValidation.execute).toHaveBeenCalledWith(29);
    } finally {
      delete process.env.API_READ_ONLY;
    }
  });
});
