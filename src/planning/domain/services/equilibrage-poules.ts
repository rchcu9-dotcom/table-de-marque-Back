import { melanger, mulberry32 } from './prng';

/**
 * Équilibrage des poules de la Phase 1 (spec §2.3, architecture A9).
 *
 * Fonction PURE (ni Prisma ni Nest) et déterministe à graine fixe. Elle ne
 * fait que PROPOSER une répartition — rien n'est persisté.
 *
 * Étapes :
 *  1. têtes de série (rang de l'édition précédente) en serpentin A, B, …, B, A ;
 *  2. groupes régionaux, du plus gros au plus petit : chaque membre va dans la
 *     poule où sa région est la moins présente (puis la plus de places libres,
 *     puis au tirage) ;
 *  3. le reste, mélangé, va dans la poule qui a le plus de places libres ;
 *  4. passe d'échanges entre équipes non têtes de série et non figées tant que
 *     le coût régional Σ_régions (max − min) baisse.
 */

export type EquipeAEquilibrer = {
  /** Clé stable de l'équipe (ex. `ref:12`, `libre:34`). */
  cle: string;
  nom: string;
  groupeRegional: string | null;
  /** Rang final de l'édition précédente, null si non tête de série. */
  rangPrecedent: number | null;
};

export type PouleCapacite = {
  groupeId: number;
  nom: string;
  /** Places ALIAS du groupe, dans l'ordre des positions. */
  placeIds: number[];
  /** Places déjà affectées à conserver telles quelles : placeId → clé équipe. */
  figees: Map<number, string>;
};

export type ResultatEquilibrage = {
  /** Toutes les affectations (figées comprises), une par place occupée. */
  affectations: { placeId: number; cle: string }[];
  /** Région → groupeId → nombre d'équipes de la région dans la poule. */
  repartitionRegionale: Record<string, Record<number, number>>;
  tetesDeSerie: { cle: string; groupeId: number }[];
  /** Clés des équipes qui n'ont pas trouvé de place. */
  nonPlacees: string[];
  avertissements: string[];
};

type EtatPoule = {
  groupeId: number;
  nom: string;
  placesLibres: number[];
  /** Équipes nouvellement placées, dans l'ordre de placement. */
  nouvelles: string[];
  /** Équipes figées (non déplaçables). */
  figees: string[];
};

const normaliserRegion = (r: string | null): string | null => {
  const v = r?.trim();
  return v ? v : null;
};

