import { IsBoolean, IsNumber } from 'class-validator';
import type { FileMitraillette } from '@/domain/challenge/services/mitraillette';

type IdentiteGardienDto = {
  taJoueurId: number;
  numero: number;
  prenom: string;
  nom: string;
  taEquipeId: number;
  equipeNom: string;
  /** null : gammes non saisies au J1. */
  tempsGammesMs: number | null;
};

export type GardienMitrailletteDto = IdentiteGardienDto & {
  statut: 'A_PASSER' | 'ABSENT' | 'SAISI';
  buts: number | null;
};

export type ClasseMitrailletteDto = IdentiteGardienDto & {
  rang: number;
  buts: number;
  resultatMs: number;
};

export type MitrailletteDto = {
  editionId: number;
  saisieOuverte: boolean;
  penaliteButS: number;
  /** Dans l'ordre de passage (inverse du classement des gammes). */
  gardiens: GardienMitrailletteDto[];
  file: FileMitraillette;
  classement: ClasseMitrailletteDto[];
};

export class EnregistrerMitrailletteDto {
  /** Bornes et entier contrôlés par le domaine (422 BUTS_INVALIDES). */
  @IsNumber()
  buts!: number;
}

export class PresenceMitrailletteDto {
  /** true : absent ; false : « Le faire passer ». */
  @IsBoolean()
  absent!: boolean;
}
