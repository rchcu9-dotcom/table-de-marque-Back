import { serpentin } from './serpentin';

/**
 * Formats des finales vitesse du J2 (lot « Saisie du challenge ») : joueurs
 * (feature 3) et gardiens (feature 4), décrits par une `DefinitionFinales`.
 * Architecture : docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.track.md (Arch A2)
 * et docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.track.md (Arch A2).
 */
export type TourFinale = 'QF' | 'DF' | 'F';

export const TOURS: readonly TourFinale[] = ['QF', 'DF', 'F'];

export type FormatTour = {
  /** Nombre de courses du tour. */
  courses: number;
  /** Nombre maximal de coureurs par course. */
  taille: number;
  /** Nombre de qualifiés par course (0 : finale, classement 1 à n). */
  qualifies: number;
};

export const FORMAT_VITESSE_JOUEURS: Record<TourFinale, FormatTour> = {
  QF: { courses: 8, taille: 3, qualifies: 1 },
  DF: { courses: 2, taille: 4, qualifies: 2 },
  F: { courses: 1, taille: 4, qualifies: 0 },
};

export const QUALIFIES_PAR_EQUIPE = 2;
export const NB_QUALIFIES = 24;
/** En dessous, chaque quart n'aurait pas au moins un partant. */
export const QUALIFIES_MIN = FORMAT_VITESSE_JOUEURS.QF.courses;

/**
 * Rang J1 du 3e coureur de chaque quart (index = quart − 1).
 * Lecture retenue : les plus forts du milieu vont avec les meilleurs (Q1 = 1, 9, 24).
 * Seul point à changer si Lionel retient l'autre lecture (12, 13, 11, 14, 10, 15, 9, 16).
 */
export const TROISIEME_COUREUR_PAR_QUART: readonly number[] = [
  9, 10, 11, 12, 13, 14, 15, 16,
];

/** Colonne `discipline` des tables challenge_finales_*. */
export const DISCIPLINE_VITESSE_JOUEURS = 'vitesse_joueurs';
export const DISCIPLINE_VITESSE_GARDIENS = 'vitesse_gardiens';
export type DisciplineFinale =
  | typeof DISCIPLINE_VITESSE_JOUEURS
  | typeof DISCIPLINE_VITESSE_GARDIENS;

/** Atelier de la trace challenge_saisies pour une validation de course. */
export const ATELIER_TRACE_FINALE = 'vitesse_finale';
export const ATELIER_TRACE_FINALE_GARDIENS = 'vitesse_finale_gardiens';

export type DefinitionFinales = {
  discipline: DisciplineFinale;
  /** Distinct par discipline : une réouverture n'annule que ses propres traces. */
  atelierTrace: string;
  /** Tours courus, dans l'ordre ; le premier est composé depuis le J1. */
  tours: readonly TourFinale[];
  format: Record<TourFinale, FormatTour>;
  qualifiesParEquipe: number;
  nbQualifies: number;
  /** En dessous, une course du premier tour n'aurait aucun partant. */
  qualifiesMin: number;
  /** Rangs J1 des coureurs d'une course du premier tour, par couloir. */
  rangsCourseInitiale: (numero: number) => number[];
};

export const FINALES_JOUEURS: DefinitionFinales = {
  discipline: DISCIPLINE_VITESSE_JOUEURS,
  atelierTrace: ATELIER_TRACE_FINALE,
  tours: TOURS,
  format: FORMAT_VITESSE_JOUEURS,
  qualifiesParEquipe: QUALIFIES_PAR_EQUIPE,
  nbQualifies: NB_QUALIFIES,
  qualifiesMin: QUALIFIES_MIN,
  rangsCourseInitiale: (quart) => [
    quart,
    TROISIEME_COUREUR_PAR_QUART[quart - 1],
    NB_QUALIFIES + 1 - quart,
  ],
};

const NB_GARDIENS_QUALIFIES = 12;
const NB_DEMIES_GARDIENS = 4;
const RANGS_DEMIES_GARDIENS = serpentin(
  Array.from({ length: NB_GARDIENS_QUALIFIES }, (_, i) => i + 1),
  NB_DEMIES_GARDIENS,
);

/** Gardiens : le meilleur de chaque équipe, 4 demies de 3 (1 passe), finale à 4. */
export const FINALES_GARDIENS: DefinitionFinales = {
  discipline: DISCIPLINE_VITESSE_GARDIENS,
  atelierTrace: ATELIER_TRACE_FINALE_GARDIENS,
  tours: ['DF', 'F'],
  format: {
    QF: { courses: 0, taille: 0, qualifies: 0 },
    DF: { courses: NB_DEMIES_GARDIENS, taille: 3, qualifies: 1 },
    F: { courses: 1, taille: 4, qualifies: 0 },
  },
  qualifiesParEquipe: 1,
  nbQualifies: NB_GARDIENS_QUALIFIES,
  qualifiesMin: NB_DEMIES_GARDIENS,
  rangsCourseInitiale: (demie) => RANGS_DEMIES_GARDIENS[demie - 1],
};

export function definitionFinales(
  discipline: DisciplineFinale,
): DefinitionFinales {
  return discipline === DISCIPLINE_VITESSE_GARDIENS
    ? FINALES_GARDIENS
    : FINALES_JOUEURS;
}

/** Trace d'une arrivée de finale : se corrige par « Rouvrir la course ». */
export function estAtelierTraceFinale(atelier: string): boolean {
  return (
    atelier === ATELIER_TRACE_FINALE ||
    atelier === ATELIER_TRACE_FINALE_GARDIENS
  );
}

export const LIBELLE_TOUR: Record<TourFinale, string> = {
  QF: 'Quarts de finale',
  DF: 'Demi-finales',
  F: 'Finale',
};

export function estTourFinale(v: unknown): v is TourFinale {
  return v === 'QF' || v === 'DF' || v === 'F';
}
