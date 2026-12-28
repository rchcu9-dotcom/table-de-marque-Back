import type { GardienMitraillette } from '../services/mitraillette';

export const CHALLENGE_MITRAILLETTE_READER = Symbol(
  'CHALLENGE_MITRAILLETTE_READER',
);

export type EtatMitraillettePublic = {
  gardiens: (GardienMitraillette & { equipeNom: string })[];
  penaliteButS: number;
};

/** Lecture publique de la mitraillette (Arch A5). Ne lève jamais. */
export abstract class ChallengeMitrailletteReader {
  /** null sans édition active, ou si la table challenge_saisies manque. */
  abstract lireEtat(): Promise<EtatMitraillettePublic | null>;
}
