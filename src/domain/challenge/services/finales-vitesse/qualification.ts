import {
  FINALES_JOUEURS,
  QUALIFIES_MIN,
  type DefinitionFinales,
} from './format';

/** Joueur (ou gardien, selon la discipline) dont la vitesse J1 est saisie. */
export type CandidatJ1 = {
  taJoueurId: number;
  taEquipeId: number;
  numero: number;
  prenom: string;
  nom: string;
  tempsJ1Ms: number;
};

export type ClasseJ1 = CandidatJ1 & { rangJ1: number };
/** `quart` : numéro de la course du premier tour (la demie pour un gardien). */
export type Qualifie = ClasseJ1 & { quart: number };

export class FinalesImpossiblesError extends Error {
  constructor(
    public readonly nbQualifies: number,
    public readonly minimum: number = QUALIFIES_MIN,
  ) {
    super(
      `Finales impossibles : ${nbQualifies} qualifié(s), il en faut au moins ${minimum}.`,
    );
  }
}

const comparer = (a: CandidatJ1, b: CandidatJ1): number =>
  a.tempsJ1Ms - b.tempsJ1Ms ||
  a.nom.localeCompare(b.nom, 'fr') ||
  a.prenom.localeCompare(b.prenom, 'fr') ||
  a.taJoueurId - b.taJoueurId;

/**
 * Les meilleurs temps J1 de chaque équipe (2 joueurs ou 1 gardien), classés par
 * temps (à égalité : nom, prénom puis id, ordre strict et stable), rangs 1..N.
 * Les candidats doivent déjà être filtrés (poste, vitesse saisie).
 */
export function qualifierJ1(
  candidats: CandidatJ1[],
  def: DefinitionFinales = FINALES_JOUEURS,
): ClasseJ1[] {
  const parEquipe = new Map<number, CandidatJ1[]>();
  for (const c of candidats) {
    if (!(c.tempsJ1Ms > 0)) continue;
    const liste = parEquipe.get(c.taEquipeId) ?? [];
    liste.push(c);
    parEquipe.set(c.taEquipeId, liste);
  }
  const retenus: CandidatJ1[] = [];
  for (const liste of parEquipe.values()) {
    retenus.push(...[...liste].sort(comparer).slice(0, def.qualifiesParEquipe));
  }
  return retenus
    .sort(comparer)
    .slice(0, def.nbQualifies)
    .map((c, i) => ({ ...c, rangJ1: i + 1 }));
}

/** Rangs J1 des coureurs du quart `quart` (1..8), avant filtrage des rangs absents. */
export function rangsDuQuart(quart: number): number[] {
  return FINALES_JOUEURS.rangsCourseInitiale(quart);
}

/**
 * Composition du premier tour depuis les rangs J1 : quarts des joueurs
 * (k, 25 − k et TROISIEME_COUREUR_PAR_QUART[k − 1]) ou demies des gardiens
 * (serpentin). Un rang absent laisse le couloir vide.
 * @throws FinalesImpossiblesError s'il manque trop de qualifiés.
 */
export function composerQuarts(
  classes: ClasseJ1[],
  def: DefinitionFinales = FINALES_JOUEURS,
): Qualifie[] {
  if (classes.length < def.qualifiesMin) {
    throw new FinalesImpossiblesError(classes.length, def.qualifiesMin);
  }
  const parRang = new Map(classes.map((c) => [c.rangJ1, c]));
  const out: Qualifie[] = [];
  for (let q = 1; q <= def.format[def.tours[0]].courses; q++) {
    for (const rang of def.rangsCourseInitiale(q)) {
      const c = parRang.get(rang);
      if (c) out.push({ ...c, quart: q });
    }
  }
  return out.sort((a, b) => a.rangJ1 - b.rangJ1);
}
