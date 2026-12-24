import type {
  NouvelEvenement,
  ScoreEvenement,
  TypeBut,
  TypeDirect,
  TypePenalite,
} from '@/evenements/domain/evenement-match';
import { MatchBut } from '../../domain/entities/match-but.entity';
import { MatchLive } from '../../domain/entities/match-live.entity';
import { MatchPenalite } from '../../domain/entities/match-penalite.entity';

const scoreDe = (live: MatchLive): ScoreEvenement => ({
  equipe1: live.score1Cache,
  equipe2: live.score2Cache,
});

/** `live` : état du match APRÈS l'action. */
export function evenementMatch(
  type: Exclude<TypeDirect, 'RESULTAT_VALIDE' | 'RESULTAT_ROUVERT'>,
  live: MatchLive,
  survenuAt: Date,
): NouvelEvenement {
  return {
    type,
    numMatch: live.numMatch,
    score: scoreDe(live),
    survenuAt,
    tempsJeuSecondes:
      type === 'MATCH_ANNONCE' ? null : live.tempsEcouleSecondes,
  };
}

export function evenementBut(
  type: TypeBut,
  but: MatchBut,
  live: MatchLive,
): NouvelEvenement {
  return {
    type,
    numMatch: live.numMatch,
    score: scoreDe(live),
    but: {
      id: but.id,
      equipeId: but.equipeId,
      buteurId: but.buteurId,
      assistIds: [but.assist1Id, but.assist2Id].filter((id) => id !== null),
      tempsJeuSecondes: but.tempsJeuSecondes,
    },
  };
}

export function evenementPenalite(
  type: TypePenalite,
  penalite: MatchPenalite,
  live: MatchLive,
): NouvelEvenement {
  return {
    type,
    numMatch: live.numMatch,
    score: scoreDe(live),
    penalite: {
      id: penalite.id,
      equipeId: penalite.equipeId,
      joueurId: penalite.joueurId,
      typePenaliteCode: penalite.typePenaliteCode,
      dureeSecondes: penalite.dureeSecondes,
      tempsJeuSecondes: penalite.tempsJeuDebut,
    },
  };
}
