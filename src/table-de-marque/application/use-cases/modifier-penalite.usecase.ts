import { Inject, Injectable } from '@nestjs/common';
import { MatchPenalite } from '../../domain/entities/match-penalite.entity';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  TRANSACTION_MATCH,
  TransactionMatch,
} from '../../domain/repositories/transaction-match';
import {
  MATCH_PENALITE_REPOSITORY,
  MatchPenaliteRepository,
} from '../../domain/repositories/match-penalite.repository';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { ModifierPenaliteDto } from '../dto/modifier-penalite.dto';
import {
  assertEvenementDuMatch,
  assertMatchSaisissable,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import { ReglesMatchService } from '../services/regles-match.service';
import { ControleSaisieService } from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';
import { evenementPenalite } from '../services/evenements-journal';
import { saisiePenaliteAvecDuree } from './ajouter-penalite.usecase';

/** Correction d'une pénalité (spec §2.4) : même id, événement SSE `match-live`. */
@Injectable()
export class ModifierPenaliteUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(MATCH_PENALITE_REPOSITORY)
    private readonly matchPenaliteRepo: MatchPenaliteRepository,
    private readonly streamService: MatchStreamService,
    private readonly reglesService: ReglesMatchService,
    private readonly controle: ControleSaisieService,
    @Inject(TRANSACTION_MATCH)
    private readonly transaction: TransactionMatch,
  ) {}

  async execute(
    numMatch: number,
    id: number,
    dto: ModifierPenaliteDto,
  ): Promise<MatchPenalite> {
    await chargerMatchSaisissable(this.matchLiveRepo, numMatch);
    assertEvenementDuMatch(
      await this.matchPenaliteRepo.findById(id),
      numMatch,
      'Pénalité',
      id,
    );

    const regles = await this.reglesService.getRegles(numMatch);
    const saisie = saisiePenaliteAvecDuree(dto, regles);
    await this.controle.verifierPenalite(numMatch, saisie, regles);

    const { live, penalite } = await this.transaction.executer(
      numMatch,
      async (ctx) => {
        const live = assertMatchSaisissable(ctx.live, numMatch);
        assertEvenementDuMatch(
          await ctx.penalites.findById(id),
          numMatch,
          'Pénalité',
          id,
        );
        const corrigee = await ctx.penalites.update(id, saisie);
        await ctx.journal.enregistrer(
          evenementPenalite('PENALITE_MODIFIEE', corrigee, live),
        );
        return { live, penalite: corrigee };
      },
    );

    emettreMatchLive(this.streamService, live);
    return penalite;
  }
}
