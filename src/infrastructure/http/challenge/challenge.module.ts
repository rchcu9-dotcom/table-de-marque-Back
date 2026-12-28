import { Module } from '@nestjs/common';
import { ChallengeController } from './challenge.controller';
import { PersistenceModule } from '@/infrastructure/persistence/persistence.module';
import { GetAteliersUseCase } from '@/application/challenge/use-cases/get-ateliers.usecase';
import { GetClassementAtelierUseCase } from '@/application/challenge/use-cases/get-classement-atelier.usecase';
import { GetClassementGlobalUseCase } from '@/application/challenge/use-cases/get-classement-global.usecase';
import { RecordTentativeUseCase } from '@/application/challenge/use-cases/record-tentative.usecase';
import { ClassementService } from '@/domain/challenge/services/classement.service';
import { GetChallengeByEquipeUseCase } from '@/application/challenge/use-cases/get-challenge-by-equipe.usecase';
import { GetChallengeAllUseCase } from '@/application/challenge/use-cases/get-challenge-all.usecase';
import { GetChallengeVitesseFinalesUseCase } from '@/application/challenge/use-cases/get-challenge-vitesse-finales.usecase';
import { GetChallengeGardienFinalesUseCase } from '@/application/challenge/use-cases/get-challenge-gardien-finales.usecase';
import { GetChallengeMitrailletteUseCase } from '@/application/challenge/use-cases/get-challenge-mitraillette.usecase';
import { GetChallengeJ1MomentumUseCase } from '@/application/challenge/use-cases/get-challenge-j1-momentum.usecase';
import { ChallengeStreamController } from './challenge.stream.controller';
import { ChallengeCacheService } from '@/infrastructure/persistence/challenge-cache.service';
import { ChallengeStreamService } from '@/hooks/challenge-stream.service';
import { ChallengePollingService } from '@/hooks/challenge-polling.service';

@Module({
  imports: [PersistenceModule],
  controllers: [ChallengeController, ChallengeStreamController],
  providers: [
    GetAteliersUseCase,
    GetClassementAtelierUseCase,
    GetClassementGlobalUseCase,
    RecordTentativeUseCase,
    GetChallengeByEquipeUseCase,
    GetChallengeAllUseCase,
    GetChallengeVitesseFinalesUseCase,
    GetChallengeGardienFinalesUseCase,
    GetChallengeMitrailletteUseCase,
    GetChallengeJ1MomentumUseCase,
    ClassementService,
    ChallengeStreamService,
    ChallengeCacheService,
    ChallengePollingService,
  ],
  // Saisie du challenge (src/challenge-saisie) : recalcul + SSE après chaque
  // saisie, sur la même instance que le polling et le flux.
  exports: [ChallengeCacheService],
})
export class ChallengeModule {}
