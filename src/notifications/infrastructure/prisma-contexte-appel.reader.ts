import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import type { ContexteAppel, EnvoiPush } from '../domain/types';

type LigneMatch = {
  EQUIPE1: string;
  EQUIPE2: string;
  EQUIPE_ID1: number | null;
  EQUIPE_ID2: number | null;
  HEURE: string;
};

@Injectable()
export class PrismaContexteAppelReader {
  constructor(private readonly prisma: PrismaService) {}

  /** Ce qu'il faut pour rédiger le message, ou null si l'appel a été annulé depuis. */
  async lire(
    appel: Pick<EnvoiPush, 'type' | 'activite' | 'taEquipeId' | 'editionId'>,
  ): Promise<ContexteAppel | null> {
    return appel.type === 'VESTIAIRE'
      ? this.lireVestiaire(appel)
      : this.lireChallenge(appel);
  }

  private async lireVestiaire(
    appel: Pick<EnvoiPush, 'type' | 'activite' | 'taEquipeId' | 'editionId'>,
  ): Promise<ContexteAppel | null> {
    const [preparation, matchs] = await Promise.all([
      this.prisma.matchPreparation.findUnique({
        where: { numMatch: appel.activite },
        select: { equipe1AppeleeAt: true, equipe2AppeleeAt: true },
      }),
      // DATEHEURE est naïf, déjà en heure de Paris.
      this.prisma.$queryRaw<LigneMatch[]>`
        SELECT EQUIPE1, EQUIPE2, EQUIPE_ID1, EQUIPE_ID2,
               DATE_FORMAT(DATEHEURE, '%H:%i') AS HEURE
          FROM TA_MATCHS WHERE NUM_MATCH = ${appel.activite}
      `,
    ]);
    const match = matchs[0];
    if (!preparation || !match) return null;

    const estEquipe1 = match.EQUIPE_ID1 === appel.taEquipeId;
    if (!estEquipe1 && match.EQUIPE_ID2 !== appel.taEquipeId) return null;
    const appelee = estEquipe1
      ? preparation.equipe1AppeleeAt
      : preparation.equipe2AppeleeAt;
    if (!appelee) return null;

    const adversaireConnu =
      (estEquipe1 ? match.EQUIPE_ID2 : match.EQUIPE_ID1) !== null;
    return {
      type: appel.type,
      editionId: appel.editionId,
      activite: appel.activite,
      taEquipeId: appel.taEquipeId,
      equipeNom: estEquipe1 ? match.EQUIPE1 : match.EQUIPE2,
      match: {
        heure: match.HEURE,
        adversaire: adversaireConnu
          ? estEquipe1
            ? match.EQUIPE2
            : match.EQUIPE1
          : null,
      },
    };
  }

  private async lireChallenge(
    appel: Pick<EnvoiPush, 'type' | 'activite' | 'taEquipeId' | 'editionId'>,
  ): Promise<ContexteAppel | null> {
    const equipe = await this.prisma.taEquipe.findUnique({
      where: { id: appel.taEquipeId },
      select: { equipe: true },
    });
    if (!equipe) return null;
    return {
      type: appel.type,
      editionId: appel.editionId,
      activite: appel.activite,
      taEquipeId: appel.taEquipeId,
      equipeNom: equipe.equipe,
    };
  }
}
