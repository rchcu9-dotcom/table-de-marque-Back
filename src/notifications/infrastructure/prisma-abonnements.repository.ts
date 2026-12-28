import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import type { AbonnementPush } from '../domain/types';

@Injectable()
export class PrismaAbonnementsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Une ligne par appareil : s'abonner à une autre équipe remplace la précédente. */
  async enregistrer(
    abonnement: AbonnementPush & { editionId: number },
  ): Promise<void> {
    const { empreinte, ...donnees } = abonnement;
    await this.prisma.pushAbonnement.upsert({
      where: { empreinte },
      create: { empreinte, ...donnees },
      update: donnees,
    });
  }

  async trouver(
    empreinte: string,
  ): Promise<{ editionId: number; taEquipeId: number } | null> {
    return this.prisma.pushAbonnement.findUnique({
      where: { empreinte },
      select: { editionId: true, taEquipeId: true },
    });
  }

  async compter(editionId: number): Promise<number> {
    return this.prisma.pushAbonnement.count({ where: { editionId } });
  }

  async supprimer(empreintes: string[]): Promise<void> {
    if (empreintes.length === 0) return;
    await this.prisma.pushAbonnement.deleteMany({
      where: { empreinte: { in: empreintes } },
    });
  }

  /** editionAGarder null : supprime tout. */
  async purger(editionAGarder: number | null): Promise<number> {
    const { count } = await this.prisma.pushAbonnement.deleteMany({
      where:
        editionAGarder === null ? {} : { editionId: { not: editionAGarder } },
    });
    return count;
  }
}
