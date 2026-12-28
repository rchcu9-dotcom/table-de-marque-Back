import { Injectable, Logger } from '@nestjs/common';
import { ChallengeCacheService } from '@/infrastructure/persistence/challenge-cache.service';

/**
 * Après chaque saisie : recalcul du snapshot challenge, qui émet l'événement
 * SSE `challenge` (ChallengeStreamService) lu par les pages publiques.
 * Une erreur de recalcul n'annule jamais la saisie déjà écrite.
 */
@Injectable()
export class NotifierChallengeService {
  private readonly logger = new Logger(NotifierChallengeService.name);

  constructor(private readonly cache: ChallengeCacheService) {}

  notifier(): void {
    void this.cache
      .refresh(true)
      .catch((err: unknown) =>
        this.logger.warn(
          `Recalcul du challenge après saisie en échec : ${String(err)}`,
        ),
      );
  }
}
