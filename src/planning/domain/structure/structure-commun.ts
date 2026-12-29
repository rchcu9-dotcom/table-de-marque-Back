/**
 * Types et règles élémentaires partagés par `structure-tournoi`,
 * `creneaux-publics` et `legacy-structure-2026` (évite un import circulaire).
 */
import type { FormuleGroupe, NatureGroupe } from './nature-groupes';
import type { MatchsParEquipe } from './matchs-par-equipe';

export type { MatchsParEquipe } from './matchs-par-equipe';

export type TypeJournee = '5V5' | '3V3' | 'MIXTE';

export type JourStructure = {
  code: string;
  numero: number;
  /** YYYY-MM-DD */
  date: string;
  /** Jour de la semaine fr-FR, ex. « Samedi » */
  libelle: string;
  /** HH:mm (Paris) */
  heureDebut: string;
  heureFin: string;
  typeJournee: TypeJournee;
};

export type TypeCompetition = '5v5' | '3v3';

export type CompetitionStructure = {
  type: TypeCompetition;
  dureeMatchMin: number;
  dureeMatchFinaleMin: number | null;
  jours: string[];
};

export type ActiviteStructure = {
  id: number;
  label: string;
  dureeParEquipeMin: number;
  jours: string[];
};

export type GroupeStructure = {
  id: number;
  nom: string;
  ordre: number;
  /** Code poule (planning_match_groupes.code_poule) quand il est connu, sinon null. */
  code: string | null;
  /** Nature déduite du graphe (spec tournoi-5v5-selon-formule-sportive) ; null en legacy. */
  nature: NatureGroupe | null;
  formule: FormuleGroupe | null;
  nbPlaces: number | null;
  /** Places disputées, null si non déductibles sans ambiguïté. */
  placeMin: number | null;
  placeMax: number | null;
};

export type PhaseStructure = {
  id: number;
  nom: string;
  ordre: number;
  jours: string[];
  groupes: GroupeStructure[];
};

export type StructureTournoi = {
  editionId: number;
  planningPublie: boolean;
  challenge: boolean;
  jours: JourStructure[];
  competitions: CompetitionStructure[];
  activites: ActiviteStructure[];
  phases: PhaseStructure[];
  /**
   * Matchs joués par équipe sur le tournoi, du parcours le plus court au plus
   * long (spec ux-infos-coherence-avec-formule, Arch D1). null : legacy, planning
   * non publié ou ronde suisse non générée.
   */
  matchsParEquipe: MatchsParEquipe | null;
};

export type CreneauActivitePublic = {
  id: number;
  activiteId: number;
  activiteLabel: string;
  /** Code jour (« J1 »). */
  jour: string;
  /** ISO avec décalage de Paris. */
  debut: string;
  /** debut + dureeMin. */
  fin: string;
  /** ta_equipes.ID si connu, sinon null. */
  equipeId: number | null;
  /** Nom de l'équipe ou libellé placeholder (« 1er Poule A »). */
  equipeNom: string;
  /**
   * Spec planning-repas-j2-conflits-phases-finales (R2) : vrai quand l'équipe
   * est connue mais qu'un match dont les équipes ne sont pas encore déterminées
   * (« 1er Poule A »…) chevauche le créneau — l'horaire peut changer
   * selon le classement. Absent (ou faux) sinon.
   */
  horaireIncertain?: boolean;
};

/** Miroir back de `isPlanningPublie` (front `utils/inscriptionMenus.ts`). */
export function planningPublie(
  etape: string | null | undefined,
  affichagePlanningPublic: boolean | null | undefined,
): boolean {
  if (etape === 'TOURNOI_DEMARRE') return true;
  return etape === 'CLOTUREE' && affichagePlanningPublic === true;
}

export function codeJour(numero: number): string {
  return `J${numero}`;
}

const JOUR_SEMAINE = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  timeZone: 'Europe/Paris',
});

/** « Samedi » : jour de la semaine en français (Europe/Paris), majuscule initiale. */
export function libelleJourFr(date: Date): string {
  const brut = JOUR_SEMAINE.format(date);
  return brut.charAt(0).toUpperCase() + brut.slice(1);
}

/** Libellé d'une date calendaire 'YYYY-MM-DD' (lue à midi UTC : pas de changement de jour). */
export function libelleJourDeDate(dateIso: string): string {
  return libelleJourFr(new Date(`${dateIso}T12:00:00Z`));
}

function sansAccents(texte: string): string {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Activité « challenge » : libellé contenant « challenge », sans casse ni accents (Arch D6). */
export function estActiviteChallenge(
  label: string | null | undefined,
): boolean {
  if (!label) return false;
  return sansAccents(label).toLowerCase().includes('challenge');
}

/** Activité « repas » : libellé contenant « repas », sans casse ni accents. */
export function estActiviteRepas(label: string | null | undefined): boolean {
  if (!label) return false;
  return sansAccents(label).toLowerCase().includes('repas');
}

/** Règle de stockage TA_MATCHS inchangée : NUM_MATCH > 100 → 3v3. */
export function competitionDeNumMatch(numMatch: number): TypeCompetition {
  return numMatch > 100 ? '3v3' : '5v5';
}

/** Code du jour d'une date 'YYYY-MM-DD', ou null. */
export function jourDeDate(
  jours: JourStructure[],
  date: string,
): string | null {
  return jours.find((j) => j.date === date)?.code ?? null;
}

/** Codes de jours présents dans `codes`, dans l'ordre des jours. */
export function codesJoursOrdonnes(
  jours: JourStructure[],
  codes: Set<string>,
): string[] {
  return jours.filter((j) => codes.has(j.code)).map((j) => j.code);
}
