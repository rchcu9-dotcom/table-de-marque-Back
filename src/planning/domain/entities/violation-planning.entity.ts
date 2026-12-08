/**
 * Violation du planning sous forme structurée (spec planning-violations-3,
 * S1) : renvoyée à côté du texte (`SimulationResult.violationsDetail`) pour
 * que l'écran puisse regrouper, filtrer et relier chaque violation aux barres
 * du Gantt. Le `message` est le texte de la feature 2, identique à l'entrée
 * de même rang dans `SimulationResult.violations`.
 */

export type ViolationType =
  | 'DELAI'
  | 'CHEVAUCHEMENT'
  | 'HORS_HORAIRES'
  | 'PATINOIRE'
  | 'DEPENDANCE'
  | 'EQUIPES_FICTIVES'
  /**
   * Créneau d'activité d'une équipe connue qu'un match encore à placeholder peut
   * chevaucher selon son classement (spec planning-repas-j2-conflits-phases-finales R1).
   */
  | 'CONFLIT_POSSIBLE';

export type ViolationGravite = 'bloquante' | 'avertissement';

/**
 * Gravité d'affichage. La confirmation n'en dépend pas : seul le garde-fou
 * des équipes fictives la bloque (decisions.json).
 */
export const GRAVITE_PAR_TYPE: Readonly<
  Record<ViolationType, ViolationGravite>
> = {
  CHEVAUCHEMENT: 'bloquante',
  PATINOIRE: 'bloquante',
  DEPENDANCE: 'bloquante',
  EQUIPES_FICTIVES: 'bloquante',
  DELAI: 'avertissement',
  HORS_HORAIRES: 'avertissement',
  CONFLIT_POSSIBLE: 'avertissement',
};

/** Élément du planning concerné par une violation (S3). */
export type ElementPlanning =
  | {
      kind: 'match';
      numMatch: number;
      debut: Date;
      fin: Date;
      patinoire: number | null;
    }
  | {
      kind: 'activite';
      activiteId: number;
      label: string;
      creneauId: number;
      /** Équipe dont c'est le créneau : désigne la barre à surligner. */
      equipeRef: string;
      debut: Date;
      fin: Date;
    }
  | {
      kind: 'surfacage';
      jour: number;
      patinoire: number;
      debut: Date;
      fin: Date;
    };

export type ViolationPlanning = {
  /** Stable pour une même violation (S5) : type, équipe et clés des éléments. */
  id: string;
  type: ViolationType;
  gravite: ViolationGravite;
  jour: number | null;
  equipe: { ref: string; nom: string } | null;
  /** Ordre chronologique. */
  elements: ElementPlanning[];
  /** Durées en minutes (S4), `null` si sans objet pour ce type. */
  exigeMin: number | null;
  constateMin: number | null;
  manqueMin: number | null;
  message: string;
};
