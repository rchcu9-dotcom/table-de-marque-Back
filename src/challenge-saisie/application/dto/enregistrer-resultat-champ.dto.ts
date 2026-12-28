import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
} from 'class-validator';
import {
  SOURCES_TEMPS,
  TIR_VALEURS,
  type SourceTemps,
} from '../../domain/atelier-saisie';

/**
 * Résultat d'un atelier de champ. Les champs attendus dépendent de l'atelier
 * (vitesse : tempsMs ; tir : tirs ; glisse : tempsMs + portes) : la cohérence
 * et les bornes sont contrôlées par le use case (422 avec code métier).
 */
export class EnregistrerResultatChampDto {
  @IsOptional()
  @IsInt()
  tempsMs?: number;

  @IsOptional()
  @IsIn(SOURCES_TEMPS as SourceTemps[])
  source?: SourceTemps;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsIn([...TIR_VALEURS], { each: true })
  tirs?: number[];

  @IsOptional()
  @IsInt()
  portes?: number;
}
