import { Inject, Injectable } from '@nestjs/common';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import { ATELIER_MITRAILLETTE } from '@/domain/challenge/services/mitraillette';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  cleSaisie,
} from '../../domain/repositories/challenge-saisie.repository';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import type { MitrailletteDto } from '../dto/mitraillette.dto';
import { GetMitrailletteUseCase } from './get-mitraillette.usecase';

/**
 * « Absent » / « Le faire passer » à la mitraillette. Sans effet sur un gardien
 * déjà passé, ni si l'état demandé est déjà le sien.
 */
@Injectable()
export class MarquerPresenceMitrailletteUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
    private readonly mitraillette: GetMitrailletteUseCase,
  ) {}

  async execute(params: {
    taJoueurId: number;
    absent: boolean;
    saisiPar: number;
  }): Promise<MitrailletteDto> {
    const ctx = await this.contexte.pourEcriture();
    const joueur = await this.repo.lireJoueur(params.taJoueurId);
    if (!joueur) throw erreurs.joueurInconnu(params.taJoueurId);
    if (!estGardien({ POSITION: joueur.position })) throw erreurs.horsPoste();

    const dernieres = await this.repo.dernieresSaisies(ctx.editionId, [
      joueur.id,
    ]);
    const nature = dernieres.get(
      cleSaisie(joueur.id, ATELIER_MITRAILLETTE),
    )?.nature;
    const dejaPasse = nature === 'RESULTAT';
    const dejaAbsent = nature === 'ABSENT';
    if (!dejaPasse && dejaAbsent !== params.absent) {
      await this.repo.enregistrerPresence({
        editionId: ctx.editionId,
        taJoueurId: joueur.id,
        taEquipeId: joueur.equipeId,
        ateliers: [ATELIER_MITRAILLETTE],
        absent: params.absent,
        saisiPar: params.saisiPar,
      });
      this.notifier.notifier();
    }
    return this.mitraillette.construire(ctx);
  }
}