export function proposerRepartition(
  equipes: EquipeAEquilibrer[],
  poules: PouleCapacite[],
  graine: number,
): ResultatEquilibrage {
  const rand = mulberry32(graine);
  const avertissements: string[] = [];
  const parCle = new Map(equipes.map((e) => [e.cle, e]));
  const region = (cle: string) =>
    normaliserRegion(parCle.get(cle)?.groupeRegional ?? null);

  const etats: EtatPoule[] = poules.map((p) => ({
    groupeId: p.groupeId,
    nom: p.nom,
    placesLibres: p.placeIds.filter((id) => !p.figees.has(id)),
    nouvelles: [],
    figees: p.placeIds
      .filter((id) => p.figees.has(id))
      .map((id) => p.figees.get(id) as string),
  }));

  const dejaFigees = new Set(etats.flatMap((e) => e.figees));
  // Ordre d'entrée normalisé par clé : le résultat ne dépend que de la graine.
  const aPlacer = equipes
    .filter((e) => !dejaFigees.has(e.cle))
    .sort((a, b) => a.cle.localeCompare(b.cle));

  const libres = (e: EtatPoule) => e.placesLibres.length - e.nouvelles.length;
  const membres = (e: EtatPoule) => [...e.figees, ...e.nouvelles];
  const nbRegionDans = (e: EtatPoule, r: string) =>
    membres(e).filter((c) => region(c) === r).length;

  const nonPlacees: string[] = [];
  const tetesDeSerie: { cle: string; groupeId: number }[] = [];
  const protegees = new Set<string>(); // têtes de série : exclues des échanges

  if (etats.length === 0) {
    return {
      affectations: [],
      repartitionRegionale: {},
      tetesDeSerie: [],
      nonPlacees: aPlacer.map((e) => e.cle),
      avertissements: aPlacer.length
        ? ['Aucune poule de phase 1 : aucune équipe ne peut être placée.']
        : [],
    };
  }

  // ── 1. Têtes de série en serpentin ────────────────────────────────────────
  const tetes = aPlacer
    .filter((e) => e.rangPrecedent != null)
    .sort(
      (a, b) =>
        (a.rangPrecedent as number) - (b.rangPrecedent as number) ||
        a.cle.localeCompare(b.cle),
    );
  // Les têtes de série figées comptent dans le serpentin (elles occupent déjà
  // leur poule) : on démarre le serpentin après elles.
  const n = etats.length;
  const ordreSerpentin = (i: number) => {
    const tour = Math.floor(i / n);
    const pos = i % n;
    return tour % 2 === 0 ? pos : n - 1 - pos;
  };
  let curseur = 0;
  for (const tete of tetes) {
    let place = false;
    for (let essai = 0; essai < n * 2 && !place; essai++) {
      const etat = etats[ordreSerpentin(curseur + essai)];
      if (libres(etat) > 0) {
        etat.nouvelles.push(tete.cle);
        tetesDeSerie.push({ cle: tete.cle, groupeId: etat.groupeId });
        protegees.add(tete.cle);
        curseur += essai + 1;
        place = true;
      }
    }
    if (!place) nonPlacees.push(tete.cle);
  }

  // Tirage d'un ordre aléatoire des poules pour départager les égalités.
  const departage = () => {
    const m = new Map<number, number>();
    for (const e of etats) m.set(e.groupeId, rand());
    return m;
  };

  // ── 2. Groupes régionaux ──────────────────────────────────────────────────
  const restants = aPlacer.filter((e) => !protegees.has(e.cle));
  const parRegion = new Map<string, EquipeAEquilibrer[]>();
  const sansRegion: EquipeAEquilibrer[] = [];
  for (const e of restants) {
    const r = normaliserRegion(e.groupeRegional);
    if (r == null) sansRegion.push(e);
    else parRegion.set(r, [...(parRegion.get(r) ?? []), e]);
  }
  const regionsTriees = [...parRegion.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
  for (const [r, liste] of regionsTriees) {
    for (const equipe of melanger(liste, rand)) {
      const tirage = departage();
      const candidates = etats
        .filter((e) => libres(e) > 0)
        .sort(
          (a, b) =>
            nbRegionDans(a, r) - nbRegionDans(b, r) ||
            libres(b) - libres(a) ||
            (tirage.get(a.groupeId) as number) -
              (tirage.get(b.groupeId) as number),
        );
      if (candidates.length === 0) nonPlacees.push(equipe.cle);
      else candidates[0].nouvelles.push(equipe.cle);
    }
  }

  // ── 3. Le reste ───────────────────────────────────────────────────────────
  for (const equipe of melanger(sansRegion, rand)) {
    const tirage = departage();
    const candidates = etats
      .filter((e) => libres(e) > 0)
      .sort(
        (a, b) =>
          libres(b) - libres(a) ||
          (tirage.get(a.groupeId) as number) -
            (tirage.get(b.groupeId) as number),
      );
    if (candidates.length === 0) nonPlacees.push(equipe.cle);
    else candidates[0].nouvelles.push(equipe.cle);
  }

  // ── 4. Passe d'échanges ───────────────────────────────────────────────────
  const regions = [
    ...new Set(equipes.map((e) => normaliserRegion(e.groupeRegional))),
  ]
    .filter((r): r is string => r != null)
    .sort();
  const cout = () =>
    regions.reduce((total, r) => {
      const comptes = etats.map((e) => nbRegionDans(e, r));
      return total + Math.max(...comptes) - Math.min(...comptes);
    }, 0);

  let coutCourant = cout();
  for (let iter = 0; iter < 100 && coutCourant > 0; iter++) {
    let ameliore = false;
    for (let i = 0; i < etats.length && !ameliore; i++) {
      for (let j = i + 1; j < etats.length && !ameliore; j++) {
        const a = etats[i];
        const b = etats[j];
        for (let x = 0; x < a.nouvelles.length && !ameliore; x++) {
          for (let y = 0; y < b.nouvelles.length && !ameliore; y++) {
            const ca = a.nouvelles[x];
            const cb = b.nouvelles[y];
            if (protegees.has(ca) || protegees.has(cb)) continue;
            if (region(ca) === region(cb)) continue;
            a.nouvelles[x] = cb;
            b.nouvelles[y] = ca;
            const nouveau = cout();
            if (nouveau < coutCourant) {
              coutCourant = nouveau;
              ameliore = true;
            } else {
              a.nouvelles[x] = ca;
              b.nouvelles[y] = cb;
            }
          }
        }
      }
    }
    if (!ameliore) break;
  }

  // ── Résultat ──────────────────────────────────────────────────────────────
  const affectations: { placeId: number; cle: string }[] = [];
  for (const p of poules) {
    for (const [placeId, cle] of p.figees) affectations.push({ placeId, cle });
  }
  for (const e of etats) {
    e.nouvelles.forEach((cle, i) =>
      affectations.push({ placeId: e.placesLibres[i], cle }),
    );
  }

  const repartitionRegionale: Record<string, Record<number, number>> = {};
  for (const r of regions) {
    repartitionRegionale[r] = {};
    for (const e of etats)
      repartitionRegionale[r][e.groupeId] = nbRegionDans(e, r);
  }

  if (nonPlacees.length > 0) {
    const noms = nonPlacees.map((c) => parCle.get(c)?.nom ?? c).join(', ');
    const nbPlaces = poules.reduce((s, p) => s + p.placeIds.length, 0);
    avertissements.push(
      `${equipes.length} équipes pour ${nbPlaces} places : non placée(s) — ${noms}.`,
    );
  }
  for (const r of regions) {
    const comptes = Object.values(repartitionRegionale[r]);
    if (Math.max(...comptes) - Math.min(...comptes) > 1) {
      avertissements.push(
        `Groupe régional « ${r} » : écart de plus d'une équipe entre poules (places figées ou capacités).`,
      );
    }
  }

  return {
    affectations,
    repartitionRegionale,
    tetesDeSerie,
    nonPlacees,
    avertissements,
  };
}
