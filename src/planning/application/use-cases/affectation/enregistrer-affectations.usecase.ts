import { Inject, Injectable } from '@nestjs/common';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../../domain/repositories/format-graphe.repository';
import { FormatGraphe } from '../../../domain/entities/format/format-graphe.entity';
import { AffectationPlace } from '../../../domain/entities/affectation-place.entity';
import { EnregistrerAffectationsDto } from '../../dto/affectation/enregistrer-affectations.dto';
import { AffectationValidationService } from '../../services/affectation-validation.service';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';

/** Enregistre le tirage complet de la Phase 1 (écran « Tirage des poules »), en une transaction. */
@Injectable()
export class EnregistrerAffectationsUseCase {
  constructor(
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly repo: FormatGrapheRepository,
    private readonly validation: AffectationValidationService,
    private readonly cache: PlanningSimulationCacheService,
    private readonly editionVerrou: EditionVerrouService,
  ) {}

  async execute(
    editionId: number,
    dto: EnregistrerAffectationsDto,
  ): Promise<FormatGraphe> {
    await this.editionVerrou.assertFormuleSportiveModifiable(editionId);
    const graphe = await this.repo.getGraphe(editionId);

    const affectations = dto.affectations
      .map((item) => this.validation.normaliser(item))
      .filter((a): a is AffectationPlace => a != null);
    await this.validation.validerEnsemble(graphe, affectations);

    await this.repo.remplacerAffectationsPhase1(editionId, affectations);
    this.cache.clear(editionId);
    return this.repo.getGraphe(editionId);
  }
}
