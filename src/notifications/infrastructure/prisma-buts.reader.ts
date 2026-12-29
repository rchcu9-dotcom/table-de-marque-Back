import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import type { ContexteBut, EnvoiPush } from '../domain/types';

@Injectable()
export class PrismaButsReader {
  constructor(private readonly prisma: PrismaService) {}

  /** Les deux équipes du match, ou aucune si le résultat avait déjà été validé une fois. */
  async equipesAPrevenir(numMatch: number, ajouteAt: Date): Promise<number[]> {
    const [match, live] = await Promise.all([
      this.lireMatch(numMatch),
      this.prisma.matchLive.findUnique({
        where: { numMatch },
        select: { createdAt: true },
      }),
    ]);
    if (!match || !live) return [];
    // Borne basse : l'audit survit à la purge de saison, et les numéros de match resservent.
    const validation = await this.prisma.matchLiveAudit.findFirst({
      where: {
        numMatch,
        action: 'VALIDER',
        createdAt: { gte: live.createdAt, lte: ajouteAt },
      },
      select: { id: true },
    });
    if (validation) return [];
    return [match.equipeId1, match.equipeId2].filter((id) => id !== null);
  }

  /** null si le but a été supprimé. Le score est celui du moment de l'envoi. */
  async lireBut(
    envoi: Pick<EnvoiPush, 'activite' | 'taEquipeId' | 'editionId'>,
  ): Promise<ContexteBut | null> {
    const but = await this.prisma.matchBut.findUnique({
      where: { id: envoi.activite },
      select: { numMatch: true, equipeId: true },
    });
    if (!but) return null;
    const { numMatch } = but;
    const [match, live, suivant] = await Promise.all([
      this.lireMatch(numMatch),
      this.prisma.matchLive.findUnique({
        where: { numMatch },
        select: { score1Cache: true, score2Cache: true },
      }),
      this.prisma.matchBut.findFirst({
        where: { numMatch, id: { gt: envoi.activite } },
        select: { id: true },
      }),
    ]);
    if (!match || !live) return null;
    const estEquipe1 = match.equipeId1 === envoi.taEquipeId;
    if (!estEquipe1 && match.equipeId2 !== envoi.taEquipeId) return null;
    return {
      type: 'BUT',
      editionId: envoi.editionId,
      activite: envoi.activite,
      taEquipeId: envoi.taEquipeId,
      equipeNom: estEquipe1 ? match.equipe1 : match.equipe2,
      adversaire: estEquipe1 ? match.equipe2 : match.equipe1,
      numMatch,
      pourEquipeSuivie: but.equipeId === envoi.taEquipeId,
      equipe1: match.equipe1,
      score1: live.score1Cache,
      score2: live.score2Cache,
      equipe2: match.equipe2,
      depasse: suivant !== null,
    };
  }

  private lireMatch(numMatch: number) {
    return this.prisma.taMatch.findUnique({
      where: { numMatch },
      select: {
        equipe1: true,
        equipe2: true,
        equipeId1: true,
        equipeId2: true,
      },
    });
  }
}
