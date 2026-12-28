import { IsIn, IsInt } from 'class-validator';
import { SOURCES_TEMPS, type SourceTemps } from '../../domain/atelier-saisie';

export class EnregistrerTempsDto {
  /** Temps en millisecondes (les bornes par atelier sont contrôlées par le use case). */
  @IsInt()
  tempsMs: number;

  @IsIn(SOURCES_TEMPS as SourceTemps[])
  source: SourceTemps;
}
