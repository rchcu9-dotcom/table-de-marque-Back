import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { MatchLive } from '../../domain/entities/match-live.entity';
import {
  TRANSACTION_MATCH,
  TransactionMatch,
} from '../../domain/repositories/transaction-match';
import { MatchLiveEtatService } from '../services/match-live-etat.service';
import { evenementMatch } from '../services/evenements-journal';
import { MatchStreamService } from '@/hooks/match-stream.service';

@Injectable()
export class PauserMatchUseCase {
  constructor(
    @Inject(TRANSACTION_MATCH)
    private readonly transaction: TransactionMatch,
    private readonly etatService: MatchLiveEtatService,
    private readonly streamService: MatchStreamService,
  ) {}

  async execute(numMatch: number): Promise<MatchLive> {
    const now = new Date();
    const updated = await this.transaction.executer(numMatch, async (ctx) => {
      const existing = ctx.live;
      if (!existing) {
        throw new NotFoundException(
          `MatchLive introuvable pour le match ${numMatch}`,
        );
      }

      const nextEtat = this.etatService.transition(existing.etat, 'pauser');

      const elapsed = this.computeElapsed(existing, now);

      const live = await ctx.matchLive.upsert(
        new MatchLive(
          numMatch,
          nextEtat,
          elapsed,
          false,
          now,
          existing.score1Cache,
          existing.score2Cache,
          existing.createdAt,
          now,
        ),
      );
      await ctx.journal.enregistrer(evenementMatch('CHRONO_ARRETE', live, now));
      return live;
    });

    this.streamService.emit({
      type: 'match-live',
      numMatch,
      etat: updated.etat,
      tempsEcouleSecondes: updated.tempsEcouleSecondes,
      chronoEnCours: updated.chronoEnCours,
      chronoDerniereMajAt: updated.chronoDerniereMajAt?.toISOString() ?? null,
      score1: updated.score1Cache,
      score2: updated.score2Cache,
      timestamp: Date.now(),
    });

    return updated;
  }

  private computeElapsed(existing: MatchLive, now: Date): number {
    if (!existing.chronoEnCours || !existing.chronoDerniereMajAt) {
      return existing.tempsEcouleSecondes;
    }
    const delta = Math.floor(
      (now.getTime() - existing.chronoDerniereMajAt.getTime()) / 1000,
    );
    return existing.tempsEcouleSecondes + Math.max(0, delta);
  }
}
