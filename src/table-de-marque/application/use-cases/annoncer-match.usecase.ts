import { Inject, Injectable } from '@nestjs/common';
import { MatchLive } from '../../domain/entities/match-live.entity';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  TRANSACTION_MATCH,
  TransactionMatch,
} from '../../domain/repositories/transaction-match';
import { MatchLiveEtatService } from '../services/match-live-etat.service';
import { evenementMatch } from '../services/evenements-journal';
import { MatchStreamService } from '@/hooks/match-stream.service';

@Injectable()
export class AnnoncerMatchUseCase {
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
      const current = existing ?? this.buildDefault(numMatch, now);

      const nextEtat = this.etatService.transition(current.etat, 'annoncer');

      const live = await ctx.matchLive.upsert(
        new MatchLive(
          numMatch,
          nextEtat,
          current.tempsEcouleSecondes,
          false,
          current.chronoDerniereMajAt,
          current.score1Cache,
          current.score2Cache,
          existing ? current.createdAt : now,
          now,
        ),
      );
      await ctx.journal.enregistrer(evenementMatch('MATCH_ANNONCE', live, now));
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

  private buildDefault(numMatch: number, now: Date): MatchLive {
    return new MatchLive(
      numMatch,
      MatchLiveEtat.PLANIFIE,
      0,
      false,
      null,
      0,
      0,
      now,
      now,
    );
  }
}
