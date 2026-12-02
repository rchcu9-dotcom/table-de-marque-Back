import { Inject, Injectable } from '@nestjs/common';
import { MatchLive } from '../../domain/entities/match-live.entity';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  MATCH_BUT_REPOSITORY,
  MatchButRepository,
} from '../../domain/repositories/match-but.repository';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { ModifierButDto } from '../dto/modifier-but.dto';
import {
  assertEvenementDuMatch,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import { ReglesMatchService } from '../services/regles-match.service';
import { ControleSaisieService } from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';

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

    await this.matchButRepo.update(id, {
      equipeId: dto.equipeId,
      buteurId: dto.buteurId,
      assist1Id: dto.assist1Id ?? null,
      assist2Id: dto.assist2Id ?? null,
      tempsJeuSecondes: dto.tempsJeuSecondes,
    });

    const updated = await this.matchLiveRepo.recomputeScore(numMatch);
    emettreMatchLive(this.streamService, updated);
    return updated;
  }
}
