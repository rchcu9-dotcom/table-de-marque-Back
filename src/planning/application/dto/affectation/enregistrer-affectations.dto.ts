import { Type } from 'class-transformer';
import { IsArray, IsInt, Min, ValidateNested } from 'class-validator';
import { AffecterEquipePlaceDto } from './affecter-equipe-place.dto';

export class AffectationItemDto extends AffecterEquipePlaceDto {
  @IsInt()
  @Min(1)
  @Type(() => Number)
  placeId: number;
}

/** Remplacement complet du tirage de la Phase 1 (places non listées = libérées). */
export class EnregistrerAffectationsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AffectationItemDto)
  affectations: AffectationItemDto[];
}
