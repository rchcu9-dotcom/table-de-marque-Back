/** Arrivée d'un coureur dans une course validée (place ou abandon). */
export type Arrivee = {
  taJoueurId: number;
  place: number | null;
  abandon: boolean;
};

export type CodeControleArrivee =
  | 'COUREUR_INCONNU'
  | 'PLACE_MANQUANTE'
  | 'PLACE_EN_DOUBLE'
  | 'PLACES_NON_CONSECUTIVES'
  | 'ARRIVANTS_INSUFFISANTS';

export type ControleArrivees =
  | { ok: true }
  | { ok: false; code: CodeControleArrivee; message: string };

const refus = (
  code: CodeControleArrivee,
  message: string,
): ControleArrivees => ({
  ok: false,
  code,
  message,
});

/** Nombre minimal d'arrivants : au moins 1, et assez pour désigner les qualifiés. */
export function arrivantsRequis(qualifiesDuTour: number): number {
  return Math.max(1, qualifiesDuTour);
}

/**
 * Contrôles de la fiche de course (spec §2) ; miroir front :
 * front/src/utils/challengeSaisie/controlesCourse.ts (mêmes codes et messages).
 */
export function controlerArrivees(
  partants: number[],
  arrivees: Arrivee[],
  qualifiesDuTour: number,
): ControleArrivees {
  const attendus = new Set(partants);
  const vus = new Set<number>();
  for (const a of arrivees) {
    if (!attendus.has(a.taJoueurId) || vus.has(a.taJoueurId)) {
      return refus(
        'COUREUR_INCONNU',
        'La course a changé : recharge la fiche.',
      );
    }
    vus.add(a.taJoueurId);
  }
  if (vus.size !== attendus.size) {
    return refus('COUREUR_INCONNU', 'La course a changé : recharge la fiche.');
  }
  for (const a of arrivees) {
    const aPlace = a.place !== null && a.place !== undefined;
    if (aPlace === Boolean(a.abandon)) {
      return refus(
        'PLACE_MANQUANTE',
        'Chaque couloir doit avoir une place ou « Ab. ».',
      );
    }
  }
  const places = arrivees
    .filter((a) => !a.abandon)
    .map((a) => a.place as number);
  const dejaDonnees = new Set<number>();
  for (const p of places) {
    if (dejaDonnees.has(p)) {
      return refus('PLACE_EN_DOUBLE', `La place ${p} est donnée deux fois.`);
    }
    dejaDonnees.add(p);
  }
  const triees = [...places].sort((x, y) => x - y);
  if (triees.some((p, i) => p !== i + 1)) {
    return refus(
      'PLACES_NON_CONSECUTIVES',
      'Les places doivent se suivre à partir de 1.',
    );
  }
  const requis = arrivantsRequis(qualifiesDuTour);
  if (places.length < requis) {
    return refus(
      'ARRIVANTS_INSUFFISANTS',
      `Il faut au moins ${requis} arrivant${requis > 1 ? 's' : ''} pour désigner les qualifiés.`,
    );
  }
  return { ok: true };
}

/** Arrivées triées : places croissantes, puis abandons. */
export function ordreArrivee(arrivees: Arrivee[]): Arrivee[] {
  return [...arrivees].sort((a, b) => {
    if (a.abandon !== b.abandon) return a.abandon ? 1 : -1;
    return (a.place ?? 0) - (b.place ?? 0);
  });
}
