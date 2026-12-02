/**
 * Ordonnancement réel d'une journée sur la (ou les) patinoire(s) — spec
 * planning-ordonnancement-patinoire-et-surfacage, architecture O1 à O9.
 *
 * Module pur : aucune entrée-sortie, aucune horloge, aucune notion de fuseau.
 * On n'additionne que des minutes à l'instant de début de journée. Déterministe :
 * les égalités sont toujours départagées par l'ordre canonique (O4).
 */

const MIN = 60_000;

export type ParticipantOrdo = {
  /** Ref d'équipe réelle ou placeholder. */
  ref: string;
  /** Groupe dont le classement fournit ce participant (placeholder de rang), sinon null. */
  groupeSourceId: number | null;
};

export type RencontreAOrdonnancer = {
  /** Identifiant stable, unique dans la journée. */
  cle: string;
  phaseOrdre: number;
  groupeId: number;
  groupeOrdre: number;
  /** Plus de 2 places : poule (entrelacement par tour, délai de clôture comme source). */
  estPoule: boolean;
  /** Index de tour dans le groupe (0 pour un match unique). */
  tour: number;
  participants: [ParticipantOrdo, ParticipantOrdo];
  dureeMin: number;
  /** Dernier groupe de la dernière phase (O4) : joué en dernier, surfaçage avant si demandé. */
  estFinale: boolean;
};

export type ReglesOrdonnancement = {
  nbPatinoires: number;
  dureeSurfacageMin: number;
  surfacageTousLesNMatchs: number;
  surfacageAvantFinale: boolean;
  delaiClotureClassementMin: number;
  dureeInterMatchMin: number;
};

export type MatchOrdonnance = {
  cle: string;
  patinoire: number;
  debut: Date;
  fin: Date;
};

export type MotifSurfacage = 'BLOC' | 'ATTENTE' | 'AVANT_FINALE';

export type SurfacageOrdonnance = {
  patinoire: number;
  debut: Date;
  fin: Date;
  motif: MotifSurfacage;
};

export type OrdonnancementJour = {
  /** Ordre chronologique (début, puis patinoire). */
  matchs: MatchOrdonnance[];
  surfacages: SurfacageOrdonnance[];
  /** Repos minimal de la journée (O6), null si aucun participant ne joue deux fois. */
  reposMinimalMin: number | null;
};

export type PlacementFile = {
  matchs: MatchOrdonnance[];
  surfacages: SurfacageOrdonnance[];
  /** Repos (min) de chaque participant ayant déjà joué ce jour-là, dans l'ordre de placement. */
  repos: number[];
};

/** Nombre maximal d'ordres énumérés par étape avant de passer à l'insertion gloutonne (O5). */
export const ORDRES_MAX = 5040;

// ─── Étapes canoniques (O4) ───────────────────────────────────────────────

function parOrdreCanonique(
  index: Map<RencontreAOrdonnancer, number>,
): (a: RencontreAOrdonnancer, b: RencontreAOrdonnancer) => number {
  return (a, b) =>
    a.groupeOrdre - b.groupeOrdre ||
    a.groupeId - b.groupeId ||
    a.tour - b.tour ||
    index.get(a)! - index.get(b)!;
}

/** Entrelace des listes : A1, B1, A2, B2…, le reste des listes les plus longues à la fin. */
function entrelacer<T>(listes: T[][]): T[] {
  const resultat: T[] = [];
  const longueur = Math.max(0, ...listes.map((l) => l.length));
  for (let i = 0; i < longueur; i++) {
    for (const liste of listes) if (i < liste.length) resultat.push(liste[i]);
  }
  return resultat;
}

/**
 * Étapes de la journée, dans l'ordre :
 * - phases par ordre croissant ;
 * - dans une phase, une étape par tour de poule (groupes entrelacés), puis les
 *   matchs uniques regroupés par niveau de dépendance interne à la phase ;
 * - la finale (dernier groupe de la dernière phase) seule, en dernier.
 */
