import { Injectable, Logger } from '@nestjs/common';
import { estApiEnLectureSeule } from '@/infrastructure/http/read-only.util';
import { NotifierAppel } from '../../domain/notifier-appel';
import type { Appel } from '../../domain/types';
import { PrismaEnvoisRepository } from '../../infrastructure/prisma-envois.repository';
import { EnvoiPushService } from './envoi-push.service';
import { EtatNotificationsService } from './etat-notifications.service';
import { decrireErreur } from './decrire-erreur';
import { pause } from './pause';

/** Une coupure passagère de la base ne doit pas priver toute une équipe de notification. */
const REPRISES_MS = [1_000, 5_000];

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

  signaler(appel: Appel): void {
    void this.creerAvecReprises(appel);
  }

  /** Sans risque de doublon : la clé unique de push_envois rend la création répétable. */
  private async creerAvecReprises(appel: Appel): Promise<void> {
    for (let essai = 0; ; essai++) {
      try {
        return await this.creerEnvois(appel);
      } catch (err) {
        if (essai === REPRISES_MS.length) {
          this.logger.error(
            `Appel non notifié (${appel.type}, activité ${appel.activite}) : ${decrireErreur(err)}`,
          );
          return;
        }
        await pause(REPRISES_MS[essai]);
      }
    }
  }

  private async creerEnvois(appel: Appel): Promise<void> {
    if (estApiEnLectureSeule()) return;
    const actif = await this.etat.actif();
    if (!actif) return;
    await this.envois.creer(actif.editionId, appel);
    this.envoi.declencher();
  }
}
