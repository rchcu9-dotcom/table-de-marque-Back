import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/**
 * Affectation d'une place : `equipeRefId` XOR `equipeLibelle`. Les deux
 * absents = libérer la place. Le XOR est vérifié par
 * AffectationValidationService (400 si les deux sont fournis).
 */
export class AffecterEquipePlaceDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  equipeRefId?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  equipeLibelle?: string | null;
}