export function etapesDuJour(
  rencontres: RencontreAOrdonnancer[],
): RencontreAOrdonnancer[][] {
  const index = new Map(rencontres.map((r, i) => [r, i]));
  const canonique = parOrdreCanonique(index);
  const finales = rencontres.filter((r) => r.estFinale).sort(canonique);
  const autres = rencontres.filter((r) => !r.estFinale);

  const phases = [...new Set(autres.map((r) => r.phaseOrdre))].sort(
    (a, b) => a - b,
  );
  const etapes: RencontreAOrdonnancer[][] = [];

  for (const phase of phases) {
    const duPhase = autres.filter((r) => r.phaseOrdre === phase);

    // Poules : une étape par tour, groupes entrelacés par ordre.
    const poules = duPhase.filter((r) => r.estPoule);
    const tours = [...new Set(poules.map((r) => r.tour))].sort((a, b) => a - b);
    for (const tour of tours) {
      const duTour = poules.filter((r) => r.tour === tour).sort(canonique);
      const groupes = [...new Set(duTour.map((r) => r.groupeId))];
      etapes.push(
        entrelacer(groupes.map((g) => duTour.filter((r) => r.groupeId === g))),
      );
    }

    // Matchs uniques : niveau 0 sans source dans la phase, sinon 1 + niveau de la source.
    const uniques = duPhase.filter((r) => !r.estPoule);
    const groupesPhase = new Set(duPhase.map((r) => r.groupeId));
    const niveauGroupe = new Map<number, number>();
    const niveauDe = (groupeId: number, pile: Set<number>): number => {
      const connu = niveauGroupe.get(groupeId);
      if (connu != null) return connu;
      if (pile.has(groupeId)) return 0; // garde-fou : cycle impossible dans un graphe valide
      pile.add(groupeId);
      let niveau = 0;
      for (const r of uniques.filter((u) => u.groupeId === groupeId)) {
        for (const p of r.participants) {
          const source = p.groupeSourceId;
          if (
            source == null ||
            source === groupeId ||
            !groupesPhase.has(source)
          )
            continue;
          const sourceEstUnique = uniques.some((u) => u.groupeId === source);
          niveau = Math.max(
            niveau,
            sourceEstUnique ? niveauDe(source, pile) + 1 : 1,
          );
        }
      }
      pile.delete(groupeId);
      niveauGroupe.set(groupeId, niveau);
      return niveau;
    };
    const niveaux = new Map<number, RencontreAOrdonnancer[]>();
    for (const r of uniques) {
      const n = niveauDe(r.groupeId, new Set());
      if (!niveaux.has(n)) niveaux.set(n, []);
      niveaux.get(n)!.push(r);
    }
    for (const n of [...niveaux.keys()].sort((a, b) => a - b)) {
      etapes.push(niveaux.get(n)!.sort(canonique));
    }
  }

  if (finales.length > 0) etapes.push(finales);
  return etapes;
}

// ─── Placement d'une file ordonnée (O6 à O9) ──────────────────────────────

/**
 * Place une file déjà ordonnée sur les patinoires : dépendances (O7),
 * surfaçages BLOC / ATTENTE / AVANT_FINALE (O8), choix de la patinoire (O9),
 * et repos de chaque participant (O6).
 */
export function placerFile(
  file: RencontreAOrdonnancer[],
  debutJour: Date,
  regles: ReglesOrdonnancement,
): PlacementFile {
  const debut0 = debutJour.getTime();
  const nbPatinoires = Math.max(1, Math.floor(regles.nbPatinoires || 1));
  const n = Math.max(1, Math.floor(regles.surfacageTousLesNMatchs || 1));
  const dureeSurf = Math.max(0, regles.dureeSurfacageMin || 0) * MIN;
  const interMatch = Math.max(0, regles.dureeInterMatchMin || 0) * MIN;
  const delaiCloture = Math.max(0, regles.delaiClotureClassementMin || 0) * MIN;

  const patinoires = Array.from({ length: nbPatinoires }, () => ({
    libre: debut0,
    compteur: 0,
  }));
  const finParRef = new Map<string, number>();
  const finParGroupe = new Map<number, number>();
  // Un groupe est une poule s'il en a au moins une rencontre « poule » ce jour-là.
  const groupePoule = new Map<number, boolean>();
  for (const r of file)
    groupePoule.set(
      r.groupeId,
      (groupePoule.get(r.groupeId) ?? false) || r.estPoule,
    );

  const matchs: MatchOrdonnance[] = [];
  const surfacages: SurfacageOrdonnance[] = [];
  const repos: number[] = [];

  for (const r of file) {
    const duree = r.dureeMin * MIN;

    // Plus tôt possible : dépendances (fin du dernier match du groupe source + délai
    // si c'est une poule) et fin des matchs précédents des mêmes participants.
    let auPlusTot = debut0;
    for (const p of r.participants) {
      if (p.groupeSourceId != null) {
        const finSource = finParGroupe.get(p.groupeSourceId);
        if (finSource != null) {
          const delai = groupePoule.get(p.groupeSourceId) ? delaiCloture : 0;
          auPlusTot = Math.max(auPlusTot, finSource + delai);
        }
      }
      const finPrecedent = finParRef.get(p.ref);
      if (finPrecedent != null) auPlusTot = Math.max(auPlusTot, finPrecedent);
    }

    // Choix de la patinoire : départ le plus tôt, puis numéro le plus petit.
    let choix: {
      i: number;
      debut: number;
      surfacage: SurfacageOrdonnance | null;
    } = {
      i: -1,
      debut: Number.POSITIVE_INFINITY,
      surfacage: null,
    };
    for (let i = 0; i < patinoires.length; i++) {
      const pat = patinoires[i];
      let libre = pat.libre;
      let surfacage: SurfacageOrdonnance | null = null;
      let motif: MotifSurfacage | null = null;
      if (pat.compteur >= n) motif = 'BLOC';
      else if (
        pat.compteur > 0 &&
        dureeSurf > 0 &&
        auPlusTot - libre >= dureeSurf
      )
        motif = 'ATTENTE';
      else if (pat.compteur > 0 && r.estFinale && regles.surfacageAvantFinale)
        motif = 'AVANT_FINALE';
      if (motif && dureeSurf > 0) {
        surfacage = {
          patinoire: i + 1,
          debut: new Date(libre),
          fin: new Date(libre + dureeSurf),
          motif,
        };
        libre += dureeSurf;
      }
      const debut = Math.max(libre, auPlusTot);
      if (debut < choix.debut) choix = { i, debut, surfacage };
    }
    const pat = patinoires[choix.i];
    if (choix.surfacage) {
      surfacages.push(choix.surfacage);
      pat.compteur = 0;
    }

    const debut = choix.debut;
    const fin = debut + duree;
    matchs.push({
      cle: r.cle,
      patinoire: choix.i + 1,
      debut: new Date(debut),
      fin: new Date(fin),
    });
    pat.libre = fin + interMatch;
    pat.compteur += 1;

    // Repos (O6) : équipe réelle → son match précédent ; placeholder de rang →
    // pire cas, fin du dernier match du groupe source ce jour-là.
    for (const p of r.participants) {
      const precedent =
        finParRef.get(p.ref) ??
        (p.groupeSourceId != null
          ? finParGroupe.get(p.groupeSourceId)
          : undefined);
      if (precedent != null) repos.push(Math.round((debut - precedent) / MIN));
    }
    for (const p of r.participants) finParRef.set(p.ref, fin);
    finParGroupe.set(
      r.groupeId,
      Math.max(finParGroupe.get(r.groupeId) ?? 0, fin),
    );
  }

  return { matchs, surfacages, repos };
}

