import { Inject, Injectable } from '@nestjs/common';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import { controlerButs } from '@/domain/challenge/services/mitraillette';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import {
  CHALLENGE_MITRAILLETTE_REPOSITORY,
  ChallengeMitrailletteRepository,
} from '../../domain/repositories/challenge-mitraillette.repository';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import type { MitrailletteDto } from '../dto/mitraillette.dto';
import { GetMitrailletteUseCase } from './get-mitraillette.usecase';

/**
 * Buts encaissés à la mitraillette. « Repasser » est le même appel : la
 * dernière saisie est retenue, la précédente reste dans la trace.
 */
@Injectable()
export class EnregistrerMitrailletteUseCase {
  constructor(
    @Inject(CHALLENGE_MITRAILLETTE_REPOSITORY)
    private readonly repo: ChallengeMitrailletteRepository,
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly saisies: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
    private readonly mitraillette: GetMitrailletteUseCase,
  ) {}

  async execute(params: {
    taJoueurId: number;
    buts: unknown;
    saisiPar: number;
  }): Promise<{ saisieId: number; mitraillette: MitrailletteDto }> {
    const ctx = await this.contexte.pourEcriture();
    const joueur = await this.saisies.lireJoueur(params.taJoueurId);
    if (!joueur) throw erreurs.joueurInconnu(params.taJoueurId);
    if (!estGardien({ POSITION: joueur.position })) throw erreurs.horsPoste();
    const controle = controlerButs(params.buts);
    if (!controle.ok) throw erreurs.buts(controle.code, controle.message);

    const { saisieId } = await this.repo.enregistrerButs({
      editionId: ctx.editionId,
      taJoueurId: joueur.id,
      taEquipeId: joueur.equipeId,
      buts: controle.buts,
      saisiPar: params.saisiPar,
    });
    this.notifier.notifier();
    return { saisieId, mitraillette: await this.mitraillette.construire(ctx) };
  }
}
