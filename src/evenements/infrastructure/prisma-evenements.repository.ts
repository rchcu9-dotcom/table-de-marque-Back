import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import type { LigneEvenement, StatutEnvoi } from '../domain/evenement-match';

const EN_ATTENTE: StatutEnvoi = 'EN_ATTENTE';

@Injectable()
export class PrismaEvenementsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async lire(filtre: {
    numMatch?: number;
    apres: number;
    limite: number;
  }): Promise<LigneEvenement[]> {
    return this.prisma.matchEvenement.findMany({
      where: { numMatch: filtre.numMatch, id: { gt: filtre.apres } },
      orderBy: { id: 'asc' },
      take: filtre.limite,
    });
  }

  /** Envois échus : les nouveaux événements passent avant les relances. */
  async lireAEnvoyer(
    maintenant: Date,
    limite: number,
  ): Promise<LigneEvenement[]> {
    return this.prisma.matchEvenement.findMany({
      where: {
        envoiStatut: EN_ATTENTE,
        envoiProchaineAt: { lte: maintenant },
      },
      orderBy: [{ envoiTentatives: 'asc' }, { id: 'asc' }],
      take: limite,
    });
  }

  /**
   * Réserve un envoi jusqu'à `jusqua` et compte la tentative. false : une autre instance
   * l'a pris. Après un arrêt brutal, la ligne redevient éligible à cette échéance.
   */
  async reserver(ligne: LigneEvenement, jusqua: Date): Promise<boolean> {
    const maj = await this.prisma.matchEvenement.updateMany({
      where: this.conditionEnvoi(ligne.id, ligne.envoiProchaineAt),
      data: { envoiProchaineAt: jusqua, envoiTentatives: { increment: 1 } },
    });
    return maj.count === 1;
  }

  /** Sans effet si l'échéance attendue n'est plus celle en base (envoi repris ailleurs). */
  async conclure(
    id: number,
    echeanceAttendue: Date | null,
    resultat:
      | { statut: 'ENVOYE'; envoyeAt: Date }
      | { statut: 'ECHEC' }
      | { statut: 'EN_ATTENTE'; prochaineAt: Date },
  ): Promise<void> {
    await this.prisma.matchEvenement.updateMany({
      where: this.conditionEnvoi(id, echeanceAttendue),
      data: {
        envoiStatut: resultat.statut,
        envoiProchaineAt:
          resultat.statut === 'EN_ATTENTE' ? resultat.prochaineAt : null,
        envoyeAt: resultat.statut === 'ENVOYE' ? resultat.envoyeAt : null,
      },
    });
  }

  async prochaineEcheance(): Promise<Date | null> {
    const ligne = await this.prisma.matchEvenement.findFirst({
      where: { envoiStatut: EN_ATTENTE },
      orderBy: { envoiProchaineAt: 'asc' },
      select: { envoiProchaineAt: true },
    });
    return ligne?.envoiProchaineAt ?? null;
  }

  private conditionEnvoi(id: number, envoiProchaineAt: Date | null) {
    return { id, envoiStatut: EN_ATTENTE, envoiProchaineAt };
  }
}
