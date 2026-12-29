import { Injectable, Logger } from '@nestjs/common';
import { estApiEnLectureSeule } from '@/infrastructure/http/read-only.util';
import { ButAjoute, NotifierBut } from '../../domain/notifier-but';
import { PrismaButsReader } from '../../infrastructure/prisma-buts.reader';
import { PrismaEnvoisRepository } from '../../infrastructure/prisma-envois.repository';
import { avecReprises } from './avec-reprises';
import { EnvoiPushService } from './envoi-push.service';
import { EtatNotificationsService } from './etat-notifications.service';

@Injectable()
export class NotifierButService extends NotifierBut {
  private readonly logger = new Logger(NotifierButService.name);

  constructor(
    private readonly etat: EtatNotificationsService,
    private readonly buts: PrismaButsReader,
    private readonly envois: PrismaEnvoisRepository,
    private readonly envoi: EnvoiPushService,
  ) {
    super();
  }

  signaler(but: ButAjoute): void {
    void avecReprises(
      this.logger,
      `But non notifié (match ${but.numMatch}, but ${but.butId})`,
      () => this.creerEnvois(but),
    );
  }

  private async creerEnvois(but: ButAjoute): Promise<void> {
    if (estApiEnLectureSeule()) return;
    const actif = await this.etat.actif();
    if (!actif) return;
    const taEquipeIds = await this.buts.equipesAPrevenir(
      but.numMatch,
      but.ajouteAt,
    );
    if (taEquipeIds.length === 0) return;
    await this.envois.annoncer(actif.editionId, {
      type: 'BUT',
      activite: but.butId,
      taEquipeIds,
      appelAt: but.ajouteAt,
    });
    this.envoi.declencher('ANNONCES');
  }
}
