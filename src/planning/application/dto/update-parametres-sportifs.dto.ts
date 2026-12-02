import {
  IsBoolean,
  Max,
  Min,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsArray,
  IsString,
} from 'class-validator';
import { FormatPhaseFinale } from '../../domain/enums/format-phase-finale.enum';

const FORMATS_PHASE_FINALE = Object.values(FormatPhaseFinale);

export class UpdateParametresSportifsDto {
  @IsOptional()
  @IsInt()
  dureeSurfacageMin?: number;

  @IsOptional()
  @IsInt()
  dureeMatchPouleMin?: number;

  @IsOptional()
  @IsInt()
  dureeMatchFinalMin?: number;

  @IsOptional()
  @IsInt()
  dureeInterMatchMin?: number | null;

  @IsOptional()
  @IsObject()
  delaiMinActivite?: Record<string, Record<string, number>> | null;

  @IsOptional()
  @IsInt()
  nbPatinoires?: number | null;

  @IsOptional()
  @IsInt()
  nbPoules?: number | null;

  @IsOptional()
  @IsInt()
  nbEquipesParPoule?: number | null;

  @IsOptional()
  @IsInt()
  nbEquipesQualifieesParPoule?: number | null;

  @IsOptional()
  @IsIn(FORMATS_PHASE_FINALE)
  formatPhaseFinale?: FormatPhaseFinale | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  reglesTieBreak?: string[] | null;

  /**
   * Durée par défaut (s) par code de type de pénalité, pour l'édition. Codes connus et
   * valeurs de 30 à 1200 par pas de 30 : vérifiés par le cas d'usage (400 sinon).
   */
  @IsOptional()
  @IsObject()
  dureesPenaliteSecondes?: Record<string, number>;

  /** Surfaçage après chaque bloc de N matchs (null = après chaque match). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  surfacageTousLesNMatchs?: number | null;

  /** Surfaçage forcé juste avant la finale (dernier match de la dernière phase). */
  @IsOptional()
  @IsBoolean()
  surfacageAvantFinale?: boolean;

  /** Délai (min) entre le dernier match d'une poule et le premier match qui en dépend (null = 0). */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  delaiClotureClassementMin?: number | null;
}
