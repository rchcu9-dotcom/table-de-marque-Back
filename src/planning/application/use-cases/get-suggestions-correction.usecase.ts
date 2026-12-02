import { Injectable, NotFoundException } from '@nestjs/common';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import {
  SuggestionCorrection,
  SuggestionsCorrectionService,
  TYPES_AVEC_SUGGESTIONS,
} from '../services/suggestions-correction.service';

/**
 * Suggestions de correction d'une violation, calculées à la demande (spec
 * planning-violations-5, §3, K2) : lecture seule, rien n'est écrit dans le
 * cache. « Appliquer » côté écran passe par les routes d'ajustement de la
 * feature 4.
 */
@Injectable()
export class GetSuggestionsCorrectionUseCase {
  constructor(
    private readonly cache: PlanningSimulationCacheService,
    private readonly reverification: ReverificationAjustementService,
    private readonly suggestions: SuggestionsCorrectionService,
  ) {}

  execute(
    editionId: number,
    simulationId: string,
    violationId: string,
  ): SuggestionCorrection[] {
    const simulation = this.cache.getById(editionId, simulationId);
    if (!simulation) {
      throw new NotFoundException(
        `Simulation ${simulationId} introuvable ou remplacée par une simulation plus récente`,
      );
    }
    const violation = (simulation.violationsDetail ?? []).find(
      (v) => v.id === violationId,
    );
    if (!violation) {
      throw new NotFoundException(
        `Violation ${violationId} introuvable dans cette simulation`,
      );
    }
    if (!TYPES_AVEC_SUGGESTIONS.includes(violation.type)) return [];

    return this.suggestions.suggerer(
      simulation,
      violation,
      this.reverification.contexte(editionId, simulationId),
      (modif) =>
        this.reverification.verifierABlanc(editionId, simulation, modif),
    );
  }
}
