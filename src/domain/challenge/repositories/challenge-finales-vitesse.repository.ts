import type {
  CandidatJ1,
  CreneauChallengeJour,
  DisciplineFinale,
  Qualifie,
  ResultatCourse,
} from '../services/finales-vitesse';

export const CHALLENGE_FINALES_VITESSE_READER = Symbol(
  'CHALLENGE_FINALES_VITESSE_READER',
);

export type EtatFinalesVitesse = {
  editionId: number;
  /** Joueurs de champ ou gardiens (selon la discipline) dont la vitesse J1 est saisie. */
  candidats: CandidatJ1[];
  /** taEquipeId → nom de l'équipe. */
  equipes: Map<number, string>;
  /** Tirage figé ; [] tant qu'aucune course n'est validée. */
  tirage: Qualifie[];
  resultats: ResultatCourse[];
};

/** Lecture publique des finales vitesse (Arch A5). Ne lève jamais. */
export abstract class ChallengeFinalesVitesseReader {
  /**
   * null si les tables manquent, sans édition active, ou s'il n'y a ni tirage
   * ni candidat J1 : l'appelant se replie sur ta_joueurs.QF/DF/F/V (joueurs,
   * discipline par défaut) ou GARDIEN_DF/F/V.
   */
  abstract lireEtat(
    discipline?: DisciplineFinale,
  ): Promise<EtatFinalesVitesse | null>;

  /** Créneaux d'activité « challenge » de l'édition active ; [] si erreur. */
  abstract lireCreneauxChallenge(): Promise<CreneauChallengeJour[]>;
}
