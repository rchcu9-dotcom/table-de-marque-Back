import { Injectable, Logger } from '@nestjs/common';
import { estApiEnLectureSeule } from '@/infrastructure/http/read-only.util';
import { NotifierAppel } from '../../domain/notifier-appel';
import type { Appel } from '../../domain/types';
import { PrismaEnvoisRepository } from '../../infrastructure/prisma-envois.repository';
import { avecReprises } from './avec-reprises';
import { EnvoiPushService } from './envoi-push.service';
import { EtatNotificationsService } from './etat-notifications.service';

@Injectable()
export class NotifierAppelService extends NotifierAppel {
  private readonly logger = new Logger(NotifierAppelService.name);

  constructor(
    private readonly etat: EtatNotificationsService,
    private readonly envois: PrismaEnvoisRepository,
    private readonly envoi: EnvoiPushService,
  ) {
    super();
  }

  /** Reprises sans risque de doublon : la clé unique de push_envois rend la création répétable. */
  signaler(appel: Appel): void {
    void avecReprises(
      this.logger,
      `Appel non notifié (${appel.type}, activité ${appel.activite})`,
      () => this.creerEnvois(appel),
    );
  }

  private async creerEnvois(appel: Appel): Promise<void> {
    if (estApiEnLectureSeule()) return;
    const actif = await this.etat.actif();
    if (!actif) return;
    await this.envois.creer(actif.editionId, appel);
    this.envoi.declencher('APPELS');
  }
}
