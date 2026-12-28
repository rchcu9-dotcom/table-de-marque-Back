import { Injectable } from '@nestjs/common';
import { PrismaAbonnementsRepository } from '../../infrastructure/prisma-abonnements.repository';
import type { AbonnerDto } from '../dto/abonnement.dto';
import { erreursNotifications } from '../notifications.errors';
import { EtatNotificationsService } from '../services/etat-notifications.service';
import { IdentiteEquipeService } from '../services/identite-equipe.service';
import { lireEndpoint } from '../services/lire-endpoint';

/** Garde-fou contre les abonnements en masse, très au-dessus du public attendu. */
export const PLAFOND_ABONNEMENTS = 5_000;

@Injectable()
export class AbonnerUseCase {
  constructor(
    private readonly etat: EtatNotificationsService,
    private readonly identite: IdentiteEquipeService,
    private readonly abonnements: PrismaAbonnementsRepository,
  ) {}

  /** Crée ou remplace l'abonnement de l'appareil. */
  async execute(dto: AbonnerDto): Promise<{ equipeId: string }> {
    const actif = await this.etat.actif();
    if (!actif) throw erreursNotifications.inactives();
    const { endpoint, empreinte } = lireEndpoint(dto.abonnement.endpoint);

    const taEquipeId = await this.identite.versNumero(dto.equipeId);
    if (taEquipeId === null) throw erreursNotifications.equipeInconnue();

    const { editionId } = actif;
    const existant = await this.abonnements.trouver(empreinte);
    if (
      existant?.editionId !== editionId &&
      (await this.abonnements.compter(editionId)) >= PLAFOND_ABONNEMENTS
    ) {
      throw erreursNotifications.complet();
    }

    await this.abonnements.enregistrer({
      empreinte,
      endpoint,
      p256dh: dto.abonnement.keys.p256dh.replace(/=+$/, ''),
      auth: dto.abonnement.keys.auth.replace(/=+$/, ''),
      editionId,
      taEquipeId,
      langue: dto.langue,
    });
    return {
      equipeId: (await this.identite.versNom(taEquipeId)) ?? dto.equipeId,
    };
  }
}
