import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  type EquipeChallenge,
} from '../../domain/repositories/challenge-saisie.repository';

/**
 * Liste des équipes pour l'écran Challenge, triées par heure de créneau
 * challenge puis par nom. Le fil des équipes (précédente / en cours / suivantes,
 * créneaux planning J1) relève de la feature 1.
 */
@Injectable()
export class GetEquipesChallengeUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
  ) {}

  execute(): Promise<EquipeChallenge[]> {
    return this.repo.listerEquipes();
  }
}
