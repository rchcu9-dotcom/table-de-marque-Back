import { Injectable } from '@nestjs/common';
import { EtatNotificationsService } from '../services/etat-notifications.service';

export type ConfigurationNotifications = {
  active: boolean;
  /** Clé publique VAPID, null si la fonction est inactive. */
  clePublique: string | null;
};

@Injectable()
export class GetConfigurationUseCase {
  constructor(private readonly etat: EtatNotificationsService) {}

  async execute(): Promise<ConfigurationNotifications> {
    const actif = await this.etat.actif();
    return {
      active: actif !== null,
      clePublique: actif?.vapid.publicKey ?? null,
    };
  }
}
