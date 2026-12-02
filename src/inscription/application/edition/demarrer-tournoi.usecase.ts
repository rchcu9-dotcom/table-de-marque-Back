import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InscriptionPrismaService } from '../../infrastructure/persistence/inscription-prisma.service';
import { Edition } from '../../domain/entities/edition.entity';
import { toEditionEntity } from '../../infrastructure/persistence/edition.mapper';
import { MESSAGE_PLANNING_NON_PUBLIE } from '../../domain/edition-regles';

/**
 * Seule voie autorisée pour atteindre TOURNOI_DEMARRE (cf. spec §6) :
 * transition CLOTUREE -> TOURNOI_DEMARRE uniquement, aucun retour arrière.
 *
 * Depuis la spec cloture-2 (G1), le planning doit être publié. La route passe
 * par LancerTournoiUseCase (planning), qui resynchronise les joueurs avant
 * d'appeler ce use case ; la condition est revérifiée ici de façon atomique
 * (course avec une dépublication).
 */
@Injectable()
export class DemarrerTournoiUseCase {
  constructor(private readonly prisma: InscriptionPrismaService) {}

  async execute(id: number): Promise<Edition> {
    const existing = await this.prisma.inscEdition.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Édition ${id} introuvable`);
    }

    if (existing.etape !== 'CLOTUREE') {
      throw new BadRequestException(
        "Le tournoi ne peut être démarré que depuis l'étape CLOTUREE.",
      );
    }

    const { count } = await this.prisma.inscEdition.updateMany({
      where: { id, etape: 'CLOTUREE', affichagePlanningPublic: true },
      data: { etape: 'TOURNOI_DEMARRE' },
    });
    if (count === 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'PLANNING_NON_PUBLIE',
        message: MESSAGE_PLANNING_NON_PUBLIE,
        details: { editionId: id },
      });
    }

    const updated = await this.prisma.inscEdition.findUniqueOrThrow({
      where: { id },
      include: { anneesAge: true },
    });
    return toEditionEntity(updated);
  }
}
