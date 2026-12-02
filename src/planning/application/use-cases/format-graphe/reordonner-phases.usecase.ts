import { Inject, Injectable } from '@nestjs/common';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../../domain/repositories/format-graphe.repository';
import { ReordonnerPhasesDto } from '../../dto/format-graphe/reordonner-phases.dto';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';

@Injectable()
export class ReordonnerPhasesUseCase {
  constructor(
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly repo: FormatGrapheRepository,
    private readonly editionVerrou: EditionVerrouService,
    private readonly cache?: PlanningSimulationCacheService,
  ) {}

  async execute(editionId: number, dto: ReordonnerPhasesDto): Promise<void> {
    // Formule sportive figée au lancement du tournoi (404 si l'édition n'existe pas).
    await this.editionVerrou.assertFormuleSportiveModifiable(editionId);
    // Le repository libère, dans la même transaction, les affectations des
    // places qui ne sont plus en Phase 1 (architecture A4).
    await this.repo.reordonnerPhases(editionId, dto.ordreIds);
    await this.repo.marquerModifieManuellement(editionId);
    this.cache?.clear(editionId);
  }
}
