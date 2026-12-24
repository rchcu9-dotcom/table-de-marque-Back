import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Borne d'un INTEGER signé : au-delà, la base refuserait la valeur (500 au lieu de 400). */
const INT_MAX = 2_147_483_647;
export const LIMITE_DEFAUT = 100;
export const LIMITE_MAX = 500;

export class LireEvenementsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(INT_MAX)
  numMatch?: number;

  /** Curseur : seulement les événements d'id supérieur. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(INT_MAX)
  apres?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LIMITE_MAX)
  limite?: number;
}
