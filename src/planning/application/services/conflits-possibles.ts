import { MatchGenere } from '../../domain/entities/match-genere.entity';
import { ActiviteGeneree } from '../../domain/entities/simulation-result.entity';
import { parseGroupePlaceholder } from './placeholder-ref.parser';

/**
 * Conflits possibles selon classement (spec planning-repas-j2-conflits-phases-finales R1,
 * Arch ux-passe-2026-12-06-synthese B2) : fonctions pures, sans Nest.
 *
 * Un créneau d'activité d'une équipe connue peut tomber pendant un match dont les équipes
 * sont encore à déterminer, si ce match appartient à un groupe que l'équipe peut rejoindre
 * selon son classement (fermeture transitive « groupe source → groupe cible » du format).
 */

const MIN = 60_000;
const PREFIXE_PLACEHOLDER = 'placeholder:';

/** Ref d'une équipe connue (réelle, du référentiel ou libre) : tout sauf un placeholder. */
export function estRefConnue(ref: string | null | undefined): ref is string {
  return !!ref && !ref.startsWith(PREFIXE_PLACEHOLDER);
}

function fermetureTransitive(
  aretes: Map<number, Set<number>>,
): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (const depart of aretes.keys()) {
    const vus = new Set<number>();
    const pile = [...(aretes.get(depart) ?? [])];
    while (pile.length > 0) {
      const g = pile.pop()!;
      if (g === depart || vus.has(g)) continue;
      vus.add(g);
      for (const suivant of aretes.get(g) ?? []) pile.push(suivant);
    }
    out.set(depart, vus);
  }
  return out;
}

function ajouterArete(
  aretes: Map<number, Set<number>>,
  source: number,
  cible: number,
): void {
  if (source === cible) return;
  const s = aretes.get(source) ?? new Set<number>();
  s.add(cible);
  aretes.set(source, s);
}

/** Fermeture « G alimente H » depuis les liens du format (planning confirmé). G exclu. */
export function groupesAtteignablesDepuisLiens(
  liens: ReadonlyArray<{
    groupeSourceId: number;
    groupeCibleId: number | null;
  }>,
): Map<number, Set<number>> {
  const aretes = new Map<number, Set<number>>();
  for (const l of liens) {
    if (l.groupeCibleId != null)
      ajouterArete(aretes, l.groupeSourceId, l.groupeCibleId);
  }
  return fermetureTransitive(aretes);
}

/**
 * Même fermeture, déduite des refs `placeholder:groupe-{G}-rang-{N}` des matchs
 * (simulation : un match du groupe H attend une place issue du groupe G).
 */
export function groupesAtteignablesDepuisMatchs(
  matches: ReadonlyArray<MatchGenere>,
): Map<number, Set<number>> {
  const aretes = new Map<number, Set<number>>();
  for (const m of matches) {
    if (m.groupeId == null) continue;
    for (const ref of [m.equipe1Ref, m.equipe2Ref]) {
      const source = parseGroupePlaceholder(ref);
      if (source) ajouterArete(aretes, source.groupeId, m.groupeId);
    }
  }
  return fermetureTransitive(aretes);
}

export type ConflitPossible = {
  activite: ActiviteGeneree;
  /** Matchs à placeholder chevauchant le créneau, jouables selon le classement. Ordre chronologique. */
  matchs: MatchGenere[];
  /** Plus grand recouvrement, en minutes. */
  recouvrementMaxMin: number;
};

function finMatch(m: MatchGenere): number {
  return m.dateHeure.getTime() + m.dureeMin * MIN;
}

/**
 * R1 : pour chaque créneau d'une équipe connue, matchs encore à placeholder qui le
 * chevauchent et appartiennent à un groupe atteignable depuis un groupe où l'équipe joue.
 * Un créneau → au plus un conflit. Sans `groupeId` sur les matchs (archive 2026, ancien
 * moteur) : aucun conflit. Un match où l'équipe figure déjà en clair est exclu (vrai
 * chevauchement, déjà signalé en CHEVAUCHEMENT).
 */
export function conflitsPossibles(
  matches: ReadonlyArray<MatchGenere>,
  activites: ReadonlyArray<ActiviteGeneree>,
  atteignables: Map<number, Set<number>>,
): ConflitPossible[] {
  const groupesParEquipe = new Map<string, Set<number>>();
  for (const m of matches) {
    if (m.groupeId == null) continue;
    for (const ref of [m.equipe1Ref, m.equipe2Ref]) {
      if (!estRefConnue(ref)) continue;
      const s = groupesParEquipe.get(ref) ?? new Set<number>();
      s.add(m.groupeId);
      groupesParEquipe.set(ref, s);
    }
  }

  const matchsEnAttente = matches.filter(
    (m) =>
      m.groupeId != null &&
      (!estRefConnue(m.equipe1Ref) || !estRefConnue(m.equipe2Ref)),
  );
  if (matchsEnAttente.length === 0) return [];

  const out: ConflitPossible[] = [];
  for (const a of activites) {
    if (!estRefConnue(a.equipeRef)) continue;
    const groupes = groupesParEquipe.get(a.equipeRef);
    if (!groupes || groupes.size === 0) continue;
    const accessibles = new Set<number>();
    for (const g of groupes)
      for (const h of atteignables.get(g) ?? []) accessibles.add(h);
    if (accessibles.size === 0) continue;

    const debut = a.debut.getTime();
    const fin = a.fin.getTime();
    let recouvrementMax = 0;
    const touches = matchsEnAttente.filter((m) => {
      if (!accessibles.has(m.groupeId!)) return false;
      if (m.equipe1Ref === a.equipeRef || m.equipe2Ref === a.equipeRef)
        return false;
      const md = m.dateHeure.getTime();
      const mf = finMatch(m);
      if (!(debut < mf && fin > md)) return false;
      const recouvrement = Math.round(
        (Math.min(fin, mf) - Math.max(debut, md)) / MIN,
      );
      recouvrementMax = Math.max(recouvrementMax, recouvrement);
      return true;
    });
    if (touches.length === 0) continue;
    out.push({
      activite: a,
      matchs: [...touches].sort(
        (x, y) =>
          x.dateHeure.getTime() - y.dateHeure.getTime() ||
          x.numMatch - y.numMatch,
      ),
      recouvrementMaxMin: recouvrementMax,
    });
  }
  return out;
}
