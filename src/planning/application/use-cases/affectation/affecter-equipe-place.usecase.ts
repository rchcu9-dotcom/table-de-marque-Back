import { Inject, Injectable } from '@nestjs/common';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../../domain/repositories/format-graphe.repository';
import { FormatPlace } from '../../../domain/entities/format/format-place.entity';
import { AffecterEquipePlaceDto } from '../../dto/affectation/affecter-equipe-place.dto';
import { AffectationValidationService } from '../../services/affectation-validation.service';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';

/** Affecte (ou libère) une équipe sur une place ALIAS de la Phase 1 — constructeur de formule. */
@Injectable()
export class AffecterEquipePlaceUseCase {
  constructor(
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly repo: FormatGrapheRepository,
    private readonly validation: AffectationValidationService,
    private readonly cache: PlanningSimulationCacheService,
    private readonly editionVerrou: EditionVerrouService,
  ) {}

  async execute(
    editionId: number,
    placeId: number,
    dto: AffecterEquipePlaceDto,
  ): Promise<FormatPlace> {
    // Critère 5 : l'affectation est figée avec la formule.
    await this.editionVerrou.assertFormuleSportiveModifiable(editionId);
    const graphe = await this.repo.getGraphe(editionId);
    this.validation.assertPlaceAffectable(graphe, placeId);
    const nouvelle = this.validation.normaliser({ placeId, ...dto });

    const ensemble = this.validation
      .affectationsCourantes(graphe)
      .filter((a) => a.placeId !== placeId);
    if (nouvelle) ensemble.push(nouvelle);
    await this.validation.validerEnsemble(graphe, ensemble);

    const place = await this.repo.affecterEquipe(placeId, nouvelle);
    this.cache.clear(editionId);
    return place;
  }
}
