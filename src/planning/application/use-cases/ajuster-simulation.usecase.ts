import { Injectable, NotFoundException } from '@nestjs/common';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { AjusterSimulationDto } from '../dto/ajuster-simulation.dto';
import { SimulationResult } from '../../domain/entities/simulation-result.entity';
import { MatchGenere } from '../../domain/entities/match-genere.entity';

/** Ré-export : le repli vit désormais dans le service de revérification (J1). */
export { CONTEXTE_VERIFICATION_MINIMAL } from '../services/reverification-ajustement.service';

/**
 * Ajustement manuel d'un match avant confirmation. Mutation ponctuelle du
 * cache + re-vérification avec le contexte complet de la simulation (spec
 * planning-violations-1), sans ré-optimisation du placement repas/challenge ni
 * recalcul du score. Annulable d'un pas (spec planning-violations-4, J3).
 */
@Injectable()
export class AjusterSimulationUseCase {
  constructor(
    private readonly cache: PlanningSimulationCacheService,
    private readonly reverification: ReverificationAjustementService,
  ) {}

  execute(
    editionId: number,
    simulationId: string,
    numMatch: number,
    dto: AjusterSimulationDto,
  ): SimulationResult {
    const simulation = this.cache.getById(editionId, simulationId);
    if (!simulation) {
      throw new NotFoundException(
        `Simulation ${simulationId} introuvable ou remplacée par une simulation plus récente`,
      );
    }

    const index = simulation.matches.findIndex((m) => m.numMatch === numMatch);
    if (index === -1) {
      throw new NotFoundException(
        `Match ${numMatch} introuvable dans cette simulation`,
      );
    }

    const original = simulation.matches[index];
    const equipeParRef = new Map(simulation.equipes.map((e) => [e.ref, e]));
    const nomDe = (ref?: string, fallback?: string) =>
      ref ? (equipeParRef.get(ref)?.nom ?? fallback ?? ref) : fallback;

    const ajuste = new MatchGenere(
      original.numMatch,
      original.jour,
      original.matchCase,
      dto.equipe1Ref ?? original.equipe1Ref,
      nomDe(dto.equipe1Ref, original.equipe1Nom)!,
      dto.equipe2Ref ?? original.equipe2Ref,
      nomDe(dto.equipe2Ref, original.equipe2Nom)!,
      dto.dateHeure ?? original.dateHeure,
      dto.dureeMin ?? original.dureeMin,
      original.is3v3,
      original.poule,
      original.phase,
      // Recopiés tels quels (O14) : sans eux, la confirmation perdait le lien
      // vers le match source des slots de placeholder.
      original.refVainqueurProduit,
      original.groupeId,
      original.refPerdantProduit,
      original.patinoire,
    );

    const matches = [...simulation.matches];
    matches[index] = ajuste;

    return this.reverification.appliquer(editionId, simulation, { matches });
  }
}
