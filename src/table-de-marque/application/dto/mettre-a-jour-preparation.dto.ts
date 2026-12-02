import { IsBoolean, IsOptional } from 'class-validator';

/**
 * Mise à jour partielle de la préparation d'un match. Au moins un champ requis
 * (contrôlé dans le use case).
 * - equipeNAppelee: true  → appelle l'équipe (heure fixée par le serveur,
 *   conservée si l'équipe est déjà appelée) ;
 * - equipeNAppelee: false → annule l'appel.
 */
export class MettreAJourPreparationDto {
  @IsOptional()
  @IsBoolean()
  equipe1Appelee?: boolean;

  @IsOptional()
  @IsBoolean()
  equipe2Appelee?: boolean;

  @IsOptional()
  @IsBoolean()
  feuillesVerifiees?: boolean;

  @IsOptional()
  @IsBoolean()
  arbitresPresents?: boolean;
}
