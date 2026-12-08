import type { EntreeNature } from './nature-groupes';

/**
 * Nombre de matchs joués par une équipe sur tout le tournoi, du parcours le
 * plus court au plus long (spec ux-infos-coherence-avec-formule R1, Arch D1).
 * Fonction pure : le graphe et le décompte des matchs générés sont passés en entrée.
 */

export type MatchsParEquipe = { min: number; max: number };

export type EntreeMatchsParEquipe = {
  phases: { id: number; ordre: number }[];
  groupes: {
    id: number;
    phaseId: number;
    nbPlaces: number;
    formule: 'CHAMPIONNAT' | 'RONDE_SUISSE';
  }[];
  liens: EntreeNature['liens'];
  /** Matchs rattachés au groupe (planning_match_groupes), absent si non générés. */
  matchsParGroupe: Map<number, number>;
};

type Groupe = EntreeMatchsParEquipe['groupes'][number];

/** Matchs d'une équipe dans un groupe, null si on ne peut pas le savoir. */
function matchsDansGroupe(
  g: Groupe,
  matchsParGroupe: Map<number, number>,
): MatchsParEquipe | null {
  if (g.nbPlaces <= 0) return { min: 0, max: 0 };
  const generes = matchsParGroupe.get(g.id);
  if (generes != null && generes > 0) {
    const moyenne = (2 * generes) / g.nbPlaces;
    return { min: Math.floor(moyenne), max: Math.ceil(moyenne) };
  }
  // Championnat : chacun rencontre tous les autres (2 places = match unique).
  if (g.formule === 'CHAMPIONNAT') {
    return { min: g.nbPlaces - 1, max: g.nbPlaces - 1 };
  }
  // Ronde suisse pas encore générée : le nombre de tours n'est pas connu ici.
  return null;
}

class Inconnu extends Error {}

export function matchsParEquipe(
  e: EntreeMatchsParEquipe,
): MatchsParEquipe | null {
  if (e.groupes.length === 0) return null;
  const groupes = new Map(e.groupes.map((g) => [g.id, g]));
  const ordrePhase = new Map(e.phases.map((p) => [p.id, p.ordre]));

  const sorties = new Map<number, Map<number, number>>();
  const aEntrant = new Set<number>();
  for (const l of e.liens) {
    if (l.etat !== 'LIE' || l.groupeCibleId == null) continue;
    if (!groupes.has(l.groupeSourceId) || !groupes.has(l.groupeCibleId)) {
      continue;
    }
    const parRang = sorties.get(l.groupeSourceId) ?? new Map<number, number>();
    if (parRang.has(l.rangSource)) continue; // doublon : le premier lien fait foi
    parRang.set(l.rangSource, l.groupeCibleId);
    sorties.set(l.groupeSourceId, parRang);
    aEntrant.add(l.groupeCibleId);
  }

  const sansEntrant = e.groupes.filter((g) => !aEntrant.has(g.id));
  if (sansEntrant.length === 0) return null;
  const ordreMin = Math.min(
    ...sansEntrant.map((g) => ordrePhase.get(g.phaseId) ?? Infinity),
  );
  const entrees = sansEntrant.filter(
    (g) => (ordrePhase.get(g.phaseId) ?? Infinity) === ordreMin,
  );

  const memo = new Map<number, MatchsParEquipe>();
  const enCours = new Set<number>();

  const parcours = (id: number): MatchsParEquipe => {
    const deja = memo.get(id);
    if (deja) return deja;
    if (enCours.has(id)) throw new Inconnu(); // cycle
    enCours.add(id);
    const g = groupes.get(id)!;
    const ici = matchsDansGroupe(g, e.matchsParGroupe);
    if (!ici) throw new Inconnu();
    let suiteMin = Infinity;
    let suiteMax = 0;
    const parRang = sorties.get(id);
    for (let rang = 1; rang <= Math.max(g.nbPlaces, 1); rang++) {
      const cible = parRang?.get(rang);
      const suite = cible != null ? parcours(cible) : { min: 0, max: 0 };
      suiteMin = Math.min(suiteMin, suite.min);
      suiteMax = Math.max(suiteMax, suite.max);
    }
    enCours.delete(id);
    const res = { min: ici.min + suiteMin, max: ici.max + suiteMax };
    memo.set(id, res);
    return res;
  };

  try {
    const resultats = entrees.map((g) => parcours(g.id));
    return {
      min: Math.min(...resultats.map((r) => r.min)),
      max: Math.max(...resultats.map((r) => r.max)),
    };
  } catch (err) {
    if (err instanceof Inconnu) return null;
    throw err;
  }
}
