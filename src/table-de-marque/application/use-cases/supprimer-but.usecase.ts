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
import {
  assertEvenementDuMatch,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import { emettreMatchLive } from '../services/emettre-match-live';

@Injectable()
export class SupprimerButUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(MATCH_BUT_REPOSITORY)
    private readonly matchButRepo: MatchButRepository,
    private readonly streamService: MatchStreamService,
  ) {}

  async execute(numMatch: number, id: number): Promise<MatchLive> {
    await chargerMatchSaisissable(this.matchLiveRepo, numMatch);
    assertEvenementDuMatch(
      await this.matchButRepo.findById(id),
      numMatch,
      'But',
      id,
    );

    await this.matchButRepo.delete(id);

    const updated = await this.matchLiveRepo.recomputeScore(numMatch);
    emettreMatchLive(this.streamService, updated);
    return updated;
  }
}
