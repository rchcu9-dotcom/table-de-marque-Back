import {
  AgendaLigneMatch,
  AgendaLigneSurfacage,
} from '../../../domain/repositories/agenda-glace.repository';

/** Instant à l'heure de Paris un jour d'été (UTC+2). */
export const paris = (hhmm: string, jour = '2027-05-22') =>
  new Date(`${jour}T${hhmm}:00+02:00`);

export function ligneMatch(
  numMatch: number,
  hhmm: string,
  overrides: Partial<AgendaLigneMatch> = {},
): AgendaLigneMatch {
  return {
    type: 'match',
    numMatch,
    debut: paris(hhmm),
    jour: 'J1',
    surface: 'GG',
    competitionType: '5v5',
    pouleCode: 'A',
    pouleName: 'Poule A',
    phase: 'brassage',
    equipe1Nom: 'Rennes',
    equipe2Nom: 'Nantes',
    equipeId1: 10,
    equipeId2: 20,
    etatTaMatchs: '',
    score1: null,
    score2: null,
    ...overrides,
  };
}

export function ligneSurfacage(
  numLigne: number,
  hhmm: string,
  overrides: Partial<AgendaLigneSurfacage> = {},
): AgendaLigneSurfacage {
  return {
    type: 'surfacage',
    numLigne,
    debut: paris(hhmm),
    jour: 'J1',
    surface: 'GG',
    ...overrides,
  };
}
