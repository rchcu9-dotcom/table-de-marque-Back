import { Inject, Injectable } from '@nestjs/common';
import { NotifierAppel } from '@/notifications/domain/notifier-appel';
import { ACTIVITE_CHALLENGE } from '@/notifications/domain/types';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import type { FilChallenge } from '../../domain/fil-equipes';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { erreurs } from '../challenge-saisie.errors';
import { GetFilChallengeUseCase } from './get-fil-challenge.usecase';

/** « Appeler au challenge » : horodate l'appel (le premier est conservé). */
@Injectable()
export class AppelerEquipeUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly fil: GetFilChallengeUseCase,
    private readonly notifier: NotifierAppel,
  ) {}

  async execute(params: {
    taEquipeId: number;
    par: number;
  }): Promise<FilChallenge> {
    const ctx = await this.contexte.pourEcriture();
    if (!(await this.repo.passagesDisponibles())) {
      throw erreurs.passagesIndisponibles();
    }
    if (!(await this.repo.lireEquipe(params.taEquipeId))) {
      throw erreurs.equipeInconnue(params.taEquipeId);
    }
    const nouveau = await this.repo.appelerEquipe(
      ctx.editionId,
      params.taEquipeId,
      params.par,
    );
    if (nouveau) {
      this.notifier.signaler({
        type: 'CHALLENGE_J1',
        activite: ACTIVITE_CHALLENGE,
        taEquipeId: params.taEquipeId,
        appelAt: new Date(),
      });
    }
    return this.fil.execute();
  }
}
