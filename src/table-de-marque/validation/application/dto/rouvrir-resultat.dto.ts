import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { MOTIF_MAX, MOTIF_MIN } from '../../domain/resultat-match';

export class RouvrirResultatDto {
  /** Motif de la réouverture (journal d'audit) : 5 caractères au moins. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(MOTIF_MIN, {
    message: `Motif obligatoire : ${MOTIF_MIN} caractères au moins.`,
  })
  @MaxLength(MOTIF_MAX)
  motif: string;
}
