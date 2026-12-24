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
import { MatchStreamService } from '@/hooks/match-stream.service';
import { AjouterPenaliteDto } from '../dto/ajouter-penalite.dto';
import {
  assertMatchSaisissable,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import {
  ReglesMatch,
  ReglesMatchService,
} from '../services/regles-match.service';
import {
  ControleSaisieService,
  SaisiePenalite,
} from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';
import { evenementPenalite } from '../services/evenements-journal';

/**
 * Durée effective : celle saisie, sinon la durée par défaut du type pour l'édition
 * (critère 2 : mineure U11 = 60 s). Type inconnu : 0, refusé ensuite par le contrôle.
 */
export function saisiePenaliteAvecDuree(
  dto: AjouterPenaliteDto,
  regles: ReglesMatch,
): SaisiePenalite {
  const defaut = regles.typesPenalite.find(
    (t) => t.code === dto.typePenaliteCode,
  )?.dureeSecondesDefaut;
  return {
    equipeId: dto.equipeId,
    joueurId: dto.joueurId,
    typePenaliteCode: dto.typePenaliteCode,
    dureeSecondes: dto.dureeSecondes ?? defaut ?? 0,
    tempsJeuDebut: dto.tempsJeuDebut,
  };
}

@Injectable()
export class AjouterPenaliteUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    private readonly streamService: MatchStreamService,
    private readonly reglesService: ReglesMatchService,
    private readonly controle: ControleSaisieService,
    @Inject(TRANSACTION_MATCH)
    private readonly transaction: TransactionMatch,
  ) {}

  async execute(
    numMatch: number,
    dto: AjouterPenaliteDto,
  ): Promise<MatchPenalite> {
    await chargerMatchSaisissable(this.matchLiveRepo, numMatch);
    const regles = await this.reglesService.getRegles(numMatch);
    const saisie = saisiePenaliteAvecDuree(dto, regles);
    await this.controle.verifierPenalite(numMatch, saisie, regles);

    const { live, penalite } = await this.transaction.executer(
      numMatch,
      async (ctx) => {
        const live = assertMatchSaisissable(ctx.live, numMatch);
        const creee = await ctx.penalites.create({ numMatch, ...saisie });
        await ctx.journal.enregistrer(
          evenementPenalite('PENALITE_AJOUTEE', creee, live),
        );
        return { live, penalite: creee };
      },
    );

    emettreMatchLive(this.streamService, live);
    return penalite;
  }
}
