import { VolumesEquipes } from '../../../domain/saison/bascule-saison.entity';

/** Résultat d'une synchronisation des ta_equipes (B8) et de la résolution des slots (B9). */
export type SynchroEquipesResultDto = {
  editionId: number;
  basculeId: number | null;
  volumes: VolumesEquipes;
  nbSlotsResolus: number;
};
