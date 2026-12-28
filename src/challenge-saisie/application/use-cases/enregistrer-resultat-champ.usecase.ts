import { Inject, Injectable } from '@nestjs/common';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import {
  controlerResultatChamp,
  type AtelierSaisieChamp,
} from '../../domain/atelier-saisie';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import {
  GetPassageEquipeUseCase,
  type PassageEquipeDto,
} from './get-passage-equipe.usecase';

/**
 * Résultat d'un joueur de champ sur un atelier (vitesse, tir, glisse).
 * Une nouvelle saisie remplace la précédente (repasser / corriger) : la trace
 * garde l'instantané `avant` pour l'annulation. Renvoie le passage relu, dont
 * `files[atelier].enPiste` désigne le joueur suivant (avancement automatique).
 */
@Injectable()
export class EnregistrerResultatChampUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
    private readonly passage: GetPassageEquipeUseCase,
  ) {}

  async execute(params: {
    taJoueurId: number;
    atelier: AtelierSaisieChamp;
    tempsMs?: number;
    source?: string;
    tirs?: number[];
    portes?: number;
    saisiPar: number;
  }): Promise<{ saisieId: number; passage: PassageEquipeDto }> {
    const ctx = await this.contexte.pourEcriture();
    const joueur = await this.repo.lireJoueur(params.taJoueurId);
    if (!joueur) throw erreurs.joueurInconnu(params.taJoueurId);
    if (estGardien({ POSITION: joueur.position })) throw erreurs.reserveChamp();

    const controle = controlerResultatChamp(params.atelier, params);
    if (!controle.ok) throw erreurs.champ(controle.code, controle.message);

    const { saisieId } = await this.repo.enregistrerResultatChamp({
      editionId: ctx.editionId,
      taJoueurId: joueur.id,
      taEquipeId: joueur.equipeId,
      resultat: controle.valeur,
      saisiPar: params.saisiPar,
    });
    this.notifier.notifier();
    return {
      saisieId,
      passage: await this.passage.construire(ctx, joueur.equipeId),
    };
  }
}
