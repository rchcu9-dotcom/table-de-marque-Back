import { Inject, Injectable } from '@nestjs/common';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import {
  controlerTemps,
  type AtelierSaisieGardien,
  type SourceTemps,
} from '../../domain/atelier-saisie';
import type { FicheGardien } from '../../domain/fiche-gardien';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';

/**
 * Enregistre le temps d'un atelier gardien. Un repassage est un nouvel
 * enregistrement : la colonne de ta_joueurs est écrasée (dernier résultat
 * retenu), l'ancienne valeur reste dans la trace challenge_saisies.
 */
@Injectable()
export class EnregistrerTempsAtelierUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
  ) {}

  async execute(params: {
    taJoueurId: number;
    atelier: AtelierSaisieGardien;
    tempsMs: number;
    source: SourceTemps;
    saisiPar: number;
  }): Promise<FicheGardien> {
    const ctx = await this.contexte.pourEcriture();
    const joueur = await this.repo.lireJoueur(params.taJoueurId);
    if (!joueur) throw erreurs.joueurInconnu(params.taJoueurId);
    if (!estGardien({ POSITION: joueur.position })) throw erreurs.horsPoste();
    const controle = controlerTemps(params.atelier, params.tempsMs);
    if (!controle.ok) throw erreurs.temps(controle.code, controle.message);

    await this.repo.enregistrerResultatGardien({
      editionId: ctx.editionId,
      taJoueurId: joueur.id,
      taEquipeId: joueur.equipeId,
      atelier: params.atelier,
      tempsMs: params.tempsMs,
      details: { source: params.source },
      saisiPar: params.saisiPar,
    });
    this.notifier.notifier();
    return this.contexte.relireFiche(ctx.editionId, joueur.id);
  }
}