// ─── Choix de l'ordre (O5) ────────────────────────────────────────────────

/** Compare deux vecteurs de repos au sens du leximin : > 0 si `a` est meilleur. */
export function comparerLeximin(a: number[], b: number[]): number {
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  const longueur = Math.min(sa.length, sb.length);
  for (let i = 0; i < longueur; i++) {
    if (sa[i] !== sb[i]) return sa[i] - sb[i];
  }
  // Moins de repos comptés = moins de contraintes subies : jamais le cas à
  // matchs identiques, garde-fou pour rester un ordre total.
  return sb.length - sa.length;
}

function factorielle(k: number): number {
  let f = 1;
  for (let i = 2; i <= k; i++) f *= i;
  return f;
}

/** Permutations dans l'ordre lexicographique des indices (la première = ordre canonique). */
function* permutations<T>(liste: T[]): Generator<T[]> {
  if (liste.length <= 1) {
    yield [...liste];
    return;
  }
  for (let i = 0; i < liste.length; i++) {
    const reste = [...liste.slice(0, i), ...liste.slice(i + 1)];
    for (const p of permutations(reste)) yield [liste[i], ...p];
  }
}

/**
 * Structure d'une étape : pour une étape de poules, la séquence des groupes est
 * figée (entrelacement) et l'on ne permute qu'à l'intérieur de chaque groupe ;
 * pour une autre étape, un seul « créneau » libre qui accueille toute l'étape.
 */
type StructureEtape = {
  /** Groupe attendu à chaque position (null : n'importe quelle rencontre de l'étape). */
  motif: Array<number | null>;
  /** Rencontres de chaque groupe, dans l'ordre canonique (clé null pour une étape libre). */
  parGroupe: Map<number | null, RencontreAOrdonnancer[]>;
};

function structureEtape(etape: RencontreAOrdonnancer[]): StructureEtape {
  if (etape.length > 0 && etape.every((r) => r.estPoule)) {
    const parGroupe = new Map<number | null, RencontreAOrdonnancer[]>();
    for (const r of etape) {
      if (!parGroupe.has(r.groupeId)) parGroupe.set(r.groupeId, []);
      parGroupe.get(r.groupeId)!.push(r);
    }
    return { motif: etape.map((r) => r.groupeId), parGroupe };
  }
  return {
    motif: etape.map(() => null),
    parGroupe: new Map([[null, [...etape]]]),
  };
}

function nombreOrdres(s: StructureEtape): number {
  let total = 1;
  for (const liste of s.parGroupe.values()) {
    total *= factorielle(liste.length);
    if (total > ORDRES_MAX) return total;
  }
  return total;
}

