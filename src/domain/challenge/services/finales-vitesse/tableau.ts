import {
  FINALES_JOUEURS,
  type DefinitionFinales,
  type TourFinale,
} from './format';
import { serpentin } from './serpentin';
import { ordreArrivee, type Arrivee } from './arrivees';
import type { ClasseJ1, Qualifie } from './qualification';

export type ResultatCourse = {
  tour: TourFinale;
  numero: number;
  arrivees: Arrivee[];
  valideeLe: Date;
};

export type StatutCourse = 'EN_ATTENTE' | 'A_COURIR' | 'VALIDEE';

export type RefCourse = { tour: TourFinale; numero: number };

export type CourseFinale = RefCourse & {
  statut: StatutCourse;
  /** taJoueurId dans l'ordre des couloirs (couloir 1 = meilleur rang J1) ; [] si EN_ATTENTE. */
  partants: number[];
  /** Arrivées (ordre d'arrivée, abandons à la fin) si VALIDEE. */
  arrivees: Arrivee[] | null;
  /** Qualifiés pour le tour suivant si VALIDEE (finale : arrivants dans l'ordre). */
  qualifies: number[];
  valideeLe: Date | null;
};

export type TourTableau = {
  courses: CourseFinale[];
  validees: number;
  total: number;
};

export type TableauFinales = {
  qualifies: Qualifie[];
  tours: Record<TourFinale, TourTableau>;
  prochaineCourse: RefCourse | null;
  classementFinal: Arrivee[] | null;
  vainqueur: number | null;
};

export const cleCourse = (tour: TourFinale, numero: number): string =>
  `${tour}${numero}`;

/**
 * Serpentin sur 2 courses : triés par rang J1 (s1..s8),
 * course 1 = s1, s4, s5, s8 ; course 2 = s2, s3, s6, s7.
 * Chaque course est rendue dans l'ordre des couloirs (rang J1 croissant).
 */
export function composerDemies(
  vainqueurs: Pick<ClasseJ1, 'taJoueurId' | 'rangJ1'>[],
): [number[], number[]] {
  const tries = [...vainqueurs].sort((a, b) => a.rangJ1 - b.rangJ1);
  return serpentin(
    tries.map((v) => v.taJoueurId),
    2,
  ) as [number[], number[]];
}

/** Courses à remettre en attente quand on rouvre `tour`/`numero`. */
export function coursesDependantes(
  tour: TourFinale,
  numero: number,
  def: DefinitionFinales = FINALES_JOUEURS,
): RefCourse[] {
  void numero; // toute course nourrit le serpentin du tour suivant
  return def.tours.slice(def.tours.indexOf(tour) + 1).flatMap((t) =>
    Array.from({ length: def.format[t].courses }, (_, i) => ({
      tour: t,
      numero: i + 1,
    })),
  );
}

function memesCoureurs(partants: number[], arrivees: Arrivee[]): boolean {
  if (partants.length !== arrivees.length) return false;
  const ids = new Set(arrivees.map((a) => a.taJoueurId));
  return partants.every((id) => ids.has(id));
}

/**
 * État complet des finales, déduit du tirage (figé ou calculé) et des
 * arrivées validées. Un tour reste EN_ATTENTE tant que toutes les courses du
 * précédent ne sont pas validées ; ses partants sont alors répartis en
 * serpentin selon leur rang J1. Un tour hors format reste vide (quarts des gardiens).
 * Un résultat dont les coureurs ne correspondent pas aux partants est ignoré.
 */
