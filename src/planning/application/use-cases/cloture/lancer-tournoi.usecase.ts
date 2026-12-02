import { Injectable, NotFoundException } from '@nestjs/common';
import { DemarrerTournoiUseCase } from '@/inscription/application/edition/demarrer-tournoi.usecase';
import { MESSAGE_PLANNING_NON_PUBLIE } from '@/inscription/domain/edition-regles';
import type { Edition } from '@/inscription/domain/entities/edition.entity';
import { PlanningPrismaService } from '../../../infrastructure/persistence/planning-prisma.service';
import { SynchroniserRostersService } from '../../services/synchroniser-rosters.service';
import { conflitCloture } from '../../services/conflit-cloture';
import { Auteur } from '../saison/demarrer-bascule.usecase';

/**
 * POST /inscription/editions/:id/demarrer-tournoi (spec cloture-2, G1 / C6).
 * CLOTUREE non publiée → 409 PLANNING_NON_PUBLIE, sans rien écrire.
 * CLOTUREE publiée → resynchronisation des joueurs, puis passage en
 * TOURNOI_DEMARRE (DemarrerTournoiUseCase revérifie atomiquement).
 * Autre étape → DemarrerTournoiUseCase, qui garde son 400.
 */
@Injectable()
export class LancerTournoiUseCase {
  constructor(
    private readonly prisma: PlanningPrismaService,
    private readonly rosters: SynchroniserRostersService,
    private readonly demarrerTournoi: DemarrerTournoiUseCase,
  ) {}

  async execute(editionId: number, auteur: Auteur): Promise<Edition> {
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { etape: true, affichagePlanningPublic: true },
    });
    if (!edition) {
      throw new NotFoundException(`Édition ${editionId} introuvable`);
    }

    if (edition.etape === 'CLOTUREE') {
      if (edition.affichagePlanningPublic !== true) {
        throw conflitCloture(
          'PLANNING_NON_PUBLIE',
          MESSAGE_PLANNING_NON_PUBLIE,
          {
            editionId,
          },
        );
      }
      // Si la synchronisation échoue, l'étape ne change pas.
      await this.rosters.synchroniser(editionId, auteur);
    }

    return this.demarrerTournoi.execute(editionId);
  }
}
