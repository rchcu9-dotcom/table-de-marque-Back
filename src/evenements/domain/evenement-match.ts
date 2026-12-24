/** Événements « directs » : leur heure réelle est celle du geste de l'opérateur. */
export type TypeDirect =
  | 'MATCH_ANNONCE'
  | 'CHRONO_DEMARRE'
  | 'CHRONO_ARRETE'
  | 'CHRONO_CORRIGE'
  | 'MATCH_TERMINE'
  | 'RESULTAT_VALIDE'
  | 'RESULTAT_ROUVERT';
export type TypeBut = 'BUT_AJOUTE' | 'BUT_MODIFIE' | 'BUT_SUPPRIME';
export type TypePenalite =
  | 'PENALITE_AJOUTEE'
  | 'PENALITE_MODIFIEE'
  | 'PENALITE_SUPPRIMEE';

/**
 * DIRECT : geste de l'opérateur. CHRONO : calculée depuis l'historique du chrono.
 * SAISIE : à défaut, heure d'enregistrement (inutilisable pour couper une vidéo).
 */
export type Precision = 'DIRECT' | 'CHRONO' | 'SAISIE';

export type ScoreEvenement = { equipe1: number; equipe2: number };

export type NouvelEvenement = {
  numMatch: number;
  /** Score après l'événement. */
  score: ScoreEvenement;
} & (
  | { type: TypeDirect; survenuAt: Date; tempsJeuSecondes: number | null }
  | {
      type: TypeBut;
      but: {
        id: number;
        equipeId: number;
        buteurId: number;
        assistIds: number[];
        tempsJeuSecondes: number;
      };
    }
  | {
      type: TypePenalite;
      penalite: {
        id: number;
        equipeId: number;
        joueurId: number;
        typePenaliteCode: string;
        dureeSecondes: number;
        tempsJeuSecondes: number;
      };
    }
);

/** Objet `action` public. Mineurs (U11) : jamais de nom ni d'identifiant de joueur. */
export type ActionV1 = {
  /** Relie ajout, corrections et suppression d'un même but ou d'une même pénalité. */
  ref: string;
  equipeId: number;
  numeroJoueur: number | null;
  /** Buts seulement ; [] sans passeur. */
  numerosAssists?: number[];
  /** Pénalités seulement. */
  typePenaliteCode?: string;
  dureeSecondes?: number;
};

export type StatutEnvoi = 'EN_ATTENTE' | 'ENVOYE' | 'ECHEC';

/** Ligne de `match_evenements` utile à la lecture et à l'envoi. */
export type LigneEvenement = {
  id: number;
  numMatch: number;
  type: string;
  survenuAt: Date;
  precisionHeure: string;
  enregistreAt: Date;
  tempsJeuSecondes: number | null;
  score1: number;
  score2: number;
  actionJson: string | null;
  envoiTentatives: number;
  envoiProchaineAt: Date | null;
};

/** Écrit dans la transaction à laquelle il est lié (cf. JournalEvenementsFactory). */
export interface JournalEvenements {
  enregistrer(evenement: NouvelEvenement): Promise<void>;
}
