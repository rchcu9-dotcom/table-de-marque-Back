import type { GardienMitraillette } from '@/domain/challenge/services/mitraillette';

export const CHALLENGE_MITRAILLETTE_REPOSITORY = Symbol(
  'CHALLENGE_MITRAILLETTE_REPOSITORY',
);

export type GardienMitrailletteEquipe = GardienMitraillette & {
  equipeNom: string;
};

/** Mitraillette du J2 : la trace challenge_saisies fait foi (Arch A1). */
export abstract class ChallengeMitrailletteRepository {
  /** Tous les gardiens de ta_joueurs, avec leur état à la mitraillette. */
  abstract listerGardiens(
    editionId: number,
  ): Promise<GardienMitrailletteEquipe[]>;

  /**
   * Une transaction : UPDATE ta_joueurs.GARDIEN_NB_BUT (copie) + INSERT trace
   * RESULTAT avec details = { buts, avant }.
   */
  abstract enregistrerButs(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    buts: number;
    saisiPar: number;
  }): Promise<{ saisieId: number }>;
}
