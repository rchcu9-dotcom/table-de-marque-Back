import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/persistence/mysql/prisma.module';
import { EnvoiWebhookService } from './application/envoi-webhook.service';
import { ClientWebhook } from './infrastructure/client-webhook';
import { JournalEvenementsFactory } from './infrastructure/journal-evenements.factory';
import { PrismaEvenementsRepository } from './infrastructure/prisma-evenements.repository';

/**
 * Journal des événements de match et envoi au webhook (ADR-009). Importé par les modules de
 * la table de marque, jamais l'inverse. L'API de lecture est dans EvenementsHttpModule.
 */
@Module({
  imports: [PrismaModule],
  providers: [
    PrismaEvenementsRepository,
    JournalEvenementsFactory,
    ClientWebhook,
    EnvoiWebhookService,
  ],
  exports: [
    PrismaEvenementsRepository,
    JournalEvenementsFactory,
    EnvoiWebhookService,
  ],
})
export class EvenementsModule {}
