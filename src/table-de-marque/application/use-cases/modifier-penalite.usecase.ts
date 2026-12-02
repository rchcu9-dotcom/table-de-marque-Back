import { Inject, Injectable } from '@nestjs/common';
import { MatchPenalite } from '../../domain/entities/match-penalite.entity';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  MATCH_PENALITE_REPOSITORY,
  MatchPenaliteRepository,
} from '../../domain/repositories/match-penalite.repository';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { ModifierPenaliteDto } from '../dto/modifier-penalite.dto';
import {
  assertEvenementDuMatch,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import { ReglesMatchService } from '../services/regles-match.service';
import { ControleSaisieService } from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';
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
  ) {}

  async execute(
    numMatch: number,
    id: number,
    dto: ModifierPenaliteDto,
  ): Promise<MatchPenalite> {
    const existing = await chargerMatchSaisissable(
      this.matchLiveRepo,
      numMatch,
    );
    assertEvenementDuMatch(
      await this.matchPenaliteRepo.findById(id),
      numMatch,
      'Pénalité',
      id,
    );

    const regles = await this.reglesService.getRegles(numMatch);
    const saisie = saisiePenaliteAvecDuree(dto, regles);
    await this.controle.verifierPenalite(numMatch, saisie, regles);

    const penalite = await this.matchPenaliteRepo.update(id, saisie);

    emettreMatchLive(this.streamService, existing);
    return penalite;
  }
}
