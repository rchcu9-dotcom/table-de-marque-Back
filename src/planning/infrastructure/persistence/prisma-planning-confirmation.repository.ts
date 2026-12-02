import { Injectable } from '@nestjs/common';
import {
  DerniereConfirmation,
  PlanningConfirmationRepository,
} from '../../domain/repositories/planning-confirmation.repository';
import { PlanningPrismaService } from './planning-prisma.service';

@Injectable()
export class PrismaPlanningConfirmationRepository implements PlanningConfirmationRepository {
  constructor(private readonly prisma: PlanningPrismaService) {}

  async record(data: {
    editionId: number;
    nbMatchsCrees: number;
    nbActivitesCrees: number;
    forcageEquipesFictives: boolean;
  }): Promise<{ id: number }> {
    const ligne = await this.prisma.planningConfirmation.create({ data });
    return { id: ligne.id };
  }

  async derniere(editionId: number): Promise<DerniereConfirmation | null> {
    return this.prisma.planningConfirmation.findFirst({
      where: { editionId },
      orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
      select: {
        confirmedAt: true,
        nbMatchsCrees: true,
        forcageEquipesFictives: true,
      },
    });
  }
}
