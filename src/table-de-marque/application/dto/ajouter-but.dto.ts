import { IsInt, IsOptional, IsPositive, Min } from 'class-validator';

export class AjouterButDto {
  @IsInt()
  @IsPositive()
  equipeId: number;

  @IsInt()
  @IsPositive()
  buteurId: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  assist1Id?: number | null;

  @IsOptional()
  @IsInt()
  @IsPositive()
  assist2Id?: number | null;

  /** Temps de jeu (s) ; la borne haute (temps réglementaire) est contrôlée par ControleSaisieService. */
  @IsInt()
  @Min(0)
  tempsJeuSecondes: number;
}
