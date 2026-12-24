import { Inject, Injectable } from '@nestjs/common';
import { MatchLive } from '../../domain/entities/match-live.entity';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  TRANSACTION_MATCH,
  TransactionMatch,
} from '../../domain/repositories/transaction-match';
import {
  MATCH_BUT_REPOSITORY,
  MatchButRepository,
} from '../../domain/repositories/match-but.repository';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { ModifierButDto } from '../dto/modifier-but.dto';
import {
  assertEvenementDuMatch,
  assertMatchSaisissable,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import { ReglesMatchService } from '../services/regles-match.service';
import { ControleSaisieService } from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';
import { evenementBut } from '../services/evenements-journal';

/**
 * Correction d'un but (spec §2.4) : même id, score recalculé depuis le journal,
 * événement SSE `match-live` (critère 3).
 */
@Injectable()
export class ModifierButUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(MATCH_BUT_REPOSITORY)
    private readonly matchButRepo: MatchButRepository,
    private readonly streamService: MatchStreamService,
    private readonly reglesService: ReglesMatchService,
    private readonly controle: ControleSaisieService,
    @Inject(TRANSACTION_MATCH)
    private readonly transaction: TransactionMatch,
  ) {}

  async execute(
    numMatch: number,
    id: number,
    dto: ModifierButDto,
  ): Promise<MatchLive> {
    await chargerMatchSaisissable(this.matchLiveRepo, numMatch);
    assertEvenementDuMatch(
      await this.matchButRepo.findById(id),
      numMatch,
      'But',
      id,
    );

    const regles = await this.reglesService.getRegles(numMatch);
    await this.controle.verifierBut(numMatch, dto, regles);

    const updated = await this.transaction.executer(numMatch, async (ctx) => {
      assertMatchSaisissable(ctx.live, numMatch);
      assertEvenementDuMatch(await ctx.buts.findById(id), numMatch, 'But', id);
      const but = await ctx.buts.update(id, {
        equipeId: dto.equipeId,
        buteurId: dto.buteurId,
        assist1Id: dto.assist1Id ?? null,
        assist2Id: dto.assist2Id ?? null,
        tempsJeuSecondes: dto.tempsJeuSecondes,
      });
      const live = await ctx.matchLive.recomputeScore(numMatch);
      await ctx.journal.enregistrer(evenementBut('BUT_MODIFIE', but, live));
      return live;
    });
    emettreMatchLive(this.streamService, updated);
    return updated;
  }
}
