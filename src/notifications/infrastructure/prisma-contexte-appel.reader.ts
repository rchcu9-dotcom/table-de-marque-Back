import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { heureParis } from '@/planning/domain/structure/heure-paris';
import { heureEnvoiRepas } from '../domain/fenetre-repas';
import type { ContexteAppel, EnvoiPush } from '../domain/types';
import { PrismaButsReader } from './prisma-buts.reader';
import { PrismaRepasReader } from './prisma-repas.reader';

type EnvoiALire = Pick<
  EnvoiPush,
  'type' | 'activite' | 'taEquipeId' | 'editionId' | 'appelAt'
>;

type LigneMatch = {
  EQUIPE1: string;
  EQUIPE2: string;
  EQUIPE_ID1: number | null;
  EQUIPE_ID2: number | null;
  HEURE: string;
};

@Injectable()
export class PrismaContexteAppelReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repas: PrismaRepasReader,
    private readonly buts: PrismaButsReader,
  ) {}

  /** Ce qu'il faut pour rédiger le message, ou null si l'envoi n'a plus lieu d'être. */
  async lire(envoi: EnvoiALire): Promise<ContexteAppel | null> {
    switch (envoi.type) {
      case 'VESTIAIRE':
        return this.lireVestiaire(envoi);
      case 'CHALLENGE_J1':
        return this.lireChallenge(envoi);
      case 'REPAS':
        return this.lireRepas(envoi);
      case 'BUT':
        return this.buts.lireBut(envoi);
    }
  }

  /** null si le repas a été supprimé, déplacé ou donné à une autre équipe. */
  private async lireRepas(envoi: EnvoiALire): Promise<ContexteAppel | null> {
    const { editionId, activite, taEquipeId, appelAt } = envoi;
    const repas = await this.repas.lireRepas(editionId, activite);
    if (
      !repas ||
      repas.taEquipeId !== taEquipeId ||
      heureEnvoiRepas(repas.debut).getTime() !== appelAt.getTime()
    ) {
      return null;
    }
    return {
      type: 'REPAS',
      editionId,
      activite,
      taEquipeId,
      equipeNom: repas.equipeNom,
      heure: heureParis(repas.debut),
    };
  }

  private async lireVestiaire(
    appel: EnvoiALire,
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
      type: 'VESTIAIRE',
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
    appel: EnvoiALire,
  ): Promise<ContexteAppel | null> {
    const equipe = await this.prisma.taEquipe.findUnique({
      where: { id: appel.taEquipeId },
      select: { equipe: true },
    });
    if (!equipe) return null;
    return {
      type: 'CHALLENGE_J1',
      editionId: appel.editionId,
      activite: appel.activite,
      taEquipeId: appel.taEquipeId,
      equipeNom: equipe.equipe,
    };
  }
}
