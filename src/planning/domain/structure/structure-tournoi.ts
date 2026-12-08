import { dateCalendaire, dateParis, heureParis } from './heure-paris';
import {
  ActiviteStructure,
  codeJour,
  codesJoursOrdonnes,
  CompetitionStructure,
  competitionDeNumMatch,
  estActiviteChallenge,
  JourStructure,
  jourDeDate,
  libelleJourDeDate,
  PhaseStructure,
  planningPublie,
  StructureTournoi,
  TypeCompetition,
  TypeJournee,
} from './structure-commun';
import {
  activitesLegacy,
  DUREES_LEGACY,
  joursLegacy,
  LegacyEntree,
  phasesLegacy,
} from './legacy-structure-2026';
import { EntreeNature, naturesGroupes } from './nature-groupes';
import { matchsParEquipe } from './matchs-par-equipe';

/**
 * Structure publique du tournoi (spec dans-le-planning-on-ne-voit-pas-les-
 * challenges-ni-les-repas-, §2.1 ; Arch D2/D3/D6). Fonctions pures : le
 * lecteur `TournoiPublicReader` rassemble les données, ce module décide.
 */

export * from './structure-commun';
export type { NatureGroupe, FormuleGroupe } from './nature-groupes';

export type EntreeEdition = {
  id: number;
  etape: string;
  affichagePlanningPublic: boolean;
  dureeMatchPouleMin: number;
  dureeMatchFinalMin: number;
};

export type EntreeJour = {
  id: number;
  numeroJour: number;
  /** Colonne @db.Date (minuit UTC). */
  date: Date;
  heureDebut: Date;
  heureFin: Date;
  typeJournee: string;
};

export type EntreeGraphe = {
  phases: {
    id: number;
    nom: string;
    ordre: number;
    editionJourIds: number[];
  }[];
  groupes: {
    id: number;
    phaseId: number;
    nom: string;
    ordre: number;
    /** Nombre de places du groupe (format_places). */
    nbPlaces: number;
    formule: 'CHAMPIONNAT' | 'RONDE_SUISSE';
  }[];
  /** Liens sortants des groupes (format_liens), pour la nature et les places. */
  liens: EntreeNature['liens'];
};

export type EntreeStructure = {
  edition: EntreeEdition;
  jours: EntreeJour[];
  /** TA_MATCHS hors SURFACAGE. */
  matchs: { numMatch: number; dateHeure: Date }[];
  activites: { id: number; label: string; dureeParEquipeMin: number }[];
  /** Créneaux dont `equipe_id` ou `equipe_label` est renseigné. */
  creneauxAffectes: { activiteId: number; date: Date }[];
  graphe: EntreeGraphe | null;
  /** Codes de poule lus dans planning_match_groupes (ADR-008), vide sans rattachement. */
  codesParGroupe: Map<number, string>;
  /**
   * Nombre de matchs rattachés à chaque groupe (planning_match_groupes), pour
   * les matchs garantis par équipe (spec ux-infos-coherence-avec-formule, D1).
   * Absent ou vide : décompte théorique depuis la formule du groupe.
   */
  matchsParGroupe?: Map<number, number>;
  /** Rempli seulement si le repli legacy s'applique (Arch D4). */
  legacy: LegacyEntree | null;
};

function typeJournee(valeur: string): TypeJournee {
  const v = valeur.trim().toUpperCase();
  return v === '5V5' || v === '3V3' ? v : 'MIXTE';
}

/** Jours de l'édition (insc_edition_jours), triés par numéro. */
export function joursEdition(jours: EntreeJour[]): JourStructure[] {
  return [...jours]
    .sort((a, b) => a.numeroJour - b.numeroJour)
    .map((j) => {
      const date = dateCalendaire(j.date);
      return {
        code: codeJour(j.numeroJour),
        numero: j.numeroJour,
        date,
        libelle: libelleJourDeDate(date),
        heureDebut: heureParis(j.heureDebut),
        heureFin: heureParis(j.heureFin),
        typeJournee: typeJournee(j.typeJournee),
      };
    });
}

/**
 * Jours exposés : ceux de l'édition, sinon (archive 2026 sans jours saisis)
 * ceux reconstruits par le module legacy.
 */
export function joursStructure(
  jours: EntreeJour[],
  legacy: LegacyEntree | null,
): JourStructure[] {
  if (jours.length > 0) return joursEdition(jours);
  return legacy ? joursLegacy(legacy) : [];
}

