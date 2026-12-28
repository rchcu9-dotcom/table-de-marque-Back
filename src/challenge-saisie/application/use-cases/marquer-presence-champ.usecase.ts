import { Inject, Injectable } from '@nestjs/common';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  cleSaisie,
} from '../../domain/repositories/challenge-saisie.repository';
import type { AtelierSaisieChamp } from '../../domain/atelier-saisie';
import { construireFicheJoueur } from '../../domain/fiche-joueur';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import {
  GetPassageEquipeUseCase,
  type PassageEquipeDto,
} from './get-passage-equipe.usecase';

/**
 * « Absent » / « Le faire passer » d'un joueur de champ sur un atelier.
 * Sans effet si l'atelier est déjà saisi (un résultat n'est jamais effacé).
 * `saisieId` : trace écrite (annulable 8 s), null si rien n'a été écrit.
 */
@Injectable()
export class MarquerPresenceChampUseCase {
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
    absent: boolean;
    saisiPar: number;
  }): Promise<{ saisieId: number | null; passage: PassageEquipeDto }> {
    const ctx = await this.contexte.pourEcriture();
    const joueur = await this.repo.lireJoueur(params.taJoueurId);
    if (!joueur) throw erreurs.joueurInconnu(params.taJoueurId);
    if (estGardien({ POSITION: joueur.position })) throw erreurs.reserveChamp();

    const dernieres = await this.repo.dernieresSaisies(ctx.editionId, [
      joueur.id,
    ]);
    const fiche = construireFicheJoueur(joueur, dernieres, 0);
    const statut = fiche[params.atelier].statut;
    const aEcrire =
      statut !== 'SAISI' &&
      (params.absent ? statut !== 'ABSENT' : statut === 'ABSENT');

    let saisieId: number | null = null;
    if (aEcrire) {
      await this.repo.enregistrerPresence({
        editionId: ctx.editionId,
        taJoueurId: joueur.id,
        taEquipeId: joueur.equipeId,
        ateliers: [params.atelier],
        absent: params.absent,
        saisiPar: params.saisiPar,
      });
      const apres = await this.repo.dernieresSaisies(ctx.editionId, [
        joueur.id,
      ]);
      saisieId =
        apres.get(cleSaisie(joueur.id, params.atelier))?.saisieId ?? null;
      this.notifier.notifier();
    }
    return {
      saisieId,
      passage: await this.passage.construire(ctx, joueur.equipeId),
    };
  }
}
