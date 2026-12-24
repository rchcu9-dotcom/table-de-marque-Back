import { Inject, Injectable } from '@nestjs/common';
import { MatchLive } from '../../domain/entities/match-live.entity';
import {
  TRANSACTION_MATCH,
  TransactionMatch,
} from '../../domain/repositories/transaction-match';
import { MatchStreamService } from '@/hooks/match-stream.service';
import {
  assertEvenementDuMatch,
  assertMatchSaisissable,
} from '../services/match-saisissable';
import { emettreMatchLive } from '../services/emettre-match-live';
import { evenementBut } from '../services/evenements-journal';

@Injectable()
export class SupprimerButUseCase {
  constructor(
    private readonly streamService: MatchStreamService,
    @Inject(TRANSACTION_MATCH)
    private readonly transaction: TransactionMatch,
  ) {}

  async execute(numMatch: number, id: number): Promise<MatchLive> {
    const updated = await this.transaction.executer(numMatch, async (ctx) => {
      assertMatchSaisissable(ctx.live, numMatch);
      const but = await ctx.buts.findById(id);
      assertEvenementDuMatch(but, numMatch, 'But', id);
      await ctx.buts.delete(id);
      const live = await ctx.matchLive.recomputeScore(numMatch);
      await ctx.journal.enregistrer(evenementBut('BUT_SUPPRIME', but, live));
      return live;
    });
    emettreMatchLive(this.streamService, updated);
    return updated;
  }
}
