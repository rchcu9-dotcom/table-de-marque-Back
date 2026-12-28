import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  type ParametresChallenge,
} from '../../domain/repositories/challenge-saisie.repository';
import { PENALITE_MAX_S, PENALITE_MIN_S } from '../../domain/atelier-saisie';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import type { ParametresChallengeDto } from './get-parametres-challenge.usecase';

const valide = (v: number | undefined) =>
  v === undefined ||
  (Number.isInteger(v) && v >= PENALITE_MIN_S && v <= PENALITE_MAX_S);

/**
 * Modifie les pénalités d'une édition. Un changement de la pénalité porte
 * recalcule le classement public (SSE) : le résultat retenu de la glisse est
 * calculé à la lecture, jamais stocké.
 */
@Injectable()
export class UpdateParametresChallengeUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly notifier: NotifierChallengeService,
  ) {}

  async execute(
    editionId: number,
    p: Partial<ParametresChallenge>,
  ): Promise<ParametresChallengeDto> {
    if (!valide(p.penalitePorteS) || !valide(p.penaliteButS)) {
      throw erreurs.penaliteInvalide();
    }
    if (!(await this.repo.editionExiste(editionId))) {
      throw erreurs.editionInconnue(editionId);
    }
    if (!(await this.repo.parametresDisponibles())) {
      throw erreurs.parametresIndisponibles();
    }
    const avant = await this.repo.lireParametres(editionId);
    const apres = await this.repo.ecrireParametres(editionId, {
      ...(p.penalitePorteS !== undefined
        ? { penalitePorteS: p.penalitePorteS }
        : {}),
      ...(p.penaliteButS !== undefined ? { penaliteButS: p.penaliteButS } : {}),
    });
    if (
      avant.penalitePorteS !== apres.penalitePorteS ||
      avant.penaliteButS !== apres.penaliteButS
    ) {
      this.notifier.notifier();
    }
    return { ...apres, modifiable: true };
  }
}
