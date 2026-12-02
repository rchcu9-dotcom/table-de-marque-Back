import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '@/table-de-marque/domain/repositories/match-live.repository';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { ReglesMatchService } from '@/table-de-marque/application/services/regles-match.service';
import { ControleJournalService } from '@/table-de-marque/application/services/controle-journal.service';
import { emettreMatchLive } from '@/table-de-marque/application/services/emettre-match-live';
import {
  PlanningPlaceholderResolverService,
  ResolutionResult,
} from '@/planning/application/services/planning-placeholder-resolver.service';
import {
  PLANNING_MATCH_WRITER,
  PlanningMatchWriter,
} from '@/planning/domain/repositories/planning-match-writer.repository';
import { ValiderResultatDto } from '../dto/valider-resultat.dto';
import { DependancesResultatService } from '../services/dependances-resultat.service';
import { ImpactResultatService } from '../services/impact-resultat.service';
import { ResultatTransactionRepository } from '../../infrastructure/resultat-transaction.repository';
import { ValiderResultatReponse } from '../../domain/resultat-match';

export const MESSAGE_TAB_REQUIS =
  'Match à élimination à égalité ({s1}–{s2}) : indique le vainqueur aux tirs au but.';
export const MESSAGE_TAB_INTERDIT =
  'Tirs au but seulement pour un match à élimination terminé à égalité.';

/**
 * Validation du résultat (spec tdm-validation-resultat-et-impact §2.1 à §2.3, track A4.2).
 * Ordre : état (404/409) → contrôles bloquants (422) → tirs au but (400) → photo
 * « avant » → transaction (match_live, audit, TA_MATCHS) → résolution des places
 * (synchrone, idempotente) → impact → SSE.
 */
@Injectable()
export class ValiderResultatUseCase {
  private readonly logger = new Logger(ValiderResultatUseCase.name);

  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(PLANNING_MATCH_WRITER)
    private readonly matchWriter: PlanningMatchWriter,
    private readonly reglesService: ReglesMatchService,
    private readonly controleJournal: ControleJournalService,
    private readonly dependances: DependancesResultatService,
    private readonly impact: ImpactResultatService,
    private readonly transaction: ResultatTransactionRepository,
    private readonly resolver: PlanningPlaceholderResolverService,
    private readonly editionResolver: EditionResolverService,
    private readonly stream: MatchStreamService,
  ) {}

  async execute(
    numMatch: number,
    dto: ValiderResultatDto,
    utilisateurId: number | null,
  ): Promise<ValiderResultatReponse> {
    const live = await this.matchLiveRepo.findByNumMatch(numMatch);
    if (!live) {
      throw new NotFoundException(
        `MatchLive introuvable pour le match ${numMatch}`,
      );
    }
    if (live.etat === MatchLiveEtat.VALIDE) {
      throw new ConflictException(
        `Le résultat du match ${numMatch} est déjà validé.`,
      );
    }
    if (live.etat !== MatchLiveEtat.TERMINE) {
      throw new ConflictException(
        `Le match ${numMatch} doit être terminé avant d'être validé (état '${live.etat}').`,
      );
    }

    const regles = await this.reglesService.getRegles(numMatch);
    const blocages = await this.controleJournal.controlerJournal(
      numMatch,
      regles,
    );
    if (blocages.length > 0) {
      throw new UnprocessableEntityException({
        code: 'CONTROLES_BLOQUANTS',
        message: `Validation impossible : ${blocages.length} contrôle(s) bloquant(s) à corriger dans le journal.`,
        blocages,
      });
    }

    const ligne = await this.dependances.ligneAgenda(numMatch);
    const aElimination = await this.dependances.estAElimination(
      numMatch,
      ligne,
    );
    const egalite = live.score1Cache === live.score2Cache;
    const tab = dto.vainqueurTabEquipeId ?? null;
    if (egalite && aElimination) {
      if (tab === null) {
        throw new BadRequestException(
          MESSAGE_TAB_REQUIS.replace('{s1}', String(live.score1Cache)).replace(
            '{s2}',
            String(live.score2Cache),
          ),
        );
      }
      const equipes = await this.matchWriter.trouverEquipesMatch(numMatch);
      if (tab !== equipes?.equipeId1 && tab !== equipes?.equipeId2) {
        throw new BadRequestException(
          'Le vainqueur aux tirs au but doit être une des deux équipes du match.',
        );
      }
    } else if (tab !== null) {
      throw new BadRequestException(MESSAGE_TAB_INTERDIT);
    }

    const edition = await this.editionResolver
      .getEditionActive()
      .catch(() => null);
    const pouleCode = pouleDuMatch(ligne);
    const slots = edition
      ? await this.dependances.placesDependantes(numMatch, edition.id, ligne)
      : [];
    const avant = await this.impact.photographier(pouleCode, slots);

    await this.transaction.valider({
      numMatch,
      initiales: dto.initiales,
      vainqueurTabEquipeId: tab,
      utilisateurId,
    });

    // Après le commit : le resolver relit le classement (qui ne compte que les VALIDE).
    let resolutions: ResolutionResult[] = [];
    let erreurResolution: string | null = null;
    try {
      if (!edition) throw new Error('aucune édition active');
      resolutions = await this.resolver.resoudreApresResultat(
        numMatch,
        edition.id,
      );
      // La poule du match d'après l'agenda (J2 : le classement par équipe renvoie la
      // poule J1 de l'équipe) — idempotent.
      if (pouleCode) {
        resolutions.push(
          ...(await this.resolver.resoudrePoule(edition.id, pouleCode)),
        );
      }
    } catch (err) {
      erreurResolution = `Résolution des places à relancer (Placeholders → Revalider) : ${err instanceof Error ? err.message : String(err)}`;
      this.logger.error(`Match ${numMatch} validé, ${erreurResolution}`);
    }

    const impact = await this.impact.comparer(
      numMatch,
      avant,
      resolutions,
      erreurResolution,
    );
    const valide = (await this.matchLiveRepo.findByNumMatch(numMatch))!;

    emettreMatchLive(this.stream, valide);
    this.stream.emit(
      {
        type: 'resultat-match',
        numMatch,
        action: 'VALIDER',
        pouleCode,
        matchsModifies: [
          ...new Set(impact.placesAttribuees.map((p) => p.numMatch)),
        ],
        timestamp: Date.now(),
      },
      { retain: false },
    );

    return { matchLive: valide, impact };
  }
}

/** Poule (J1/J2) d'un match d'après l'agenda ; null hors poule (bracket, J3). */
export function pouleDuMatch(
  ligne: { pouleCode: string | null; jour: string | null } | null,
): string | null {
  return ligne?.pouleCode && (ligne.jour === 'J1' || ligne.jour === 'J2')
    ? ligne.pouleCode
    : null;
}
