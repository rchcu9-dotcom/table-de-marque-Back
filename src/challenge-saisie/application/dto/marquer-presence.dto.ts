import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import {
  ATELIERS_SAISIE_GARDIEN,
  type AtelierSaisieGardien,
} from '../../domain/atelier-saisie';

export class MarquerPresenceDto {
  /** true : absent ; false : « Le faire passer ». */
  @IsBoolean()
  absent: boolean;

  /** Absent : toute la fiche gardien (ateliers non saisis uniquement). */
  @IsOptional()
  @IsIn([...ATELIERS_SAISIE_GARDIEN])
  atelier?: AtelierSaisieGardien;
}
