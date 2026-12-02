import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../../domain/repositories/format-graphe.repository';
import { ModifierToursPhaseJourDto } from '../../dto/format-graphe/modifier-tours-phase-jour.dto';
import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';

/**
 * Nombre de tours de poule joués un jour donné par une phase (spec
 * planning-phase-sur-plusieurs-jours, P10). null = répartition automatique.
 */
@Injectable()
export class ModifierToursPhaseJourUseCase {
  constructor(
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly repo: FormatGrapheRepository,
    private readonly editionVerrou: EditionVerrouService,
  ) {}

  async execute(
    editionId: number,
    phaseId: number,
    editionJourId: number,
    dto: ModifierToursPhaseJourDto,
  ): Promise<void> {
    // Formule sportive figée au lancement du tournoi (409 ; 404 si l'édition n'existe pas).
    await this.editionVerrou.assertFormuleSportiveModifiable(editionId);
    const modifiee = await this.repo.modifierToursPhaseJour(
      phaseId,
      editionJourId,
      dto.nbTours,
    );
    if (!modifiee) {
      throw new NotFoundException(
        `Le jour ${editionJourId} n'est pas associé à la phase ${phaseId}`,
      );
    }
    await this.repo.marquerModifieManuellement(editionId);
  }
}
