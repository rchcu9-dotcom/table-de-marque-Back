import { Module } from '@nestjs/common';
import { LireEvenementsUseCase } from './application/lire-evenements.usecase';
import { EvenementsModule } from './evenements.module';
import { EvenementsController } from './infrastructure/http/evenements.controller';
import { JetonEvenementsGuard } from './infrastructure/http/jeton-evenements.guard';

/**
 * GET /v1/evenements. Séparé du journal pour que la table de marque ne dépende pas du
 * ThrottlerModule (global, configuré par AuthModule).
 */
@Module({
  imports: [EvenementsModule],
  controllers: [EvenementsController],
  providers: [LireEvenementsUseCase, JetonEvenementsGuard],
})
export class EvenementsHttpModule {}
