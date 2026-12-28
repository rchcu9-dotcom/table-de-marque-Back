import { Inject, Injectable } from '@nestjs/common';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import type { AtelierSaisieGardien } from '../../domain/atelier-saisie';
import {
  ateliersNonSaisis,
  type FicheGardien,
} from '../../domain/fiche-gardien';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';

/**
 * « Absent » / « Le faire passer » d'un gardien. Sans atelier : tous les
 * ateliers non saisis de la fiche. Un temps déjà saisi n'est jamais effacé.
 */
@Injectable()
export class MarquerPresenceUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
  ) {}

  async execute(params: {
    taJoueurId: number;
    absent: boolean;
    atelier?: AtelierSaisieGardien;
    saisiPar: number;
  }): Promise<FicheGardien> {
    const ctx = await this.contexte.pourEcriture();
    const joueur = await this.repo.lireJoueur(params.taJoueurId);
    if (!joueur) throw erreurs.joueurInconnu(params.taJoueurId);
    if (!estGardien({ POSITION: joueur.position })) throw erreurs.horsPoste();

    const dernieres = await this.repo.dernieresSaisies(ctx.editionId, [
      joueur.id,
    ]);
    const fiche = this.contexte.ficheGardien(joueur, dernieres);
    const cibles = ateliersNonSaisis(fiche).filter(
      (a) => !params.atelier || a === params.atelier,
    );
    await this.repo.enregistrerPresence({
      editionId: ctx.editionId,
      taJoueurId: joueur.id,
      taEquipeId: joueur.equipeId,
      ateliers: cibles,
      absent: params.absent,
      saisiPar: params.saisiPar,
    });
    if (cibles.length > 0) this.notifier.notifier();
    return this.contexte.relireFiche(ctx.editionId, joueur.id);
  }
}
