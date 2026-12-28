import { Inject, Injectable } from '@nestjs/common';
import {
  DISCIPLINE_VITESSE_JOUEURS,
  controlerArrivees,
  definitionFinales,
  trouverCourse,
  type Arrivee,
  type DisciplineFinale,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import {
  CHALLENGE_FINALES_REPOSITORY,
  ChallengeFinalesRepository,
  CourseDejaEnregistreeError,
} from '../../domain/repositories/challenge-finales.repository';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../services/notifier-challenge.service';
import { erreurs } from '../challenge-saisie.errors';
import type { FinalesVitesseDto } from '../dto/finales-vitesse.dto';
import { GetFinalesVitesseUseCase } from './get-finales-vitesse.usecase';

/**
 * « Valider la course » : contrôle l'ordre d'arrivée, l'enregistre et fige le
 * tirage à la première course validée. Les qualifiés passent d'eux-mêmes au
 * tour suivant, déduit des arrivées (`prochaineCourse` de la réponse).
 */
@Injectable()
export class ValiderCourseFinaleUseCase {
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
    arrivees: Arrivee[];
    saisiPar: number;
    discipline?: DisciplineFinale;
  }): Promise<FinalesVitesseDto> {
    const { tour, numero, saisiPar } = params;
    const discipline = params.discipline ?? DISCIPLINE_VITESSE_JOUEURS;
    const ctx = await this.contexte.pourEcriture();
    await this.finales.verifierTables();
    const etat = await this.finales.charger(ctx.editionId, discipline);
    const course = trouverCourse(etat.tableau, tour, numero);
    if (!course) throw erreurs.courseInconnue(tour, numero);
    if (course.statut === 'EN_ATTENTE') throw erreurs.courseEnAttente();
    if (course.statut === 'VALIDEE') throw erreurs.courseDejaValidee();

    const arrivees = params.arrivees.map((a) => ({
      taJoueurId: a.taJoueurId,
      place: a.place ?? null,
      abandon: a.abandon,
    }));
    const controle = controlerArrivees(
      course.partants,
      arrivees,
      definitionFinales(discipline).format[tour].qualifies,
    );
    if (!controle.ok) throw erreurs.arrivees(controle.code, controle.message);

    const equipeDe = new Map(
      etat.tirage.map((q) => [q.taJoueurId, q.taEquipeId]),
    );
    try {
      await this.repo.validerCourse({
        editionId: ctx.editionId,
        discipline,
        tour,
        numero,
        arrivees: arrivees.map((a) => ({
          ...a,
          couloir: course.partants.indexOf(a.taJoueurId) + 1,
          taEquipeId: equipeDe.get(a.taJoueurId)!,
        })),
        tirageAFiger: etat.fige ? null : etat.tirage,
        saisiPar,
      });
    } catch (err) {
      if (err instanceof CourseDejaEnregistreeError) {
        throw erreurs.courseDejaValidee();
      }
      throw err;
    }
    this.notifier.notifier();
    return this.finales.construire(ctx, discipline);
  }
}
