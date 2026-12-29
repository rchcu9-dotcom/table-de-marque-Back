import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/persistence/mysql/prisma.module';
import { PlanningPrismaService } from '@/planning/infrastructure/persistence/planning-prisma.service';
import { PrismaTournoiPublicReader } from '@/planning/infrastructure/persistence/prisma-tournoi-public.reader';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { EnvoiPushService } from './application/services/envoi-push.service';
import { EtatNotificationsService } from './application/services/etat-notifications.service';
import { NettoyagePushService } from './application/services/nettoyage-push.service';
import { NotifierAppelService } from './application/services/notifier-appel.service';
import { NotifierButService } from './application/services/notifier-but.service';
import { SurveillanceRepasService } from './application/services/surveillance-repas.service';
import { NotifierAppel } from './domain/notifier-appel';
import { NotifierBut } from './domain/notifier-but';
import { ClientPush } from './infrastructure/client-push';
import { PrismaAbonnementsRepository } from './infrastructure/prisma-abonnements.repository';
import { PrismaButsReader } from './infrastructure/prisma-buts.reader';
import { PrismaContexteAppelReader } from './infrastructure/prisma-contexte-appel.reader';
import { PrismaEnvoisRepository } from './infrastructure/prisma-envois.repository';
import { PrismaEtatNotificationsReader } from './infrastructure/prisma-etat-notifications.reader';
import { PrismaRepasReader } from './infrastructure/prisma-repas.reader';

/**
 * Notifications push des appels d'équipe, des repas et des buts (ADR-010). Importé par la table de
 * marque, le challenge et le planning, jamais l'inverse : le lecteur du planning est fourni ici. Les routes sont dans NotificationsHttpModule.
 */
@Module({
  imports: [PrismaModule],
  providers: [
    PrismaEtatNotificationsReader,
    PrismaAbonnementsRepository,
    PrismaEnvoisRepository,
    // Alias du client partagé : la classe seule ouvrirait un second pool de connexions.
    { provide: PlanningPrismaService, useExisting: PrismaService },
    PrismaTournoiPublicReader,
    PrismaRepasReader,
    PrismaButsReader,
    PrismaContexteAppelReader,
    ClientPush,
    EtatNotificationsService,
    EnvoiPushService,
    NettoyagePushService,
    NotifierAppelService,
    { provide: NotifierAppel, useExisting: NotifierAppelService },
    NotifierButService,
    { provide: NotifierBut, useExisting: NotifierButService },
    SurveillanceRepasService,
  ],
  exports: [
    NotifierAppel,
    NotifierBut,
    NettoyagePushService,
    EtatNotificationsService,
    PrismaAbonnementsRepository,
    PrismaEtatNotificationsReader,
  ],
})
export class NotificationsModule {}
