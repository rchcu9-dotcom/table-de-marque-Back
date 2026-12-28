import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type {
  CourseFinale,
  DisciplineFinale,
  RefCourse,
  TourFinale,
} from '@/domain/challenge/services/finales-vitesse';

export type CoureurDto = {
  taJoueurId: number;
  numero: number;
  prenom: string;
  nom: string;
  taEquipeId: number;
  equipeNom: string;
  rangJ1: number;
  tempsJ1Ms: number;
};

export type CourseFinaleDto = Omit<CourseFinale, 'partants' | 'valideeLe'> & {
  /** Dans l'ordre des couloirs. */
  partants: CoureurDto[];
  valideeLe: string | null;
  /** Courses validées remises en attente par « Rouvrir ». */
  dependantesValidees: RefCourse[];
};

export type FinalesVitesseDto = {
  discipline: DisciplineFinale;
  saisieOuverte: boolean;
  /** Faux : tirage calculé en direct depuis le J1 (aucune course validée). */
  fige: boolean;
  figeLe: string | null;
  /** `quart` : course du premier tour (la demie pour un gardien). */
  qualifies: (CoureurDto & { quart: number })[];
  /** Gardiens : `QF` reste vide (0 course). */
  tours: Record<
    TourFinale,
    { courses: CourseFinaleDto[]; validees: number; total: number }
  >;
  prochaineCourse: RefCourse | null;
  classementFinal:
    | (CoureurDto & { place: number | null; abandon: boolean })[]
    | null;
  anomalies: {
    /** Équipes sans leur compte de qualifiés, 2 joueurs ou 1 gardien (temps J1 manquants). */
    equipesIncompletes: {
      taEquipeId: number;
      nom: string;
      tempsSaisis: number;
    }[];
  };
};

export class ArriveeDto {
  @IsInt()
  taJoueurId!: number;

  /** null si abandon, ou si le couloir n'est pas renseigné (refus 422 métier). */
  @ValidateIf((a: ArriveeDto) => a.place !== null)
  @IsInt()
  @Min(1)
  @Max(4)
  place!: number | null;

  @IsBoolean()
  abandon!: boolean;
}

export class ValiderCourseDto {
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => ArriveeDto)
  arrivees!: ArriveeDto[];
}
