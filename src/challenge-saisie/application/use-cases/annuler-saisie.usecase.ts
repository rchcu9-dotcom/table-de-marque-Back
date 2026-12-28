import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  cleSaisie,
} from '../../domain/repositories/challenge-saisie.repository';
import { annulationPossible } from '../../domain/annulation';
import { colonnesARestaurer } from '../../domain/restauration';
import { estAtelierTraceFinale } from '@/domain/challenge/services/finales-vitesse';
import { estAtelierGardien } from '../../domain/atelier-saisie';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import {
  GetPassageEquipeUseCase,
  type PassageEquipeDto,
} from './get-passage-equipe.usecase';

/**
 * « Annuler » (bandeau 8 s) : seule la dernière saisie RESULTAT ou ABSENT du
 * couple (joueur, atelier) est annulable, 15 s au plus après son écriture.
 * Le résultat précédent est restauré dans ta_joueurs, puis une ligne
 * ANNULATION est ajoutée à la trace (append-only).
 */
@Injectable()
export class AnnulerSaisieUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
    private readonly passage: GetPassageEquipeUseCase,
  ) {}

  async execute(params: {
    saisieId: number;
    saisiPar: number;
  }): Promise<{ passage: PassageEquipeDto }> {
    const ctx = await this.contexte.pourEcriture();
    const saisie = await this.repo.lireSaisie(params.saisieId);
    if (!saisie || saisie.editionId !== ctx.editionId) {
      throw erreurs.saisieInconnue(params.saisieId);
    }
    // Une arrivée de finale se corrige par « Rouvrir la course », jamais ici.
    if (estAtelierTraceFinale(saisie.atelier)) {
      throw erreurs.annulation('NON_ANNULABLE');
    }
    const [annulee, dernieres] = await Promise.all([
      this.repo.estAnnulee(saisie.id),
      this.repo.dernieresSaisies(ctx.editionId, [saisie.taJoueurId]),
    ]);
    const verdict = annulationPossible({
      saisie,
      derniereDuCouple:
        dernieres.get(cleSaisie(saisie.taJoueurId, saisie.atelier))?.saisieId ??
        null,
      annulee,
      maintenant: new Date(),
    });
    if (!verdict.ok) throw erreurs.annulation(verdict.code);

    const precedent =
      saisie.nature === 'RESULTAT' && estAtelierGardien(saisie.atelier)
        ? await this.repo.resultatPrecedent(saisie)
        : null;
    await this.repo.annulerSaisie({
      saisie,
      restaurer: colonnesARestaurer({
        atelier: saisie.atelier,
        nature: saisie.nature,
        details: saisie.details,
        tempsPrecedentMs: precedent?.tempsMs ?? null,
      }),
      saisiPar: params.saisiPar,
    });
    this.notifier.notifier();
    return { passage: await this.passage.construire(ctx, saisie.taEquipeId) };
  }
}