/** Recompose une étape à partir d'un ordre par groupe. */
function composer(
  s: StructureEtape,
  ordreParGroupe: Map<number | null, RencontreAOrdonnancer[]>,
): RencontreAOrdonnancer[] {
  const curseur = new Map<number | null, number>();
  return s.motif.map((g) => {
    const i = curseur.get(g) ?? 0;
    curseur.set(g, i + 1);
    return ordreParGroupe.get(g)![i];
  });
}

/** Tous les ordres d'une étape (produit des permutations par groupe), ordre canonique en premier. */
function* ordresEtape(s: StructureEtape): Generator<RencontreAOrdonnancer[]> {
  const groupes = [...s.parGroupe.keys()];
  function* produit(
    i: number,
    acc: Map<number | null, RencontreAOrdonnancer[]>,
  ): Generator<Map<number | null, RencontreAOrdonnancer[]>> {
    if (i === groupes.length) {
      yield acc;
      return;
    }
    for (const p of permutations(s.parGroupe.get(groupes[i])!)) {
      acc.set(groupes[i], p);
      yield* produit(i + 1, acc);
    }
  }
  for (const choix of produit(0, new Map())) yield composer(s, choix);
}

/**
 * Point d'entrée : étapes canoniques, puis, étape par étape, choix de l'ordre
 * qui maximise le leximin des repos de toute la journée (le reste de la journée
 * étant simulé dans l'ordre canonique), et placement final.
 */
export function ordonnancerJour(
  rencontres: RencontreAOrdonnancer[],
  debutJour: Date,
  regles: ReglesOrdonnancement,
): OrdonnancementJour {
  const etapes = etapesDuJour(rencontres);
  const fige: RencontreAOrdonnancer[] = [];

  const evaluer = (
    candidat: RencontreAOrdonnancer[],
    suite: RencontreAOrdonnancer[][],
  ) =>
    placerFile([...fige, ...candidat, ...suite.flat()], debutJour, regles)
      .repos;

  etapes.forEach((etape, iEtape) => {
    const suite = etapes.slice(iEtape + 1);
    if (etape.length <= 1) {
      fige.push(...etape);
      return;
    }
    const s = structureEtape(etape);
    let meilleur: { ordre: RencontreAOrdonnancer[]; repos: number[] } | null =
      null;

    if (nombreOrdres(s) <= ORDRES_MAX) {
      for (const ordre of ordresEtape(s)) {
        const repos = evaluer(ordre, suite);
        if (!meilleur || comparerLeximin(repos, meilleur.repos) > 0)
          meilleur = { ordre, repos };
      }
    } else {
      // Insertion gloutonne : à chaque position, la rencontre (du groupe attendu)
      // qui maximise le leximin, le reste de l'étape suivant l'ordre canonique.
      const restants = new Map([...s.parGroupe].map(([g, l]) => [g, [...l]]));
      const ordre: RencontreAOrdonnancer[] = [];
      for (const g of s.motif) {
        const candidats = restants.get(g)!;
        let choix = 0;
        let reposChoix: number[] | null = null;
        candidats.forEach((c, i) => {
          const sansC = new Map(restants);
          sansC.set(
            g,
            candidats.filter((_, j) => j !== i),
          );
          const resteEtape = composerReste(s, ordre.length + 1, sansC);
          const repos = evaluer([...ordre, c, ...resteEtape], suite);
          if (!reposChoix || comparerLeximin(repos, reposChoix) > 0) {
            choix = i;
            reposChoix = repos;
          }
        });
        ordre.push(candidats[choix]);
        restants.set(
          g,
          candidats.filter((_, j) => j !== choix),
        );
      }
      meilleur = { ordre, repos: [] };
    }
    fige.push(...meilleur!.ordre);
  });

  const { matchs, surfacages, repos } = placerFile(fige, debutJour, regles);
  const chrono = <T extends { debut: Date; patinoire: number }>(a: T, b: T) =>
    a.debut.getTime() - b.debut.getTime() || a.patinoire - b.patinoire;
  return {
    matchs: [...matchs].sort(chrono),
    surfacages: [...surfacages].sort(chrono),
    reposMinimalMin: repos.length > 0 ? Math.min(...repos) : null,
  };
}

/** Fin d'étape dans l'ordre canonique, à partir de la position `depuis` du motif. */
function composerReste(
  s: StructureEtape,
  depuis: number,
  restants: Map<number | null, RencontreAOrdonnancer[]>,
): RencontreAOrdonnancer[] {
  const curseur = new Map<number | null, number>();
  const resultat: RencontreAOrdonnancer[] = [];
  for (const g of s.motif.slice(depuis)) {
    const i = curseur.get(g) ?? 0;
    curseur.set(g, i + 1);
    const r = restants.get(g)?.[i];
    if (r) resultat.push(r);
  }
  return resultat;
}
