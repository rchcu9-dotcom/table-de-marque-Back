import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

export class ProposerAffectationsDto {
  /** Graine du tirage (défaut : editionId) — même graine, même proposition. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  graine?: number;

  /** Têtes de série : equipeRefId ordonnés par rang de l'édition précédente (1er en tête). */
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Type(() => Number)
  tetesDeSerie?: number[];

  /** Garde les places déjà affectées telles quelles (défaut : true). */
  @IsOptional()
  @IsBoolean()
  conserverAffectationsExistantes?: boolean;
}
