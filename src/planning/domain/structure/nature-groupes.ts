/**
 * Nature d'un groupe du format de compétition et places qu'il dispute
 * (spec tournoi-5v5-selon-formule-sportive §3.2, Arch A2 / §2.2).
 * Fonctions pures, sans dépendance : le graphe est passé en entrée.
 */

export type NatureGroupe =
  | 'POULE'
  | 'POULE_CLASSEMENT'
  | 'FINALE'
  | 'PETITE_FINALE'
  | 'DEMI'
  | 'QUART'
  | 'HUITIEME'
  | 'TOUR_CLASSEMENT'
  | 'MATCH_CLASSEMENT';

export type FormuleGroupe = 'CHAMPIONNAT' | 'RONDE_SUISSE' | 'MATCH_UNIQUE';

export type EtatLienNature = 'NON_DEFINI' | 'ELIMINE' | 'LIE';

export type EntreeNature = {
  phases: { id: number; ordre: number }[];
  groupes: {
    id: number;
    phaseId: number;
    ordre: number;
    nbPlaces: number;
    formule: 'CHAMPIONNAT' | 'RONDE_SUISSE';
  }[];
  liens: {
    groupeSourceId: number;
    rangSource: number;
    etat: EtatLienNature;
    groupeCibleId: number | null;
  }[];
};

export type InfosGroupe = {
  nature: NatureGroupe;
  formule: FormuleGroupe;
  placeMin: number | null;
  placeMax: number | null;
};

type Groupe = EntreeNature['groupes'][number];

