import { Injectable, Logger } from '@nestjs/common';
import { TaCacheInvalidator } from '../../domain/repositories/ta-cache-invalidator';
import { CacheSnapshotService } from '@/infrastructure/cache/cache.snapshot.service';
import { CacheWarmupService } from '@/infrastructure/cache/cache.module';

/**
 * Adaptateur du port TaCacheInvalidator (architecture B10) : vide le cache
 * SWR et l'instantané en base, puis relance un préchauffage en tâche de fond
 * (une erreur de préchauffage n'annule jamais la bascule déjà écrite).
 */
@Injectable()
export class TaCacheInvalidatorAdapter extends TaCacheInvalidator {
  private readonly logger = new Logger(TaCacheInvalidatorAdapter.name);

  constructor(
    private readonly snapshots: CacheSnapshotService,
    private readonly warmup: CacheWarmupService,
  ) {
    super();
  }

  async invaliderTout(): Promise<void> {
    await this.snapshots.invalider();
    void this.warmup
      .rechauffer()
      .catch((err: unknown) =>
        this.logger.warn(
          `Préchauffage après invalidation en échec : ${String(err)}`,
        ),
      );
  }
}
