import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Min,
} from 'class-validator';

export class AjouterPenaliteDto {
  @IsInt()
  @IsPositive()
  equipeId: number;

  @IsInt()
  @IsPositive()
  joueurId: number;

  @IsString()
  @IsNotEmpty()
  typePenaliteCode: string;

  /**
   * Durée en secondes (30 à 1200, pas de 30 : contrôlé par ControleSaisieService).
   * Absente : durée par défaut du type pour l'édition active.
   */
  @IsOptional()
  @IsInt()
  dureeSecondes?: number;

  @IsInt()
  @Min(0)
  tempsJeuDebut: number;
}
