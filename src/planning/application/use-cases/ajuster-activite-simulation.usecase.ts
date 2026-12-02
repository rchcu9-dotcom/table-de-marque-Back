import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { dateParis, hhmm } from '../services/violations-libelles';
import { AjusterActiviteSimulationDto } from '../dto/ajuster-activite-simulation.dto';
import { SimulationResult } from '../../domain/entities/simulation-result.entity';

/**
 * Déplacement d'une activité (repas, challenge…) d'une équipe dans la
 * simulation (spec planning-violations-4, J2). Libre dans la journée : la
 * revérification signale les problèmes. Le jour ne change pas (J4) : la
 * confirmation n'écrit que l'heure de début du créneau.
 */
@Injectable()
export class AjusterActiviteSimulationUseCase {
  constructor(
    private readonly cache: PlanningSimulationCacheService,
    private readonly reverification: ReverificationAjustementService,
  ) {}

  execute(
    editionId: number,
    simulationId: string,
    creneauId: number,
    equipeRef: string,
    dto: AjusterActiviteSimulationDto,
  ): SimulationResult {
    const simulation = this.cache.getById(editionId, simulationId);
    if (!simulation) {
      throw new NotFoundException(
        `Simulation ${simulationId} introuvable ou remplacée par une simulation plus récente`,
      );
    }

    const index = simulation.activites.findIndex(
      (a) => a.creneauId === creneauId && a.equipeRef === equipeRef,
    );
    if (index === -1) {
      throw new NotFoundException(
        `Activité du créneau ${creneauId} pour l'équipe ${equipeRef} introuvable dans cette simulation`,
      );
    }

    const original = simulation.activites[index];
    const debut = dto.debut;
    if (dateParis(debut) !== dateParis(original.debut)) {
      throw new BadRequestException(
        `Le déplacement d'une activité reste dans sa journée (${dateParis(original.debut)}) : ${hhmm(debut)} le ${dateParis(debut)} n'est pas accepté.`,
      );
    }

    const dureeMs = original.fin.getTime() - original.debut.getTime();
    const activites = [...simulation.activites];
    activites[index] = {
      ...original,
      debut,
      fin: new Date(debut.getTime() + dureeMs),
    };

    return this.reverification.appliquer(editionId, simulation, { activites });
  }
}