function competitions(
  e: EntreeStructure,
  jours: JourStructure[],
): CompetitionStructure[] {
  const joursParType = new Map<TypeCompetition, Set<string>>();
  for (const m of e.matchs) {
    const type = competitionDeNumMatch(m.numMatch);
    const set = joursParType.get(type) ?? new Set<string>();
    const code = jourDeDate(jours, dateParis(m.dateHeure));
    if (code) set.add(code);
    joursParType.set(type, set);
  }
  const out: CompetitionStructure[] = [];
  const j5 = joursParType.get('5v5');
  if (j5) {
    out.push({
      type: '5v5',
      dureeMatchMin: e.edition.dureeMatchPouleMin,
      dureeMatchFinaleMin: e.edition.dureeMatchFinalMin,
      jours: codesJoursOrdonnes(jours, j5),
    });
  }
  const j3 = joursParType.get('3v3');
  if (j3) {
    out.push({
      type: '3v3',
      // L'édition ne porte aucune durée 3v3 (Arch K8) : convention isolée dans le module legacy.
      dureeMatchMin: DUREES_LEGACY.match3v3Min,
      dureeMatchFinaleMin: null,
      jours: codesJoursOrdonnes(jours, j3),
    });
  }
  return out;
}

function activitesCatalogue(
  e: EntreeStructure,
  jours: JourStructure[],
): ActiviteStructure[] {
  const joursParActivite = new Map<number, Set<string>>();
  for (const c of e.creneauxAffectes) {
    const set = joursParActivite.get(c.activiteId) ?? new Set<string>();
    const code = jourDeDate(jours, dateCalendaire(c.date));
    if (code) set.add(code);
    joursParActivite.set(c.activiteId, set);
  }
  return e.activites
    .filter((a) => joursParActivite.has(a.id))
    .sort((a, b) => a.id - b.id)
    .map((a) => ({
      id: a.id,
      label: a.label,
      dureeParEquipeMin: a.dureeParEquipeMin,
      jours: codesJoursOrdonnes(jours, joursParActivite.get(a.id)!),
    }));
}

function phasesGraphe(
  graphe: EntreeGraphe,
  jours: EntreeJour[],
  codesParGroupe: Map<number, string>,
): PhaseStructure[] {
  const jourParId = new Map(jours.map((j) => [j.id, j]));
  const infos = naturesGroupes({
    phases: graphe.phases,
    groupes: graphe.groupes,
    liens: graphe.liens,
  });
  return [...graphe.phases]
    .sort((a, b) => a.ordre - b.ordre)
    .map((p) => ({
      id: p.id,
      nom: p.nom,
      ordre: p.ordre,
      jours: p.editionJourIds
        .map((id) => jourParId.get(id))
        .filter((j): j is EntreeJour => j != null)
        .sort((a, b) => a.numeroJour - b.numeroJour)
        .map((j) => codeJour(j.numeroJour)),
      groupes: graphe.groupes
        .filter((g) => g.phaseId === p.id)
        .sort((a, b) => a.ordre - b.ordre)
        .map((g) => {
          const info = infos.get(g.id);
          return {
            id: g.id,
            nom: g.nom,
            ordre: g.ordre,
            code: codesParGroupe.get(g.id) ?? null,
            nature: info?.nature ?? null,
            formule: info?.formule ?? null,
            nbPlaces: g.nbPlaces,
            placeMin: info?.placeMin ?? null,
            placeMax: info?.placeMax ?? null,
          };
        }),
    }));
}

export function construireStructure(e: EntreeStructure): StructureTournoi {
  const publie = planningPublie(
    e.edition.etape,
    e.edition.affichagePlanningPublic,
  );
  const jours = joursStructure(e.jours, e.legacy);
  if (!publie) {
    // D3 : rien ne fuit avant publication, sauf les jours (déjà publics via l'édition).
    return {
      editionId: e.edition.id,
      planningPublie: false,
      challenge: false,
      jours,
      competitions: [],
      activites: [],
      phases: [],
      matchsParEquipe: null,
    };
  }
  const activites = e.legacy
    ? activitesLegacy(e.legacy, jours)
    : activitesCatalogue(e, jours);
  let phases: PhaseStructure[] = [];
  if (e.graphe) phases = phasesGraphe(e.graphe, e.jours, e.codesParGroupe);
  else if (e.legacy) phases = phasesLegacy();
  return {
    editionId: e.edition.id,
    planningPublie: true,
    // D6 : remplace « ateliers non vides », toujours vrai (Arch K5).
    challenge: activites.some((a) => estActiviteChallenge(a.label)),
    jours,
    competitions: competitions(e, jours),
    activites,
    phases,
    matchsParEquipe: e.graphe
      ? matchsParEquipe({
          phases: e.graphe.phases,
          groupes: e.graphe.groupes,
          liens: e.graphe.liens,
          matchsParGroupe: e.matchsParGroupe ?? new Map<number, number>(),
        })
      : null,
  };
}
