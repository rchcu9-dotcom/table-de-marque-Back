import { MatchStreamService } from '@/hooks/match-stream.service';
import { MatchLive } from '../../domain/entities/match-live.entity';

/** Diffuse l'état live d'un match (événement SSE `match-live`), comme le reste du module. */
export function emettreMatchLive(
  stream: MatchStreamService,
  ml: MatchLive,
): void {
  stream.emit({
    type: 'match-live',
    numMatch: ml.numMatch,
    etat: ml.etat,
    tempsEcouleSecondes: ml.tempsEcouleSecondes,
    chronoEnCours: ml.chronoEnCours,
    chronoDerniereMajAt: ml.chronoDerniereMajAt?.toISOString() ?? null,
    score1: ml.score1Cache,
    score2: ml.score2Cache,
    timestamp: Date.now(),
  });
}
