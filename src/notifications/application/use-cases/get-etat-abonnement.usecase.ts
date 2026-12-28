import { Injectable } from '@nestjs/common';
import { PrismaAbonnementsRepository } from '../../infrastructure/prisma-abonnements.repository';
import { EtatNotificationsService } from '../services/etat-notifications.service';
import { IdentiteEquipeService } from '../services/identite-equipe.service';
import { lireEndpoint } from '../services/lire-endpoint';

@Injectable()
export class GetEtatAbonnementUseCase {
  constructor(
    private readonly etat: EtatNotificationsService,
    private readonly identite: IdentiteEquipeService,
    private readonly abonnements: PrismaAbonnementsRepository,
  ) {}

  /** null : aucun abonnement pour l'édition, ou équipe disparue. */
  async execute(brut: string): Promise<{ equipeId: string | null }> {
    const { empreinte } = lireEndpoint(brut);
    const actif = await this.etat.actif();
    if (!actif) return { equipeId: null };
    const abonnement = await this.abonnements.trouver(empreinte);
    if (abonnement?.editionId !== actif.editionId) return { equipeId: null };
    return { equipeId: await this.identite.versNom(abonnement.taEquipeId) };
  }
}
