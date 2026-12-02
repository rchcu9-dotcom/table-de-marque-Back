import { Inject, Injectable } from '@nestjs/common';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  MATCH_PENALITE_REPOSITORY,
  MatchPenaliteRepository,
} from '../../domain/repositories/match-penalite.repository';
import { MatchStreamService } from '@/hooks/match-stream.service';
import {
  assertEvenementDuMatch,
  chargerMatchSaisissable,
} from '../services/match-saisissable';
import { emettreMatchLive } from '../services/emettre-match-live';

@Injectable()
export class SupprimerPenaliteUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(MATCH_PENALITE_REPOSITORY)
    private readonly matchPenaliteRepo: MatchPenaliteRepository,
    private readonly streamService: MatchStreamService,
  ) {}

  async execute(numMatch: number, id: number): Promise<void> {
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

    await this.matchPenaliteRepo.delete(id);

    emettreMatchLive(this.streamService, existing);
  }
}
