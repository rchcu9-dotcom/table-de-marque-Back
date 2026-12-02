/**
 * Grille de créneaux d'activité (spec planning-generation-grille-creneaux-
 * activite, architecture G1, G3, G5), pure.
 *
 * Le créneau d'index i d'une plage a pour groupe g = ⌊i / capacité⌋ et pour
 * place k = i mod capacité ; il démarre à `plage.debut + g × durée + k × décalage`.
 * Chaque plage repart de son propre début (« 2 à partir de 9:30, puis 10 à
 * partir de 14:30 »).
 *
 * Les heures sont des instants (G3) : on n'ajoute que des minutes, jamais de
 * recomposition d'heure locale.
 */
export type PlageGrille = { debut: Date; nbCreneaux: number };

export type ParametresGrille = {
  plages: PlageGrille[];
  /** Places en parallèle (≥ 1). */
  capacite: number;
  /** Décalage d'arrivée entre deux places d'un même groupe, en minutes (≥ 0). */
  decalageMin: number;
  /** Durée d'un créneau, en minutes (≥ 1). */
  dureeMin: number;
};

export type CreneauGrille = {
  /** 0..total-1, dans l'ordre des plages. */
  index: number;
  plage: number;
  groupe: number;
  place: number;
  debut: Date;
  fin: Date;
};

export class GrilleInvalideError extends Error {}

export const LIMITES_GRILLE = {
  plagesMax: 10,
  creneauxMax: 200,
  capaciteMax: 20,
  dureeMax: 600,
  decalageMax: 120,
} as const;

const MINUTE = 60_000;

const entierDans = (v: number, min: number, max: number) =>
  Number.isInteger(v) && v >= min && v <= max;

export function verifierParametresGrille(p: ParametresGrille): void {
  if (p.plages.length < 1 || p.plages.length > LIMITES_GRILLE.plagesMax) {
    throw new GrilleInvalideError(
      `Il faut entre 1 et ${LIMITES_GRILLE.plagesMax} plages (reçu : ${p.plages.length}).`,
    );
  }
  for (const [i, plage] of p.plages.entries()) {
    if (!(plage.debut instanceof Date) || Number.isNaN(plage.debut.getTime())) {
      throw new GrilleInvalideError(
        `Plage ${i + 1} : heure de début invalide.`,
      );
    }
    if (!entierDans(plage.nbCreneaux, 1, LIMITES_GRILLE.creneauxMax)) {
      throw new GrilleInvalideError(
        `Plage ${i + 1} : le nombre de créneaux doit être un entier entre 1 et ${LIMITES_GRILLE.creneauxMax}.`,
      );
    }
  }
  const total = p.plages.reduce((s, pl) => s + pl.nbCreneaux, 0);
  if (total > LIMITES_GRILLE.creneauxMax) {
    throw new GrilleInvalideError(
      `Au plus ${LIMITES_GRILLE.creneauxMax} créneaux par grille (demandé : ${total}).`,
    );
  }
  if (!entierDans(p.capacite, 1, LIMITES_GRILLE.capaciteMax)) {
    throw new GrilleInvalideError(
      `Le nombre de places en parallèle doit être entre 1 et ${LIMITES_GRILLE.capaciteMax}.`,
    );
  }
  if (!entierDans(p.dureeMin, 1, LIMITES_GRILLE.dureeMax)) {
    throw new GrilleInvalideError(
      `La durée doit être entre 1 et ${LIMITES_GRILLE.dureeMax} minutes.`,
    );
  }
  if (!entierDans(p.decalageMin, 0, LIMITES_GRILLE.decalageMax)) {
    throw new GrilleInvalideError(
      `Le décalage doit être entre 0 et ${LIMITES_GRILLE.decalageMax} minutes.`,
    );
  }
}

export function calculerGrille(p: ParametresGrille): CreneauGrille[] {
  verifierParametresGrille(p);
  const creneaux: CreneauGrille[] = [];
  let index = 0;
  p.plages.forEach((plage, iPlage) => {
    for (let i = 0; i < plage.nbCreneaux; i++) {
      const groupe = Math.floor(i / p.capacite);
      const place = i % p.capacite;
      const debutMs =
        plage.debut.getTime() +
        (groupe * p.dureeMin + place * p.decalageMin) * MINUTE;
      creneaux.push({
        index: index++,
        plage: iPlage,
        groupe,
        place,
        debut: new Date(debutMs),
        fin: new Date(debutMs + p.dureeMin * MINUTE),
      });
    }
  });
  return creneaux;
}

export type Intervalle = { id: number; debut: Date; fin: Date };

export type CreneauGrilleAnalyse = CreneauGrille & {
  /** Commence avant le début de la journée ou finit après sa fin. */
  horsJournee: boolean;
  /** Ids des créneaux existants dont l'intervalle [début, fin[ croise celui-ci. */
  chevauche: number[];
};

export type AnalyseGrille = {
  creneaux: CreneauGrilleAnalyse[];
  nbHorsJournee: number;
  /** Créneaux générés qui chevauchent au moins un existant. */
  nbChevauchements: number;
};

/** Avertissements non bloquants de l'aperçu (G5). */
export function analyserGrille(
  grille: CreneauGrille[],
  contexte: { journee: { debut: Date; fin: Date }; existants: Intervalle[] },
): AnalyseGrille {
  const debutJour = contexte.journee.debut.getTime();
  const finJour = contexte.journee.fin.getTime();
  const creneaux = grille.map((c) => {
    const d = c.debut.getTime();
    const f = c.fin.getTime();
    return {
      ...c,
      horsJournee: d < debutJour || f > finJour,
      chevauche: contexte.existants
        .filter((e) => d < e.fin.getTime() && e.debut.getTime() < f)
        .map((e) => e.id),
    };
  });
  return {
    creneaux,
    nbHorsJournee: creneaux.filter((c) => c.horsJournee).length,
    nbChevauchements: creneaux.filter((c) => c.chevauche.length > 0).length,
  };
}
