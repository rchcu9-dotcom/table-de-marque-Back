import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '@/table-de-marque/domain/repositories/match-live.repository';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { emettreMatchLive } from '@/table-de-marque/application/services/emettre-match-live';
import { RouvrirResultatDto } from '../dto/rouvrir-resultat.dto';
import { DependancesResultatService } from '../services/dependances-resultat.service';
import { versPlaceImpact } from '../services/impact-resultat.service';
import { ResultatTransactionRepository } from '../../infrastructure/resultat-transaction.repository';
import {
  MatchBloquant,
  RouvrirResultatReponse,
} from '../../domain/resultat-match';
import { pouleDuMatch } from './valider-resultat.usecase';

export function messageResultatUtilise(bloquants: MatchBloquant[]): string {
  const nums = bloquants.map((b) => `N°${b.numMatch}`).join(', ');
  return bloquants.length > 1
    ? `Les ${nums} ont déjà commencé : la correction se fait depuis l'administration, par un organisateur.`
    : `Le ${nums} a déjà commencé : la correction se fait depuis l'administration, par un organisateur.`;
}

/**
 * Réouverture pour correction (spec §2.4, track A4.4) : VALIDE → TERMINE, résultat retiré
 * de TA_MATCHS (le classement ne le compte plus), places dépendantes résolues
 * automatiquement remises en attente — le tout dans une transaction. 409 si un match
 * dépendant a déjà commencé. Les résolutions manuelles sont conservées.
 */
@Injectable()
export class RouvrirResultatUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    private readonly dependances: DependancesResultatService,
    private readonly transaction: ResultatTransactionRepository,
    private readonly editionResolver: EditionResolverService,
    private readonly stream: MatchStreamService,
  ) {}

  async execute(
    numMatch: number,
    dto: RouvrirResultatDto,
    utilisateurId: number | null,
  ): Promise<RouvrirResultatReponse> {
    const live = await this.matchLiveRepo.findByNumMatch(numMatch);
    if (!live) {
      throw new NotFoundException(
        `MatchLive introuvable pour le match ${numMatch}`,
      );
    }
    if (live.etat !== MatchLiveEtat.VALIDE) {
      throw new ConflictException(
        `Seul un résultat validé peut être rouvert (match ${numMatch} à l'état '${live.etat}').`,
      );
    }

    const ligne = await this.dependances.ligneAgenda(numMatch);
    const edition = await this.editionResolver
      .getEditionActive()
      .catch(() => null);
    const slots = edition
      ? await this.dependances.placesDependantes(numMatch, edition.id, ligne)
      : [];

    const matchsBloquants = await this.dependances.matchsBloquants(slots);
    if (matchsBloquants.length > 0) {
      throw new ConflictException({
        code: 'RESULTAT_UTILISE',
        message: messageResultatUtilise(matchsBloquants),
        matchsBloquants,
      });
    }

    const aRetirer = slots.filter((s) => s.resolu && !s.resoluManuellement);
    const conservees = slots.filter((s) => s.resolu && s.resoluManuellement);

    await this.transaction.rouvrir({
      numMatch,
      motif: dto.motif,
      utilisateurId,
      slots: aRetirer,
    });

    const rouvert = (await this.matchLiveRepo.findByNumMatch(numMatch))!;
    emettreMatchLive(this.stream, rouvert);
    this.stream.emit(
      {
        type: 'resultat-match',
        numMatch,
        action: 'ROUVRIR',
        pouleCode: pouleDuMatch(ligne),
        matchsModifies: [...new Set(aRetirer.map((s) => s.numMatch))],
        timestamp: Date.now(),
      },
      { retain: false },
    );

    return {
      matchLive: rouvert,
      placesRetirees: aRetirer.map((s) => versPlaceImpact(s)),
      placesConservees: conservees.map((s) =>
        versPlaceImpact(
          s,
          'Résolue manuellement par un organisateur : conservée.',
        ),
      ),
    };
  }
}
