import { NotFoundException } from '@nestjs/common';
import { MatchLive } from '../../domain/entities/match-live.entity';
import { MatchLiveRepository } from '../../domain/repositories/match-live.repository';
import { assertSaisieAutorisee } from './saisie-autorisee';

/** Charge le match live (404 s'il n'existe pas) et vérifie que la saisie est permise (409). */
export async function chargerMatchSaisissable(
  repo: MatchLiveRepository,
  numMatch: number,
): Promise<MatchLive> {
  const ml = await repo.findByNumMatch(numMatch);
  if (!ml) {
    throw new NotFoundException(
      `MatchLive introuvable pour le match ${numMatch}`,
    );
  }
  assertSaisieAutorisee(ml.etat);
  return ml;
}

/** 404 si l'événement n'existe pas ou n'appartient pas au match. */
export function assertEvenementDuMatch<T extends { numMatch: number }>(
  evenement: T | null,
  numMatch: number,
  libelle: string,
  id: number,
): asserts evenement is T {
  if (!evenement || evenement.numMatch !== numMatch) {
    throw new NotFoundException(
      `${libelle} ${id} introuvable pour le match ${numMatch}`,
    );
  }
}