/** Comparaison lexicographique ; un préfixe strict passe avant. */
export function comparerCles(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

class Graphe {
  readonly groupes: Map<number, Groupe>;
  readonly ordrePhase: Map<number, number>;
  /** groupe source → rang → id du groupe cible (liens LIE seulement). */
  private readonly sorties = new Map<number, Map<number, number>>();
  /** groupe cible → liens LIE entrants. */
  readonly entrants = new Map<number, { source: number; rang: number }[]>();
  readonly aLienNonDefini: boolean;

  constructor(e: EntreeNature) {
    this.groupes = new Map(e.groupes.map((g) => [g.id, g]));
    this.ordrePhase = new Map(e.phases.map((p) => [p.id, p.ordre]));
    let nonDefini = false;
    for (const l of e.liens) {
      if (!this.groupes.has(l.groupeSourceId)) continue;
      if (l.etat === 'NON_DEFINI') nonDefini = true;
      if (l.etat !== 'LIE' || l.groupeCibleId == null) continue;
      if (!this.groupes.has(l.groupeCibleId)) continue;
      const parRang =
        this.sorties.get(l.groupeSourceId) ?? new Map<number, number>();
      if (parRang.has(l.rangSource)) continue; // doublon : le premier lien fait foi
      parRang.set(l.rangSource, l.groupeCibleId);
      this.sorties.set(l.groupeSourceId, parRang);
      const ent = this.entrants.get(l.groupeCibleId) ?? [];
      ent.push({ source: l.groupeSourceId, rang: l.rangSource });
      this.entrants.set(l.groupeCibleId, ent);
    }
    this.aLienNonDefini = nonDefini;
  }

  cible(groupeId: number, rang: number): number | null {
    return this.sorties.get(groupeId)?.get(rang) ?? null;
  }

  estTerminal(groupeId: number): boolean {
    return (this.sorties.get(groupeId)?.size ?? 0) === 0;
  }

  cibles(groupeId: number): number[] {
    return [...(this.sorties.get(groupeId)?.values() ?? [])];
  }
}

function formuleDe(g: Groupe): FormuleGroupe {
  return g.nbPlaces === 2 ? 'MATCH_UNIQUE' : g.formule;
}

/** Finale (convention O4 du générateur) : groupe d'ordre max de la phase d'ordre max, s'il a 2 places. */
function idFinale(e: EntreeNature): number | null {
  if (e.phases.length === 0) return null;
  const derniere = [...e.phases].sort((a, b) => b.ordre - a.ordre)[0];
  const g = e.groupes
    .filter((x) => x.phaseId === derniere.id)
    .sort((a, b) => b.ordre - a.ordre)[0];
  return g && g.nbPlaces === 2 ? g.id : null;
}

function natures(e: EntreeNature, graphe: Graphe): Map<number, NatureGroupe> {
  const out = new Map<number, NatureGroupe>();
  const finale = idFinale(e);
  const matchsUniques = e.groupes.filter((g) => g.nbPlaces === 2);

  // Tableau principal : on remonte les liens de rang 1 depuis la finale.
  const niveaux: NatureGroupe[] = ['DEMI', 'QUART', 'HUITIEME'];
  let courant = new Set<number>(finale != null ? [finale] : []);
  if (finale != null) out.set(finale, 'FINALE');
  const demis = new Set<number>();
  for (const nature of niveaux) {
    const suivant = new Set<number>();
    for (const g of matchsUniques) {
      if (out.has(g.id)) continue;
      const c = graphe.cible(g.id, 1);
      if (c != null && courant.has(c)) {
        out.set(g.id, nature);
        suivant.add(g.id);
        if (nature === 'DEMI') demis.add(g.id);
      }
    }
    courant = suivant;
    if (courant.size === 0) break;
  }

  for (const g of e.groupes) {
    if (out.has(g.id)) continue;
    const terminal = graphe.estTerminal(g.id);
    if (g.nbPlaces !== 2) {
      out.set(g.id, terminal ? 'POULE_CLASSEMENT' : 'POULE');
      continue;
    }
    if (terminal) {
      const ent = graphe.entrants.get(g.id) ?? [];
      const petite =
        ent.length === 2 &&
        ent.every((x) => x.rang === 2 && demis.has(x.source));
      out.set(g.id, petite ? 'PETITE_FINALE' : 'MATCH_CLASSEMENT');
    } else {
      out.set(g.id, 'TOUR_CLASSEMENT');
    }
  }
  return out;
}

type Plage = { min: number; max: number };

/**
 * Places disputées par groupe (Arch §2.2) ; `null` si le graphe ne permet pas
 * de les déduire sans ambiguïté (lien NON_DEFINI, cycle, effectifs incohérents).
 */
function places(e: EntreeNature, graphe: Graphe): Map<number, Plage> | null {
  if (graphe.aLienNonDefini) return null;

  // 1. Clés d'entrée, avec détection de cycle.
  const cles = new Map<number, number[]>();
  const enCours = new Set<number>();
  let cycle = false;
  const cleEntree = (id: number): number[] => {
    const connue = cles.get(id);
    if (connue) return connue;
    if (enCours.has(id)) {
      cycle = true;
      return [];
    }
    enCours.add(id);
    let meilleure: number[] | null = null;
    for (const { source, rang } of graphe.entrants.get(id) ?? []) {
      const candidate = [...cleEntree(source), rang];
      if (meilleure == null || comparerCles(candidate, meilleure) < 0)
        meilleure = candidate;
    }
    enCours.delete(id);
    const cle = meilleure ?? [];
    cles.set(id, cle);
    return cle;
  };

  // 2. Sorties terminales.
  type Sortie = { groupeId: number; cle: number[] };
  const terminales: Sortie[] = [];
  let effectif = 0;
  for (const g of e.groupes) {
    if ((graphe.entrants.get(g.id)?.length ?? 0) === 0) effectif += g.nbPlaces;
    const base = cleEntree(g.id);
    for (let r = 1; r <= g.nbPlaces; r++) {
      if (graphe.cible(g.id, r) == null)
        terminales.push({ groupeId: g.id, cle: [...base, r] });
    }
  }
  if (cycle || terminales.length === 0 || terminales.length !== effectif)
    return null;

  // 3. Tri et classes de clés identiques → plages de places.
  terminales.sort((a, b) => comparerCles(a.cle, b.cle));
  const plageTerminale = new Map<Sortie, Plage>();
  let p = 1;
  for (let i = 0; i < terminales.length; ) {
    let j = i + 1;
    while (
      j < terminales.length &&
      comparerCles(terminales[i].cle, terminales[j].cle) === 0
    )
      j++;
    const plage = { min: p, max: p + (j - i) - 1 };
    for (let k = i; k < j; k++) plageTerminale.set(terminales[k], plage);
    p += j - i;
    i = j;
  }

  // 4. Plage d'un groupe = sorties terminales atteignables.
  const propres = new Map<number, Plage[]>();
  for (const [s, plage] of plageTerminale) {
    const l = propres.get(s.groupeId) ?? [];
    l.push(plage);
    propres.set(s.groupeId, l);
  }
  const memo = new Map<number, Plage | null>();
  const visite = new Set<number>();
  const plageGroupe = (id: number): Plage | null => {
    if (memo.has(id)) return memo.get(id)!;
    if (visite.has(id)) return null;
    visite.add(id);
    const toutes: Plage[] = [...(propres.get(id) ?? [])];
    for (const c of graphe.cibles(id)) {
      const pc = plageGroupe(c);
      if (pc) toutes.push(pc);
    }
    const res =
      toutes.length === 0
        ? null
        : {
            min: Math.min(...toutes.map((x) => x.min)),
            max: Math.max(...toutes.map((x) => x.max)),
          };
    memo.set(id, res);
    return res;
  };
  const out = new Map<number, Plage>();
  for (const g of e.groupes) {
    const pg = plageGroupe(g.id);
    if (pg) out.set(g.id, pg);
  }
  return out;
}

export function naturesGroupes(e: EntreeNature): Map<number, InfosGroupe> {
  const graphe = new Graphe(e);
  const nat = natures(e, graphe);
  const pl = places(e, graphe);
  const out = new Map<number, InfosGroupe>();
  for (const g of e.groupes) {
    const plage = pl?.get(g.id) ?? null;
    out.set(g.id, {
      nature: nat.get(g.id)!,
      formule: formuleDe(g),
      placeMin: plage?.min ?? null,
      placeMax: plage?.max ?? null,
    });
  }
  return out;
}
