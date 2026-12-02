import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/** « N créneaux à partir de <instant ISO> » (architecture G1, G3). */
export class PlageGrilleDto {
  @IsDateString()
  debut!: string;

  @IsInt()
  @Min(1)
  @Max(200)
  nbCreneaux!: number;
}

/**
 * Génération d'une grille de créneaux pour une activité et un jour (G4).
 * Sans `plages`, `heureDebut` est obligatoire (une plage de `nbCreneaux`).
 * Les paramètres absents prennent la valeur de l'activité ou de l'édition.
 */
export class GenererGrilleCreneauxDto {
  @IsInt()
  activiteId!: number;

  @IsInt()
  jourId!: number;

  @IsOptional()
  @IsDateString()
  heureDebut?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  nbCreneaux?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PlageGrilleDto)
  plages?: PlageGrilleDto[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  capacite?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  decalageMin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600)
  dureeMin?: number;

  @IsOptional()
  @IsBoolean()
  remplacerLibres?: boolean;
}