export function construireTableau(
  tirage: Qualifie[],
  resultats: ResultatCourse[],
  def: DefinitionFinales = FINALES_JOUEURS,
): TableauFinales {
  const rangDe = new Map(tirage.map((q) => [q.taJoueurId, q.rangJ1]));
  const parRang = (ids: number[]) =>
    [...ids].sort(
      (a, b) =>
        (rangDe.get(a) ?? Number.MAX_SAFE_INTEGER) -
        (rangDe.get(b) ?? Number.MAX_SAFE_INTEGER),
    );
  const resultatDe = new Map(
    resultats.map((r) => [cleCourse(r.tour, r.numero), r]),
  );

  const course = (
    tour: TourFinale,
    numero: number,
    partants: number[] | null,
  ): CourseFinale => {
    if (partants === null || partants.length === 0) {
      return {
        tour,
        numero,
        statut: 'EN_ATTENTE',
        partants: [],
        arrivees: null,
        qualifies: [],
        valideeLe: null,
      };
    }
    const lanes = parRang(partants);
    const r = resultatDe.get(cleCourse(tour, numero));
    if (!r || !memesCoureurs(lanes, r.arrivees)) {
      return {
        tour,
        numero,
        statut: 'A_COURIR',
        partants: lanes,
        arrivees: null,
        qualifies: [],
        valideeLe: null,
      };
    }
    const ordre = ordreArrivee(r.arrivees);
    const arrivants = ordre.filter((a) => !a.abandon).map((a) => a.taJoueurId);
    const nbQualifies = def.format[tour].qualifies;
    return {
      tour,
      numero,
      statut: 'VALIDEE',
      partants: lanes,
      arrivees: ordre,
      qualifies: nbQualifies > 0 ? arrivants.slice(0, nbQualifies) : arrivants,
      valideeLe: r.valideeLe,
    };
  };

  const tours: Record<TourFinale, TourTableau> = {
    QF: resume([]),
    DF: resume([]),
    F: resume([]),
  };
  let precedent: CourseFinale[] | null = null;
  for (const tour of def.tours) {
    const nb = def.format[tour].courses;
    let partants: (number[] | null)[];
    if (precedent === null) {
      partants = Array.from({ length: nb }, (_, i) =>
        tirage.filter((t) => t.quart === i + 1).map((t) => t.taJoueurId),
      );
    } else if (precedent.every((c) => c.statut === 'VALIDEE')) {
      partants = serpentin(parRang(precedent.flatMap((c) => c.qualifies)), nb);
    } else {
      partants = Array.from({ length: nb }, () => null);
    }
    const courses = partants.map((p, i) => course(tour, i + 1, p));
    tours[tour] = resume(courses);
    precedent = courses;
  }

  const finale = tours.F.courses[0];
  const prochaine =
    def.tours
      .flatMap((t) => tours[t].courses)
      .find((c) => c.statut === 'A_COURIR') ?? null;
  const classementFinal = finale.statut === 'VALIDEE' ? finale.arrivees : null;

  return {
    qualifies: [...tirage].sort((a, b) => a.rangJ1 - b.rangJ1),
    tours,
    prochaineCourse: prochaine
      ? { tour: prochaine.tour, numero: prochaine.numero }
      : null,
    classementFinal,
    vainqueur:
      finale.statut === 'VALIDEE' ? (finale.qualifies[0] ?? null) : null,
  };
}

function resume(courses: CourseFinale[]): TourTableau {
  return {
    courses,
    validees: courses.filter((c) => c.statut === 'VALIDEE').length,
    total: courses.length,
  };
}

/** Courses validées parmi les dépendantes (confirmation « Rouvrir »). */
export function dependantesValidees(
  tableau: TableauFinales,
  tour: TourFinale,
  numero: number,
  def: DefinitionFinales = FINALES_JOUEURS,
): RefCourse[] {
  return coursesDependantes(tour, numero, def).filter((ref) =>
    tableau.tours[ref.tour].courses.some(
      (c) => c.numero === ref.numero && c.statut === 'VALIDEE',
    ),
  );
}

export function trouverCourse(
  tableau: TableauFinales,
  tour: TourFinale,
  numero: number,
): CourseFinale | null {
  return tableau.tours[tour].courses.find((c) => c.numero === numero) ?? null;
}
