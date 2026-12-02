import { Injectable, Logger } from '@nestjs/common';
import { PlanningSimulationCacheService } from './planning-simulation-cache.service';
import {
  ContexteVerification,
  VerificationPlanningService,
} from './verification-planning.service';
import { DEFAULT_NB_PATINOIRES } from './default-parametres';
import {
  ActiviteGeneree,
  ScoreSimulation,
  SimulationResult,
} from '../../domain/entities/simulation-result.entity';
import { MatchGenere } from '../../domain/entities/match-genere.entity';
import { ViolationPlanning } from '../../domain/entities/violation-planning.entity';

/**
 * Repli quand la simulation a été mise en cache sans contexte de
 * vérification (spec planning-violations-1, A7) : contrôles d'avant la
 * feature (ni horaires de journée, ni délais d'activité, ni clôture).
 */
export const CONTEXTE_VERIFICATION_MINIMAL: ContexteVerification = {
  jours: [],
  delaiMinActivite: null,
  nbPatinoires: DEFAULT_NB_PATINOIRES,
};

/**
 * Fin commune des ajustements manuels d'une simulation, match ou activité
 * (spec planning-violations-4, J1) : revérification avec le contexte complet
 * de la simulation (feature 1), une seule vérification pour le texte et les
 * violations structurées (feature 3), puis enregistrement comme ajustement
 * annulable (J3). Seul endroit où un ajustement écrit dans le cache.
 */
@Injectable()
export class ReverificationAjustementService {
  private readonly logger = new Logger(ReverificationAjustementService.name);

  constructor(
    private readonly cache: PlanningSimulationCacheService,
    private readonly verificationPlanning: VerificationPlanningService,
  ) {}

  /**
   * Contexte de vérification de la simulation, ou repli minimal
   * (CONTEXTE_VERIFICATION_MINIMAL) s'il n'a pas été mis en cache.
   */
  contexte(editionId: number, simulationId: string): ContexteVerification {
    return (
      this.cache.getContexteVerification(editionId, simulationId) ??
      CONTEXTE_VERIFICATION_MINIMAL
    );
  }

  /**
   * Vérification « à blanc » d'une simulation modifiée (spec
   * planning-violations-5, K1) : mêmes règles et même contexte que
   * l'application, sans rien écrire dans le cache.
   */
  verifierABlanc(
    editionId: number,
    simulation: SimulationResult,
    modif: { matches?: MatchGenere[]; activites?: ActiviteGeneree[] },
  ): ViolationPlanning[] {
    return this.verifier(
      simulation,
      modif,
      this.contexte(editionId, simulation.id),
    );
  }

  appliquer(
    editionId: number,
    simulation: SimulationResult,
    modif: {
      matches?: MatchGenere[];
      activites?: ActiviteGeneree[];
      /** Score recalculé (replacement des activités, K7) ; inchangé sinon. */
      score?: ScoreSimulation;
    },
  ): SimulationResult {
    const matches = modif.matches ?? simulation.matches;
    const activites = modif.activites ?? simulation.activites;

    const contexte = this.contexte(editionId, simulation.id);
    if (contexte === CONTEXTE_VERIFICATION_MINIMAL) {
      this.logger.warn(
        `Simulation ${simulation.id} (édition ${editionId}) sans contexte de vérification en cache : revérification minimale.`,
      );
    }

    const violationsDetail = this.verifier(
      simulation,
      { matches, activites },
      contexte,
    );

    const misAJour = new SimulationResult(
      simulation.id,
      simulation.editionId,
      simulation.generatedAt,
      modif.score ?? simulation.score,
      violationsDetail.map((v) => v.message),
      simulation.equipes,
      matches,
      activites,
      simulation.mode,
      simulation.surfacages,
      violationsDetail,
    );

    // Contexte réenregistré (A6) pour les ajustements suivants ; le repli
    // minimal n'est pas mémorisé, pour garder l'avertissement visible.
    this.cache.enregistrerAjustement(
      editionId,
      misAJour,
      contexte === CONTEXTE_VERIFICATION_MINIMAL ? undefined : contexte,
    );
    return misAJour;
  }

  /**
   * Une seule vérification (spec planning-violations-3, S7) : texte et
   * violations structurées, message === violations[i] par construction.
   */
  private verifier(
    simulation: SimulationResult,
    modif: { matches?: MatchGenere[]; activites?: ActiviteGeneree[] },
    contexte: ContexteVerification,
  ): ViolationPlanning[] {
    return this.verificationPlanning.verifierDetail({
      matches: modif.matches ?? simulation.matches,
      activites: modif.activites ?? simulation.activites,
      equipes: simulation.equipes,
      // Surfaçages non recalculés (ajustement ponctuel) : un chevauchement avec
      // un match déplacé est signalé par la vérification par patinoire.
      surfacages: simulation.surfacages,
      ...contexte,
    });
  }
}
