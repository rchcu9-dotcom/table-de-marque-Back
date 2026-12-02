export const AGENDA_GLACE_REPOSITORY = Symbol('AGENDA_GLACE_REPOSITORY');

export type JourTournoi = 'J1' | 'J2' | 'J3';

/** Ligne match de TA_MATCHS, enrichie (jour, poule, phase), sans état live. */
export type AgendaLigneMatch = {
  type: 'match';
  numMatch: number;
  debut: Date;
  jour: JourTournoi | null;
  surface: 'GG' | 'PG';
  competitionType: '5v5' | '3v3';
  pouleCode: string | null;
  pouleName: string | null;
  phase: 'brassage' | 'qualification' | 'finales' | null;
  equipe1Nom: string;
  equipe2Nom: string;
  /** null : place non résolue (libellé « 1er Poule A »…). */
  equipeId1: number | null;
  equipeId2: number | null;
  /** TA_MATCHS.ETAT ('x' = terminé, données héritées). */
  etatTaMatchs: string;
  score1: number | null;
  score2: number | null;
};

/**
 * Ligne SURFACAGE de TA_MATCHS. Elle porte son propre NUM_MATCH, purement
 * technique : il n'est jamais affiché.
 */
export type AgendaLigneSurfacage = {
  type: 'surfacage';
  numLigne: number;
  debut: Date;
  jour: JourTournoi | null;
  surface: 'GG';
};

export type AgendaLigne = AgendaLigneMatch | AgendaLigneSurfacage;

export abstract class AgendaGlaceRepository {
  /** Matchs 5v5/3v3 et surfaçages du tournoi, lus dans TA_MATCHS (sans cache). */
  abstract findLignes(): Promise<AgendaLigne[]>;
}
