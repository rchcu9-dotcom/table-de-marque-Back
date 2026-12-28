import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/persistence/mysql/prisma.module';
import { IdentiteEquipeService } from './application/services/identite-equipe.service';
import { AbonnerUseCase } from './application/use-cases/abonner.usecase';
import { DesabonnerUseCase } from './application/use-cases/desabonner.usecase';
import { GetConfigurationUseCase } from './application/use-cases/get-configuration.usecase';
import { GetEtatAbonnementUseCase } from './application/use-cases/get-etat-abonnement.usecase';
import { NotificationsController } from './infrastructure/http/notifications.controller';
import { PrismaEquipesReader } from './infrastructure/prisma-equipes.reader';
import { NotificationsModule } from './notifications.module';

/**
 * Routes /notifications/*. Séparées pour que les modules métier ne dépendent pas du
 * ThrottlerModule (global, configuré par AuthModule), comme EvenementsHttpModule.
 */
@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [NotificationsController],
  providers: [
    PrismaEquipesReader,
    IdentiteEquipeService,
    GetConfigurationUseCase,
    AbonnerUseCase,
    GetEtatAbonnementUseCase,
    DesabonnerUseCase,
  ],
})
export class NotificationsHttpModule {}
