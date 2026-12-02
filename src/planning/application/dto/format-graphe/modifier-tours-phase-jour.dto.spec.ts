import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AssocierPhaseJourDto } from './associer-phase-jour.dto';
import { ModifierToursPhaseJourDto } from './modifier-tours-phase-jour.dto';

/**
 * DTO des tours par jour (spec planning-phase-sur-plusieurs-jours, P10), validés
 * avec la configuration du ValidationPipe global (whitelist + forbidNonWhitelisted).
 */
const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };

async function erreurs<T extends object>(cls: new () => T, raw: unknown) {
  const errs = await validate(plainToInstance(cls, raw) as object, OPTIONS);
  return errs.map((e) => e.property);
}

describe('ModifierToursPhaseJourDto', () => {
  it.each([0, 1, 4, 50])('accepte nbTours = %p', async (nbTours) => {
    expect(await erreurs(ModifierToursPhaseJourDto, { nbTours })).toEqual([]);
  });

  it('accepte nbTours = null (retour à la répartition automatique)', async () => {
    expect(await erreurs(ModifierToursPhaseJourDto, { nbTours: null })).toEqual(
      [],
    );
  });

  it.each([-1, 51, 2.5, '4', true])('refuse nbTours = %p', async (nbTours) => {
    expect(await erreurs(ModifierToursPhaseJourDto, { nbTours })).toEqual([
      'nbTours',
    ]);
  });

  it('refuse un corps sans nbTours (champ obligatoire, null explicite pour l’automatique)', async () => {
    expect(await erreurs(ModifierToursPhaseJourDto, {})).toEqual(['nbTours']);
  });

  it('refuse un champ inconnu', async () => {
    expect(
      await erreurs(ModifierToursPhaseJourDto, { nbTours: 1, autre: 2 }),
    ).toEqual(['autre']);
  });
});

describe('AssocierPhaseJourDto.nbTours', () => {
  it('sans nbTours : valide (association en répartition automatique)', async () => {
    expect(await erreurs(AssocierPhaseJourDto, { editionJourId: 3 })).toEqual(
      [],
    );
  });

  it.each([null, 0, 4, 50])('accepte nbTours = %p', async (nbTours) => {
    expect(
      await erreurs(AssocierPhaseJourDto, { editionJourId: 3, nbTours }),
    ).toEqual([]);
  });

  it.each([-1, 51, 1.5, '2'])('refuse nbTours = %p', async (nbTours) => {
    expect(
      await erreurs(AssocierPhaseJourDto, { editionJourId: 3, nbTours }),
    ).toEqual(['nbTours']);
  });

  it('editionJourId reste obligatoire et positif', async () => {
    expect(await erreurs(AssocierPhaseJourDto, { nbTours: 1 })).toEqual([
      'editionJourId',
    ]);
    expect(await erreurs(AssocierPhaseJourDto, { editionJourId: 0 })).toEqual([
      'editionJourId',
    ]);
  });
});
