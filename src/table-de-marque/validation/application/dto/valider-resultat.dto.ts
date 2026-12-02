import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
} from 'class-validator';
import { INITIALES_REGEX } from '../../domain/resultat-match';

export class ValiderResultatDto {
  /** Initiales de l'arbitre (2 à 4 lettres), normalisées en majuscules. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Matches(INITIALES_REGEX, {
    message: "Initiales de l'arbitre : 2 à 4 lettres.",
  })
  initiales: string;

  /** Vainqueur aux tirs au but : seulement pour un match à élimination terminé à égalité. */
  @IsOptional()
  @IsInt()
  @IsPositive()
  vainqueurTabEquipeId?: number | null;
}
