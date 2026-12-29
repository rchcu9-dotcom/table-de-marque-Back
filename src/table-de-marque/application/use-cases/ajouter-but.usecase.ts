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
import { MatchStreamService } from '@/hooks/match-stream.service';
import { NotifierBut } from '@/notifications/domain/notifier-but';
import { AjouterButDto } from '../dto/ajouter-but.dto';
import {
  assertMatchSaisissable,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import { ReglesMatchService } from '../services/regles-match.service';
import { ControleSaisieService } from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';
import { evenementBut } from '../services/evenements-journal';

@Injectable()
export class AjouterButUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    private readonly streamService: MatchStreamService,
    private readonly reglesService: ReglesMatchService,
    private readonly controle: ControleSaisieService,
    @Inject(TRANSACTION_MATCH)
    private readonly transaction: TransactionMatch,
    private readonly notifier: NotifierBut,
  ) {}

  async execute(numMatch: number, dto: AjouterButDto): Promise<MatchLive> {
    await chargerMatchSaisissable(this.matchLiveRepo, numMatch);
    const regles = await this.reglesService.getRegles(numMatch);
    await this.controle.verifierBut(numMatch, dto, regles);

    const { live: updated, butId } = await this.transaction.executer(
      numMatch,
      async (ctx) => {
        assertMatchSaisissable(ctx.live, numMatch);
        const but = await ctx.buts.create({
          numMatch,
          equipeId: dto.equipeId,
          buteurId: dto.buteurId,
          assist1Id: dto.assist1Id ?? null,
          assist2Id: dto.assist2Id ?? null,
          tempsJeuSecondes: dto.tempsJeuSecondes,
        });
        const live = await ctx.matchLive.recomputeScore(numMatch);
        await ctx.journal.enregistrer(evenementBut('BUT_AJOUTE', but, live));
        return { live, butId: but.id };
      },
    );
    // Avant la diffusion : si elle échoue, les abonnés sont quand même prévenus.
    this.notifier.signaler({ butId, numMatch, ajouteAt: new Date() });
    emettreMatchLive(this.streamService, updated);
    return updated;
  }
}
