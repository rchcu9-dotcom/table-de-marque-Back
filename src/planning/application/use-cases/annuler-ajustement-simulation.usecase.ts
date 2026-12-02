import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { SimulationResult } from '../../domain/entities/simulation-result.entity';

/**
 * Annulation du dernier ajustement (spec planning-violations-4, J5) : restaure
 * exactement la simulation précédente (matchs, activités, violations), sur un
 * seul niveau. 409 s'il n'y a rien à annuler.
 */
@Injectable()
export class AnnulerAjustementSimulationUseCase {
  constructor(private readonly cache: PlanningSimulationCacheService) {}

  execute(editionId: number, simulationId: string): SimulationResult {
    if (!this.cache.getById(editionId, simulationId)) {
      throw new NotFoundException(
        `Simulation ${simulationId} introuvable ou remplacée par une simulation plus récente`,
      );
    }
    const restauree = this.cache.annulerAjustement(editionId, simulationId);
    if (!restauree) {
      throw new ConflictException('Aucun ajustement à annuler');
    }
    return restauree;
  }
}
