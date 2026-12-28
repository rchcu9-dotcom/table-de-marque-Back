import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { PENALITE_MAX_S, PENALITE_MIN_S } from '../../domain/atelier-saisie';

export class ParametresChallengeDto {
  /** Glisse & crosse : secondes ajoutées par porte manquée. */
  @IsOptional()
  @IsInt()
  @Min(PENALITE_MIN_S)
  @Max(PENALITE_MAX_S)
  penalitePorteS?: number;

  /** Mitraillette gardien (feature 4) : secondes par but encaissé. */
  @IsOptional()
  @IsInt()
  @Min(PENALITE_MIN_S)
  @Max(PENALITE_MAX_S)
  penaliteButS?: number;
}
