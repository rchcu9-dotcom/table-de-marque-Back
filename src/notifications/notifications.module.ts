import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/persistence/mysql/prisma.module';
import { EnvoiPushService } from './application/services/envoi-push.service';
import { EtatNotificationsService } from './application/services/etat-notifications.service';
import { NettoyagePushService } from './application/services/nettoyage-push.service';
import { NotifierAppelService } from './application/services/notifier-appel.service';
import { NotifierAppel } from './domain/notifier-appel';
import { ClientPush } from './infrastructure/client-push';
import { PrismaAbonnementsRepository } from './infrastructure/prisma-abonnements.repository';
import { PrismaContexteAppelReader } from './infrastructure/prisma-contexte-appel.reader';
import { PrismaEnvoisRepository } from './infrastructure/prisma-envois.repository';
import { PrismaEtatNotificationsReader } from './infrastructure/prisma-etat-notifications.reader';

/**
 * Notifications push des appels d'équipe (ADR-010). Importé par la table de marque, le
 * challenge et le planning, jamais l'inverse. Les routes sont dans NotificationsHttpModule.
 */
@Module({
  imports: [PrismaModule],
  providers: [
    PrismaEtatNotificationsReader,
    PrismaAbonnementsRepository,
    PrismaEnvoisRepository,
    PrismaContexteAppelReader,
    ClientPush,
    EtatNotificationsService,
    EnvoiPushService,
    NettoyagePushService,
    NotifierAppelService,
    { provide: NotifierAppel, useExisting: NotifierAppelService },
  ],
  exports: [
    NotifierAppel,
    NettoyagePushService,
    EtatNotificationsService,
    PrismaAbonnementsRepository,
    PrismaEtatNotificationsReader,
  ],
})
export class NotificationsModule {}
