import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { PlacementActivitesService } from '../services/placement-activites.service';
import { dateParis, hhmm } from '../services/violations-libelles';
import {
  CRENEAU_ACTIVITE_REPOSITORY,
  CreneauActiviteRepository,
} from '../../domain/repositories/creneau-activite.repository';
import {
  ActiviteGeneree,
  SimulationResult,
} from '../../domain/entities/simulation-result.entity';
import { ViolationPlanning } from '../../domain/entities/violation-planning.entity';

export type ResultatReplacement = {
  /** `false` : aucune place n'améliore la situation, simulation inchangée (K8). */
  applique: boolean;
  message: string;
  simulation: SimulationResult;
};

const bloquantes = (v: ViolationPlanning[]) =>
  v.filter((x) => x.gravite === 'bloquante').length;

/**
 * Replacement automatique des activités d'une équipe un jour donné (spec
 * planning-violations-5, §4, K7 et K8) : même critère que le moteur de
 * placement, matchs fixés, créneaux des autres équipes comptés comme pris.
 * Appliqué seulement s'il améliore la situation ; annulable d'un pas.
 */
@Injectable()
export class ReplacerActivitesEquipeUseCase {
  constructor(
    private readonly cache: PlanningSimulationCacheService,
    private readonly reverification: ReverificationAjustementService,
    private readonly placement: PlacementActivitesService,
    @Inject(CRENEAU_ACTIVITE_REPOSITORY)
    private readonly creneauActiviteRepository: CreneauActiviteRepository,
  ) {}

  async execute(
    editionId: number,
    simulationId: string,
    equipeRef: string,
    jour: number,
  ): Promise<ResultatReplacement> {
    const simulation = this.cache.getById(editionId, simulationId);
    if (!simulation) {
      throw new NotFoundException(
        `Simulation ${simulationId} introuvable ou remplacée par une simulation plus récente`,
      );
    }

    const contexte = this.reverification.contexte(editionId, simulationId);
    const matchesDuJour = simulation.matches.filter((m) => m.jour === jour);
    const dateJour =
      contexte.jours
        .find((j) => j.numeroJour === jour)
        ?.date.toISOString()
        .slice(0, 10) ??
      (matchesDuJour[0] ? dateParis(matchesDuJour[0].dateHeure) : null);
    if (dateJour == null) {
      throw new BadRequestException(
        `Jour ${jour} inconnu dans cette simulation`,
      );
    }

    const duJour = (a: ActiviteGeneree) => dateParis(a.debut) === dateJour;
    const nom =
      simulation.equipes.find((e) => e.ref === equipeRef)?.nom ??
      simulation.activites.find((a) => a.equipeRef === equipeRef)?.equipeNom ??
      equipeRef;
    const inchangee = (message: string): ResultatReplacement => ({
      applique: false,
      message,
      simulation,
    });

    const actuelles = simulation.activites
      .filter((a) => a.equipeRef === equipeRef && duJour(a))
      .sort((a, b) => a.debut.getTime() - b.debut.getTime());
    if (actuelles.length === 0) {
      return inchangee(
        `Aucune activité de ${nom} le J${jour} : simulation inchangée.`,
      );
    }

    // Créneaux disponibles : libres ce jour-là, sauf ceux d'une autre équipe
    // dans la simulation (ceux de l'équipe redeviennent disponibles).
    const prisParAutres = new Set(
      simulation.activites
        .filter((a) => a.equipeRef !== equipeRef)
        .map((a) => a.creneauId),
    );
    const creneauxDisponibles = (
      await this.creneauActiviteRepository.findLibresByEdition(editionId)
    ).filter(
      (c) =>
        c.date.toISOString().slice(0, 10) === dateJour &&
        !prisParAutres.has(c.id),
    );

    const replacees = this.placement.placerActivitesEquipe({
      equipe: { ref: equipeRef, nom },
      matchesDuJour,
      creneauxDisponibles,
      activitesActuelles: actuelles,
      delaiMinActivite: contexte.delaiMinActivite,
    });
    const changees = actuelles
      .map((avant, i) => ({ avant, apres: replacees[i] }))
      .filter(
        ({ avant, apres }) =>
          avant.creneauId !== apres.creneauId ||
          avant.debut.getTime() !== apres.debut.getTime(),
      );
    const messageSansAmelioration = `Aucune place n'améliore la situation de ${nom} le J${jour} : simulation inchangée.`;
    if (changees.length === 0) return inchangee(messageSansAmelioration);

    // Activités des autres équipes et autres jours recopiées telles quelles.
    const parCle = new Map(
      actuelles.map((a, i) => [`${a.creneauId}`, replacees[i]]),
    );
    const activites = simulation.activites.map((a) =>
      a.equipeRef === equipeRef && duJour(a)
        ? (parCle.get(`${a.creneauId}`) ?? a)
        : a,
    );

    // Score recalculé pour ce jour (spec §4) : par différence.
    const refsDuJour = [
      ...new Set([
        ...matchesDuJour.flatMap((m) => [m.equipe1Ref, m.equipe2Ref]),
        ...simulation.activites.filter(duJour).map((a) => a.equipeRef),
      ]),
    ];
    const scoreJour = (assignations: ActiviteGeneree[]) =>
      this.placement.evaluerJour({
        refs: refsDuJour,
        matchesDuJour,
        assignations: assignations.filter(duJour),
        delaiMinActivite: contexte.delaiMinActivite,
      });
    const scoreAvant = scoreJour(simulation.activites);
    const scoreApres = scoreJour(activites);

    // « Améliore la situation » (K8) : jamais plus de bloquantes ; moins de
    // violations, ou autant avec une pénalité du jour plus faible.
    const avant = simulation.violationsDetail ?? [];
    const apres = this.reverification.verifierABlanc(editionId, simulation, {
      activites,
    });
    const ameliore =
      bloquantes(apres) <= bloquantes(avant) &&
      (apres.length < avant.length ||
        (apres.length === avant.length &&
          scoreApres.penalty < scoreAvant.penalty));
    if (!ameliore) return inchangee(messageSansAmelioration);

    const misAJour = this.reverification.appliquer(editionId, simulation, {
      activites,
      score: {
        penalty:
          simulation.score.penalty - scoreAvant.penalty + scoreApres.penalty,
        slack: simulation.score.slack - scoreAvant.slack + scoreApres.slack,
      },
    });
    const detail = changees
      .map(
        ({ avant: a, apres: b }) =>
          `${a.activiteLabel} ${hhmm(a.debut)} → ${hhmm(b.debut)}`,
      )
      .join(', ');
    return {
      applique: true,
      message: `Activités de ${nom} replacées (J${jour}) : ${detail}`,
      simulation: misAJour,
    };
  }
}
