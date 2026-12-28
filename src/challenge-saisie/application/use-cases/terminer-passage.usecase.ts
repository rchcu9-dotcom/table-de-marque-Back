import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import type { FilChallenge } from '../../domain/fil-equipes';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import { GetFilChallengeUseCase } from './get-fil-challenge.usecase';
import { GetPassageEquipeUseCase } from './get-passage-equipe.usecase';

/**
 * « Terminer le passage » : refusé (409 PASSAGE_INCOMPLET) tant qu'un joueur ou
 * un gardien n'a pas tous ses ateliers saisis ou marqués absents. Renvoie le
 * fil, où l'équipe suivante devient « en cours ».
 */
@Injectable()
export class TerminerPassageUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
    private readonly passage: GetPassageEquipeUseCase,
    private readonly fil: GetFilChallengeUseCase,
  ) {}

  async execute(params: {
    taEquipeId: number;
    par: number;
  }): Promise<FilChallenge> {
    const ctx = await this.contexte.pourEcriture();
    if (!(await this.repo.passagesDisponibles())) {
      throw erreurs.passagesIndisponibles();
    }
    const passage = await this.passage.construire(ctx, params.taEquipeId);
    if (!passage.terminable) {
      throw erreurs.passageIncomplet(
        passage.manquants.joueurs,
        passage.manquants.gardiens,
      );
    }
    await this.repo.terminerPassage(
      ctx.editionId,
      params.taEquipeId,
      params.par,
    );
    this.notifier.notifier();
    return this.fil.execute();
  }
}
