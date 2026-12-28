import type {
  AtelierSaisie,
  AtelierSaisieGardien,
  NatureSaisie,
  ResultatChamp,
} from '../atelier-saisie';
import type { DerniereSaisie } from '../fiche-gardien';

export const CHALLENGE_SAISIE_REPOSITORY = Symbol(
  'CHALLENGE_SAISIE_REPOSITORY',
);

export type JoueurTa = {
  id: number;
  equipeId: number;
  numero: number;
  position: string;
  nom: string;
  prenom: string;
  gardienTimeAtelier: number;
  gardienTimeVitesse: number;
  /** Colonnes de champ (feature 1). */
  timeVitesse: number;
  timeSlalom: number;
  nbPortes: number;
  tir1: number | null;
  tir2: number | null;
  tir3: number | null;
};

export type EquipeChallenge = {
  taEquipeId: number;
  nom: string;
  /** Heure du créneau challenge (legacy `ta_classement.CHALLENGE_SAMEDI`), ISO. */
  challengeA: string | null;
  nbGardiens: number;
};

/** Clé `${taJoueurId}:${atelier}`. */
export type DernieresSaisies = Map<string, DerniereSaisie>;

export const cleSaisie = (taJoueurId: number, atelier: AtelierSaisie): string =>
  `${taJoueurId}:${atelier}`;

/** Ligne de trace lue pour une annulation. */
export type SaisieTrace = {
  id: number;
  editionId: number;
  taJoueurId: number;
  taEquipeId: number;
  atelier: AtelierSaisie;
  nature: NatureSaisie;
  saisiLe: Date;
  /** Temps saisi (null pour le tir et les traces de présence). */
  tempsMs: number | null;
  /** details_json désérialisé (dont l'instantané `avant` des colonnes ta_joueurs). */
  details: Record<string, unknown> | null;
};

export type ParametresChallenge = {
  penalitePorteS: number;
  penaliteButS: number;
};

export type EtatPassageEquipe = {
  appeleeA: Date | null;
  termineeA: Date | null;
};

export abstract class ChallengeSaisieRepository {
  /** Vrai si la table `challenge_saisies` existe (migration appliquée). */
  abstract tableDisponible(): Promise<boolean>;

  abstract editionActive(): Promise<{ id: number; etape: string } | null>;

  abstract listerEquipes(): Promise<EquipeChallenge[]>;

  abstract lireEquipe(
    taEquipeId: number,
  ): Promise<{ id: number; nom: string } | null>;

  abstract lireJoueur(taJoueurId: number): Promise<JoueurTa | null>;

  abstract listerJoueursEquipe(taEquipeId: number): Promise<JoueurTa[]>;

  /** Dernière saisie non annulée par (joueur, atelier), pour les joueurs donnés. */
  abstract dernieresSaisies(
    editionId: number,
    taJoueurIds: number[],
  ): Promise<DernieresSaisies>;

  /** Une transaction : UPDATE ta_joueurs (colonnes de l'atelier) + INSERT trace RESULTAT. */
  abstract enregistrerResultatGardien(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    atelier: AtelierSaisieGardien;
    tempsMs: number;
    details: Record<string, unknown>;
    saisiPar: number;
  }): Promise<{ saisieId: number }>;

  /** INSERT d'une trace ABSENT ou PRESENT par atelier (aucun temps n'est effacé). */
  abstract enregistrerPresence(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    ateliers: AtelierSaisie[];
    absent: boolean;
    saisiPar: number;
  }): Promise<void>;

  // ===== Feature 1 : ateliers de champ, passages, annulation, paramètres =====

  /** Vrai si la table `challenge_passages` existe (migration 20261226000000). */
  abstract passagesDisponibles(): Promise<boolean>;

  /** Vrai si les colonnes de pénalité d'insc_editions existent (même migration). */
  abstract parametresDisponibles(): Promise<boolean>;

  /** Dernier RESULTAT non annulé du même (joueur, atelier) avant cette saisie. */
  abstract resultatPrecedent(saisie: SaisieTrace): Promise<SaisieTrace | null>;

  /**
   * Une transaction : lecture des colonnes `avant`, UPDATE ta_joueurs (colonnes de
   * l'atelier) + INSERT trace RESULTAT avec details = { ...details, avant }.
   */
  abstract enregistrerResultatChamp(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    resultat: ResultatChamp;
    saisiPar: number;
  }): Promise<{ saisieId: number }>;

  abstract lireSaisie(saisieId: number): Promise<SaisieTrace | null>;

  /** Vrai si une ligne ANNULATION vise cette saisie. */
  abstract estAnnulee(saisieId: number): Promise<boolean>;

  /**
   * Une transaction : UPDATE éventuel de ta_joueurs (restauration de l'instantané
   * `avant`) + INSERT d'une ligne ANNULATION (annule_id).
   */
  abstract annulerSaisie(cmd: {
    saisie: SaisieTrace;
    restaurer: Record<string, unknown> | null;
    saisiPar: number;
  }): Promise<void>;

  abstract lirePassages(
    editionId: number,
  ): Promise<Map<number, EtatPassageEquipe>>;

  /**
   * Upsert de challenge_passages.appelee_at (la première date d'appel est conservée).
   * Vrai si l'appel est nouveau, faux si l'équipe était déjà appelée.
   */
  abstract appelerEquipe(
    editionId: number,
    taEquipeId: number,
    par: number,
  ): Promise<boolean>;

  /** Upsert de challenge_passages.terminee_at. */
  abstract terminerPassage(
    editionId: number,
    taEquipeId: number,
    par: number,
  ): Promise<void>;

  /** Pénalités de l'édition (NULL, colonnes absentes → 5 s). */
  abstract lireParametres(editionId: number): Promise<ParametresChallenge>;

  abstract ecrireParametres(
    editionId: number,
    p: Partial<ParametresChallenge>,
  ): Promise<ParametresChallenge>;

  abstract editionExiste(editionId: number): Promise<boolean>;
}
