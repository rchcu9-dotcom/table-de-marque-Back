import { Injectable, NotFoundException } from '@nestjs/common';
import { PlanningPrismaService } from '../../../infrastructure/persistence/planning-prisma.service';
import { TaCacheInvalidator } from '../../../domain/repositories/ta-cache-invalidator';
import { EtatClotureService } from '../../services/etat-cloture.service';
import { conflitCloture } from '../../services/conflit-cloture';
import { EtatClotureDto } from '../../dto/cloture/etat-cloture.dto';

/**
 * POST /inscription/editions/:id/depublier-planning (spec cloture-2 §4, C5) :
 * uniquement à l'étape CLOTUREE ; idempotent.
 */
@Injectable()
export class DepublierPlanningUseCase {
  constructor(
    private readonly prisma: PlanningPrismaService,
    private readonly etatCloture: EtatClotureService,
    private readonly caches: TaCacheInvalidator,
  ) {}

  async execute(editionId: number): Promise<EtatClotureDto> {
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { etape: true },
    });
    if (!edition) {
      throw new NotFoundException(`Édition ${editionId} introuvable`);
    }

    const { count } = await this.prisma.inscEdition.updateMany({
      where: { id: editionId, etape: 'CLOTUREE' },
      data: { affichagePlanningPublic: false },
    });
    if (count === 0) {
      throw conflitCloture(
        'DEPUBLICATION_IMPOSSIBLE',
        "Le planning ne peut être dépublié qu'à l'étape « Inscriptions clôturées ».",
        { etape: edition.etape },
      );
    }

    await this.caches.invaliderTout();
    return this.etatCloture.evaluer(editionId);
  }
}
