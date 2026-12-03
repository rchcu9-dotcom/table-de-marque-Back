import {
  IsInt,
  IsOptional,
  IsPositive,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

/** Bornes du nombre de tours saisi pour un jour (spec planning-phase-sur-plusieurs-jours, P10). */
export const NB_TOURS_MAX = 50;

export class AssocierPhaseJourDto {
  @IsInt()
  @IsPositive()
  editionJourId: number;

  /**
   * Tours de poule joués ce jour-là (null ou absent = automatique). Sur une
   * association existante, n'est mis à jour que s'il est présent.
   */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(NB_TOURS_MAX)
  nbTours?: number | null;
}
