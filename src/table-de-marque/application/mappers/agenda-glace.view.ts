import { formatParisIso } from '@/infrastructure/persistence/mysql/date-paris.utils';
import { MatchLive } from '../../domain/entities/match-live.entity';
import {
  AgendaLigne,
  JourTournoi,
} from '../../domain/repositories/agenda-glace.repository';
import { estResultatAcquis } from '../services/resultat-acquis';

export type AgendaEquipeView = { nom: string; connue: boolean };

export type AgendaMatchView = {
  type: 'match';
  numMatch: number;
  debut: string;
  jour: JourTournoi | null;
  surface: 'GG' | 'PG';
  competitionType: '5v5' | '3v3';
  pouleCode: string | null;
  pouleName: string | null;
  phase: 'brassage' | 'qualification' | 'finales' | null;
  equipe1: AgendaEquipeView;
  equipe2: AgendaEquipeView;
  /** MatchLiveEtat ; 'PLANIFIE' sans ligne match_live. */
  etat: string;
  resultatAcquis: boolean;
  score1: number | null;
  score2: number | null;
};

export type AgendaSurfacageView = {
  type: 'surfacage';
  /** NUM_MATCH technique de la ligne SURFACAGE : jamais affiché. */
  numLigne: number;
  debut: string;
  jour: JourTournoi | null;
  surface: 'GG';
};

export type AgendaGlaceItem = AgendaMatchView | AgendaSurfacageView;

/**
 * Fusionne les lignes TA_MATCHS avec l'état live, puis trie par heure de début
 * (à heure égale, par numéro).
 */
export function toAgendaView(
  lignes: AgendaLigne[],
  lives: MatchLive[],
): AgendaGlaceItem[] {
  const liveParNum = new Map(lives.map((l) => [l.numMatch, l]));

  const items = lignes.map(
    (ligne): { tri: [number, number]; item: AgendaGlaceItem } => {
      if (ligne.type === 'surfacage') {
        return {
          tri: [ligne.debut.getTime(), ligne.numLigne],
          item: {
            type: 'surfacage',
            numLigne: ligne.numLigne,
            debut: formatParisIso(ligne.debut),
            jour: ligne.jour,
            surface: ligne.surface,
          },
        };
      }

      const live = liveParNum.get(ligne.numMatch) ?? null;
      return {
        tri: [ligne.debut.getTime(), ligne.numMatch],
        item: {
          type: 'match',
          numMatch: ligne.numMatch,
          debut: formatParisIso(ligne.debut),
          jour: ligne.jour,
          surface: ligne.surface,
          competitionType: ligne.competitionType,
          pouleCode: ligne.pouleCode,
          pouleName: ligne.pouleName,
          phase: ligne.phase,
          equipe1: { nom: ligne.equipe1Nom, connue: ligne.equipeId1 !== null },
          equipe2: { nom: ligne.equipe2Nom, connue: ligne.equipeId2 !== null },
          etat: live?.etat ?? 'PLANIFIE',
          resultatAcquis: estResultatAcquis(
            live?.etat ?? null,
            ligne.etatTaMatchs,
          ),
          // Score live (journal) s'il existe, sinon celui de TA_MATCHS (données héritées).
          score1: live ? live.score1Cache : ligne.score1,
          score2: live ? live.score2Cache : ligne.score2,
        },
      };
    },
  );

  return items
    .sort((a, b) => a.tri[0] - b.tri[0] || a.tri[1] - b.tri[1])
    .map((x) => x.item);
}
