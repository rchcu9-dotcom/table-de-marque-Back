import { IsInt, Max, Min, ValidateIf } from 'class-validator';
import { NB_TOURS_MAX } from './associer-phase-jour.dto';

/** Nombre de tours de poule d'une association phase/jour (null = automatique). P10. */
export class ModifierToursPhaseJourDto {
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(NB_TOURS_MAX)
  nbTours: number | null;
}
