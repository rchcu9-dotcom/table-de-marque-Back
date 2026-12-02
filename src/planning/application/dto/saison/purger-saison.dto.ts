import { Equals, IsString } from 'class-validator';

/** Saisie explicite exigée avant la purge des tables de la saison sortante (B7). */
export class PurgerSaisonDto {
  @IsString()
  @Equals('PURGER', { message: 'Saisissez « PURGER » pour confirmer la purge' })
  confirmation!: string;
}
