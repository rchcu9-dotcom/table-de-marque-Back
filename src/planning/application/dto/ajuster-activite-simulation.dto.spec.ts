import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AjusterActiviteSimulationDto } from './ajuster-activite-simulation.dto';

/** Spec planning-violations-4 (J2) : corps `{ debut }` du déplacement d'une activité. */

const valider = (corps: unknown) => {
  const dto = plainToInstance(AjusterActiviteSimulationDto, corps);
  return { dto, erreurs: validateSync(dto) };
};

describe('AjusterActiviteSimulationDto', () => {
  it('chaîne ISO convertie en Date', () => {
    const { dto, erreurs } = valider({ debut: '2026-05-23T08:40:00.000Z' });
    expect(erreurs).toHaveLength(0);
    expect(dto.debut).toBeInstanceOf(Date);
    expect(dto.debut.toISOString()).toBe('2026-05-23T08:40:00.000Z');
  });

  it('debut obligatoire', () => {
    expect(valider({}).erreurs.map((e) => e.property)).toEqual(['debut']);
  });

  it('date invalide refusée', () => {
    expect(valider({ debut: 'pas une date' }).erreurs.map((e) => e.property)).toEqual(['debut']);
  });
});
