import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Subscription } from 'rxjs';

import { MatchCacheService } from '@/infrastructure/persistence/match-cache.service';
import { MatchStreamService } from './match-stream.service';

/**
 * Relit la liste des matchs dès qu'une action de la table de marque est enregistrée,
 * sans attendre le polling (MATCH_CACHE_REFRESH_MS). Si un statut ou un score a changé,
 * MatchCacheService diffuse l'événement `matches` aux pages publiques.
 */
@Injectable()
export class MatchLiveRefreshListener implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MatchLiveRefreshListener.name);
  private abonnement?: Subscription;

  constructor(
    private readonly stream: MatchStreamService,
    private readonly cache: MatchCacheService,
  ) {}

  onModuleInit(): void {
    this.abonnement = this.stream.observe().subscribe((event) => {
      if (event.type !== 'match-live' && event.type !== 'resultat-match')
        return;
      this.cache.refreshApresEcriture().catch((error: unknown) => {
        this.logger.error(
          `Relecture des matchs après le match ${event.numMatch} échouée : ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    });
  }

  onModuleDestroy(): void {
    this.abonnement?.unsubscribe();
  }
}
