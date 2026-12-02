import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import { PlanningPlaceholderResolverService } from '../services/planning-placeholder-resolver.service';

/**
 * Point d'accroche à l'événementiel de la table de marque (spec §3a) : sans
 * logique métier propre, traduit un événement `match-live` VALIDE en appel au
 * resolver (confrontation, puis poules des deux équipes).
 *
 * Depuis la feature tdm-validation-resultat-et-impact : le déclencheur est la
 * VALIDATION du résultat, plus la fin du match (TERMINE). ValiderResultatUseCase
 * résout déjà les places de façon synchrone avant d'émettre l'événement : ce
 * listener sert de rattrapage (idempotent, une place résolue n'est jamais réécrite).
 */
@Injectable()
export class PlanningPlaceholderResolverListener implements OnModuleInit {
  private readonly logger = new Logger(
    PlanningPlaceholderResolverListener.name,
  );

  constructor(
    private readonly matchStream: MatchStreamService,
    private readonly resolver: PlanningPlaceholderResolverService,
    private readonly editionResolver: EditionResolverService,
  ) {}

  onModuleInit(): void {
    this.matchStream.observe().subscribe((event) => {
      if (event.type !== 'match-live' || event.etat !== 'VALIDE') return;
      this.traiterValidation(event.numMatch).catch((err) =>
        this.logger.error(
          `Échec de résolution de placeholder pour le match ${event.numMatch}: ${err instanceof Error ? err.message : err}`,
        ),
      );
    });
  }

  private async traiterValidation(numMatch: number): Promise<void> {
    const edition = await this.editionResolver.getEditionActive();
    const resultats = await this.resolver.resoudreApresResultat(
      numMatch,
      edition.id,
    );
    const nouveaux = resultats.filter((r) => !r.ambigu && r.nouveau).length;
    if (nouveaux > 0) {
      this.logger.log(
        `Match ${numMatch} VALIDE : ${nouveaux} slot(s) résolu(s) par le rattrapage`,
      );
    }
  }
}
