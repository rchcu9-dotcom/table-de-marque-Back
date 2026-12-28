import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/persistence/mysql/prisma.module';
import { PersistenceModule } from '@/infrastructure/persistence/persistence.module';
import { ChallengeModule } from '@/infrastructure/http/challenge/challenge.module';
import { PlanningModule } from '@/planning/infrastructure/http/planning.module';
import { NotificationsModule } from '@/notifications/notifications.module';
import { ClassementService } from '@/domain/challenge/services/classement.service';
import { CHALLENGE_SAISIE_REPOSITORY } from '../../domain/repositories/challenge-saisie.repository';
import { CHALLENGE_FINALES_REPOSITORY } from '../../domain/repositories/challenge-finales.repository';
import { CHALLENGE_MITRAILLETTE_REPOSITORY } from '../../domain/repositories/challenge-mitraillette.repository';
import { PrismaChallengeMitrailletteRepository } from '../persistence/prisma-challenge-mitraillette.repository';
import { PrismaChallengeFinalesRepository } from '../persistence/prisma-challenge-finales.repository';
import { PrismaChallengeSaisieRepository } from '../persistence/prisma-challenge-saisie.repository';
import { ChallengeSaisieContexteService } from '../../application/services/challenge-saisie-contexte.service';
import { NotifierChallengeService } from '../../application/services/notifier-challenge.service';
import { GetEquipesChallengeUseCase } from '../../application/use-cases/get-equipes-challenge.usecase';
import { GetPassageEquipeUseCase } from '../../application/use-cases/get-passage-equipe.usecase';
import { EnregistrerTempsAtelierUseCase } from '../../application/use-cases/enregistrer-temps-atelier.usecase';
import { MarquerPresenceUseCase } from '../../application/use-cases/marquer-presence.usecase';
import { EnregistrerResultatChampUseCase } from '../../application/use-cases/enregistrer-resultat-champ.usecase';
import { MarquerPresenceChampUseCase } from '../../application/use-cases/marquer-presence-champ.usecase';
import { AnnulerSaisieUseCase } from '../../application/use-cases/annuler-saisie.usecase';
import { GetFilChallengeUseCase } from '../../application/use-cases/get-fil-challenge.usecase';
import { AppelerEquipeUseCase } from '../../application/use-cases/appeler-equipe.usecase';
import { TerminerPassageUseCase } from '../../application/use-cases/terminer-passage.usecase';
import { GetClassementProvisoireUseCase } from '../../application/use-cases/get-classement-provisoire.usecase';
import { GetParametresChallengeUseCase } from '../../application/use-cases/get-parametres-challenge.usecase';
import { UpdateParametresChallengeUseCase } from '../../application/use-cases/update-parametres-challenge.usecase';
import { GetFinalesVitesseUseCase } from '../../application/use-cases/get-finales-vitesse.usecase';
import { ValiderCourseFinaleUseCase } from '../../application/use-cases/valider-course-finale.usecase';
import { RouvrirCourseFinaleUseCase } from '../../application/use-cases/rouvrir-course-finale.usecase';
import { GetMitrailletteUseCase } from '../../application/use-cases/get-mitraillette.usecase';
import { EnregistrerMitrailletteUseCase } from '../../application/use-cases/enregistrer-mitraillette.usecase';
import { MarquerPresenceMitrailletteUseCase } from '../../application/use-cases/marquer-presence-mitraillette.usecase';
import { ChallengeSaisieController } from './challenge-saisie.controller';

@Module({
  imports: [
    PrismaModule,
    // TENTATIVE_ATELIER_REPOSITORY (classement provisoire, même règle que le public).
    PersistenceModule,
    ChallengeModule,
    // GetCreneauxActivitePublicsUseCase : ordre du fil des équipes (créneaux challenge J1).
    PlanningModule,
    NotificationsModule,
  ],
  controllers: [ChallengeSaisieController],
  providers: [
    {
      provide: CHALLENGE_SAISIE_REPOSITORY,
      useClass: PrismaChallengeSaisieRepository,
    },
    {
      provide: CHALLENGE_FINALES_REPOSITORY,
      useClass: PrismaChallengeFinalesRepository,
    },
    {
      provide: CHALLENGE_MITRAILLETTE_REPOSITORY,
      useClass: PrismaChallengeMitrailletteRepository,
    },
    ChallengeSaisieContexteService,
    NotifierChallengeService,
    ClassementService,
    GetEquipesChallengeUseCase,
    GetPassageEquipeUseCase,
    EnregistrerTempsAtelierUseCase,
    MarquerPresenceUseCase,
    EnregistrerResultatChampUseCase,
    MarquerPresenceChampUseCase,
    AnnulerSaisieUseCase,
    GetFilChallengeUseCase,
    AppelerEquipeUseCase,
    TerminerPassageUseCase,
    GetClassementProvisoireUseCase,
    GetParametresChallengeUseCase,
    UpdateParametresChallengeUseCase,
    GetFinalesVitesseUseCase,
    ValiderCourseFinaleUseCase,
    RouvrirCourseFinaleUseCase,
    GetMitrailletteUseCase,
    EnregistrerMitrailletteUseCase,
    MarquerPresenceMitrailletteUseCase,
  ],
})
export class ChallengeSaisieModule {}
