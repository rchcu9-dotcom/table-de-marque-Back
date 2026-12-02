/**
 * Tours d'un championnat (spec planning-phase-sur-plusieurs-jours, P1 et P2).
 *
 * Méthode du cercle : à chaque tour, chaque équipe joue une fois. La variante
 * retenue (première équipe fixe, a[i] reçoit a[n−1−i], puis les autres équipes
 * tournent d'un cran vers la droite) reproduit à l'identique, dans l'ordre et
 * avec l'orientation équipe 1 / équipe 2, les tours de l'agenda 2027
 * (data/exports/agenda-sportif-2027.csv) à partir de l'ordre des places.
 *
 * Remplace le découpage glouton provisoire `decouperEnVagues` de la feature 2.
 */

export type Paire = { refA: string; refB: string };

/** Nombre de tours d'un championnat à n équipes : n−1 (pair), n (impair), 0 si n < 2. */
export function nombreTours(nbEquipes: number): number {
  if (nbEquipes < 2) return 0;
  return nbEquipes % 2 === 0 ? nbEquipes - 1 : nbEquipes;
}

/** Marque de l'équipe « exempt » ajoutée en fin de liste quand l'effectif est impair. */
const EXEMPT = Symbol('exempt');

/**
 * Méthode du cercle : `tours[t]` = rencontres du tour t, dans l'ordre et
 * l'orientation canoniques. Effectif impair : une équipe exempte par tour,
 * sa rencontre n'est pas générée. Déterministe.
 */
export function toursCercle(refs: string[]): Paire[][] {
  if (refs.length < 2) return [];
  const cercle: Array<string | typeof EXEMPT> = [...refs];
  if (cercle.length % 2 === 1) cercle.push(EXEMPT);
  const n = cercle.length;

  const tours: Paire[][] = [];
  for (let t = 0; t < n - 1; t++) {
    const tour: Paire[] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = cercle[i];
      const b = cercle[n - 1 - i];
      if (a === EXEMPT || b === EXEMPT) continue;
      tour.push({ refA: a, refB: b });
    }
    tours.push(tour);
    // Rotation : la première équipe reste fixe, les autres tournent d'un cran vers la droite.
    cercle.splice(1, 0, cercle.pop()!);
  }
  return tours;
}
