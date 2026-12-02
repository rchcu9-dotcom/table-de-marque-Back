import { ForbiddenException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { FormatGrapheController } from './format-graphe.controller';

/** Routes phase ↔ jour (spec planning-phase-sur-plusieurs-jours, P10). */
function make() {
  const associer = { execute: jest.fn().mockResolvedValue(undefined) };
  const modifierTours = { execute: jest.fn().mockResolvedValue(undefined) };
  const deps: unknown[] = Array.from({ length: 21 }, () => ({}));
  deps[13] = associer; // associerPhaseJour
  deps[15] = modifierTours; // modifierToursPhaseJour
  const controller = new (FormatGrapheController as any)(
    ...deps,
  ) as FormatGrapheController;
  return { controller, associer, modifierTours };
}

describe('FormatGrapheController — tours par jour', () => {
  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it('PATCH :editionId/phases/:phaseId/jours/:editionJourId, réservé à l’organisateur, non publique', () => {
    const handler = FormatGrapheController.prototype.modifierToursUnJour;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(
      ':editionId/phases/:phaseId/jours/:editionJourId',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.PATCH,
    );
    expect(Reflect.getMetadata(ROLES_KEY, FormatGrapheController)).toEqual([
      'ORGANISATEUR',
    ]);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeUndefined();
  });

  it('PATCH : délègue au use case ; refusé en API lecture seule (403)', async () => {
    const { controller, modifierTours } = make();
    await controller.modifierToursUnJour(2, 5, 1, { nbTours: 4 });
    expect(modifierTours.execute).toHaveBeenCalledWith(2, 5, 1, { nbTours: 4 });

    process.env.API_READ_ONLY = 'true';
    expect(() =>
      controller.modifierToursUnJour(2, 5, 1, { nbTours: 4 }),
    ).toThrow(ForbiddenException);
    expect(modifierTours.execute).toHaveBeenCalledTimes(1);
  });

  it('POST …/jours : nbTours transmis au use case', async () => {
    const { controller, associer } = make();
    await controller.associerUnJour(2, 5, { editionJourId: 1, nbTours: 4 });
    expect(associer.execute).toHaveBeenCalledWith(2, 5, {
      editionJourId: 1,
      nbTours: 4,
    });
  });
});
