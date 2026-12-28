import { Inject, Injectable } from '@nestjs/common';
import {
  DISCIPLINE_VITESSE_JOUEURS,
  definitionFinales,
  dependantesValidees,
  trouverCourse,
  type DisciplineFinale,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import {
  CHALLENGE_FINALES_REPOSITORY,
  ChallengeFinalesRepository,
} from '../../domain/repositories/challenge-finales.repository';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import type { FinalesVitesseDto } from '../dto/finales-vitesse.dto';
import { GetFinalesVitesseUseCase } from './get-finales-vitesse.usecase';

/**
 * « Rouvrir la course » : efface ses arrivées et celles des courses validées
 * qui en dépendent. Sans aucune arrivée restante, le tirage redevient calculé.
 */
@Injectable()
export class RouvrirCourseFinaleUseCase {
  constructor(
    @Inject(CHALLENGE_FINALES_REPOSITORY)
    private readonly repo: ChallengeFinalesRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly notifier: NotifierChallengeService,
    private readonly finales: GetFinalesVitesseUseCase,
  ) {}

  async execute(params: {
    tour: TourFinale;
    numero: number;
    saisiPar: number;
    discipline?: DisciplineFinale;
  }): Promise<FinalesVitesseDto> {
    const { tour, numero, saisiPar } = params;
    const discipline = params.discipline ?? DISCIPLINE_VITESSE_JOUEURS;
    const ctx = await this.contexte.pourEcriture();
    await this.finales.verifierTables();
    const { tableau } = await this.finales.charger(ctx.editionId, discipline);
    const course = trouverCourse(tableau, tour, numero);
    if (!course) throw erreurs.courseInconnue(tour, numero);
    if (course.statut !== 'VALIDEE') throw erreurs.courseNonValidee();

    await this.repo.rouvrirCourses({
      editionId: ctx.editionId,
      discipline,
      courses: [
        { tour, numero },
        ...dependantesValidees(
          tableau,
          tour,
          numero,
          definitionFinales(discipline),
        ),
      ],
      cause: { tour, numero },
      saisiPar,
    });
    this.notifier.notifier();
    return this.finales.construire(ctx, discipline);
  }
}
