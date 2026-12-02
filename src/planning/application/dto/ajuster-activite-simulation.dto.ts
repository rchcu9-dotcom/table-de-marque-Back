import { IsDate } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Déplacement d'une activité de la simulation (spec planning-violations-4,
 * J2) : nouveau début (ISO), durée conservée.
 */
export class AjusterActiviteSimulationDto {
  @Type(() => Date)
  @IsDate()
  debut!: Date;
}
