import { Inject, Injectable } from '@nestjs/common';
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
import { evenementPenalite } from '../services/evenements-journal';

@Injectable()
export class SupprimerPenaliteUseCase {
  constructor(
    private readonly streamService: MatchStreamService,
    @Inject(TRANSACTION_MATCH)
    private readonly transaction: TransactionMatch,
  ) {}

  async execute(numMatch: number, id: number): Promise<void> {
    const match = await this.transaction.executer(numMatch, async (ctx) => {
      const live = assertMatchSaisissable(ctx.live, numMatch);
      const penalite = await ctx.penalites.findById(id);
      assertEvenementDuMatch(penalite, numMatch, 'Pénalité', id);
      await ctx.penalites.delete(id);
      await ctx.journal.enregistrer(
        evenementPenalite('PENALITE_SUPPRIMEE', penalite, live),
      );
      return live;
    });

    emettreMatchLive(this.streamService, match);
  }
}
