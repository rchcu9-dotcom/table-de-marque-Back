import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { MatchPreparation } from '../../domain/entities/match-preparation.entity';
import {
  MATCH_PREPARATION_REPOSITORY,
  MatchPreparationRepository,
} from '../../domain/repositories/match-preparation.repository';
import {
  MatchPreparationView,
  toPreparationView,
} from '../mappers/match-preparation.view';

@Injectable()
export class GetMatchPreparationUseCase {
  constructor(
    @Inject(MATCH_PREPARATION_REPOSITORY)
    private readonly prepRepo: MatchPreparationRepository,
  ) {}

  async execute(numMatch: number): Promise<MatchPreparationView> {
    const [equipes, prep] = await Promise.all([
      this.prepRepo.findEquipesDuMatch(numMatch),
      this.prepRepo.findByNumMatch(numMatch),
    ]);
    if (!equipes) {
      throw new NotFoundException(`Match ${numMatch} introuvable`);
    }
    return toPreparationView(prep ?? MatchPreparation.vide(numMatch), equipes);
  }
}
