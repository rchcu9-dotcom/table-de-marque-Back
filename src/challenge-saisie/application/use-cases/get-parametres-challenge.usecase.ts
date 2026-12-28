import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  type ParametresChallenge,
} from '../../domain/repositories/challenge-saisie.repository';
import { erreurs } from '../challenge-saisie.errors';

export type ParametresChallengeDto = ParametresChallenge & {
  /** Faux tant que la migration n'est pas appliquée (valeurs par défaut, non modifiables). */
  modifiable: boolean;
};

/** Pénalités du challenge d'une édition (Paramètres sportifs, ⚙ de l'écran challenge). */
@Injectable()
export class GetParametresChallengeUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
  ) {}

  async execute(editionId: number): Promise<ParametresChallengeDto> {
    if (!(await this.repo.editionExiste(editionId))) {
      throw erreurs.editionInconnue(editionId);
    }
    const [parametres, modifiable] = await Promise.all([
      this.repo.lireParametres(editionId),
      this.repo.parametresDisponibles(),
    ]);
    return { ...parametres, modifiable };
  }
}
