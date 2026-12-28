import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';

export type EditionNotifications = {
  id: number;
  etape: string;
  affichagePlanningPublic: boolean;
  jours: Date[];
};

@Injectable()
export class PrismaEtatNotificationsReader {
  private presentes = false;

  constructor(private readonly prisma: PrismaService) {}

  /** Mémorisé une fois vrai : les tables ne disparaissent pas en cours de route. */
  async tablesPresentes(): Promise<boolean> {
    if (this.presentes) return true;
    const rows = await this.prisma.$queryRaw<{ n: bigint | number }[]>`
      SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('push_abonnements', 'push_envois')
    `;
    this.presentes = Number(rows[0]?.n ?? 0) === 2;
    return this.presentes;
  }

  /**
   * Même règle que EditionResolverService.getEditionActive(), sans charger l'image du RIB
   * (MediumBlob) : cette lecture est fréquente.
   */
  async editionActive(): Promise<EditionNotifications | null> {
    const edition = await this.prisma.inscEdition.findFirst({
      where: { etape: { not: 'CREATION_NOUVEAU_TOURNOI' } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        etape: true,
        affichagePlanningPublic: true,
        joursCompetition: { select: { date: true } },
      },
    });
    if (!edition) return null;
    const { joursCompetition, ...reste } = edition;
    return { ...reste, jours: joursCompetition.map((j) => j.date) };
  }
}
